/**
 * server/routes/auth.ts — 注册 / 登录 / me
 *
 * POST /api/register
 *   - 校验 username (1-32) / password (>= 6)
 *   - hashPassword → 事务化 INSERT users + initPetState → 签 token
 *   - 用户名冲突（SQLITE_CONSTRAINT_UNIQUE）→ 409
 * POST /api/login
 *   - 用户名大小写不敏感（schema 已 COLLATE NOCASE，store 查询带 COLLATE NOCASE）
 *   - 用户不存在 / 密码错误 → 统一 401（不暴露用户存在与否）
 *   - IP 级 rate limit：10 次/分钟，超出 → 429 + Retry-After（防暴破）
 * GET /api/me（受 authMiddleware 保护）
 */
import { Hono } from 'hono'
import type { Context } from 'hono'
import {
  AppEnv,
  authMiddleware,
  hashPassword,
  signToken,
  verifyPassword,
} from '../auth'
import type { DbStore } from '../db'
import type {
  AuthTokenResponse,
  ErrorResponse,
  MeResponse,
} from '@shared/types'

const USERNAME_MIN = 1
const USERNAME_MAX = 32
const PASSWORD_MIN = 6

// ============ 登录限流（in-memory，按 IP）============
// 简化设计：单进程 Map；进程重启清零（demo 可接受，生产应放 Redis 之类）。
// 阈值：每个 IP 每分钟最多 10 次登录尝试（成功也计数，避免"成功后立刻暴破下一个账号"）。
const LOGIN_RATE_LIMIT = 10
const LOGIN_RATE_WINDOW_MS = 60_000

interface RateBucket {
  count: number
  resetAt: number
}

const loginBuckets = new Map<string, RateBucket>()

function getClientIp(c: Context): string {
  // 反向代理后面的标准头；开发直连时返回 'unknown'（同一 origin 多账号会共享 bucket，
  // demo 可接受；生产应 trust proxy + 解析 socket 拿真实 IP）
  const xff = c.req.header('x-forwarded-for')
  if (xff) {
    const first = xff.split(',')[0]
    if (first) return first.trim()
  }
  return c.req.header('x-real-ip') ?? 'unknown'
}

/**
 * 检查 IP 是否超出登录限流。返回 allowed=true 时一并记账（count++）。
 * Map 大小超过 1000 时顺手清理过期 entries，避免长时间运行后无限增长。
 */
function checkLoginRate(ip: string): { allowed: true } | { allowed: false; retryAfterMs: number } {
  const now = Date.now()
  if (loginBuckets.size > 1000) {
    for (const [key, val] of loginBuckets) {
      if (val.resetAt < now) loginBuckets.delete(key)
    }
  }
  const existing = loginBuckets.get(ip)
  if (!existing || existing.resetAt < now) {
    loginBuckets.set(ip, { count: 1, resetAt: now + LOGIN_RATE_WINDOW_MS })
    return { allowed: true }
  }
  if (existing.count >= LOGIN_RATE_LIMIT) {
    return { allowed: false, retryAfterMs: existing.resetAt - now }
  }
  existing.count += 1
  return { allowed: true }
}

// 测试辅助：手动清空 buckets（vitest 通过 vi.resetModules() 隔离模块即可，但显式 reset 更稳）
export function _resetLoginRateLimitForTests(): void {
  loginBuckets.clear()
}

interface AuthBody {
  username?: unknown
  password?: unknown
}

function parseAuthBody(raw: unknown): AuthBody | null {
  if (typeof raw !== 'object' || raw === null) return null
  return raw as AuthBody
}

function validateAuth(body: AuthBody): { ok: true; username: string; password: string } | { ok: false; message: string } {
  if (typeof body.username !== 'string' || typeof body.password !== 'string') {
    return { ok: false, message: 'username and password are required' }
  }
  const username = body.username.trim()
  const password = body.password
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return { ok: false, message: `username must be ${USERNAME_MIN}-${USERNAME_MAX} characters` }
  }
  if (password.length < PASSWORD_MIN) {
    return { ok: false, message: `password must be at least ${PASSWORD_MIN} characters` }
  }
  return { ok: true, username, password }
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  const code = (err as { code?: unknown }).code
  return code === 'SQLITE_CONSTRAINT_UNIQUE' || /UNIQUE constraint/i.test(err.message)
}

export function createAuthRoutes(store: DbStore) {
  const authRoutes = new Hono<AppEnv>()

  authRoutes.post('/api/register', async (c) => {
    const body = parseAuthBody(await c.req.json().catch(() => null))
    if (!body) {
      return c.json<ErrorResponse>({ error: 'Invalid JSON body' }, 400)
    }
    const result = validateAuth(body)
    if (!result.ok) {
      return c.json<ErrorResponse>({ error: result.message }, 400)
    }

    const { username, password } = result
    const hash = await hashPassword(password)
    const now = Date.now()

    try {
      const userId = store.withTransaction(() => {
        const id = store.insertUser(username, hash, now)
        store.initPetState(id, now, now)
        return id
      })
      const token = signToken(userId, username)
      return c.json<AuthTokenResponse>({ token, user: { id: userId, username } }, 201)
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return c.json<ErrorResponse>({ error: 'username already exists' }, 409)
      }
      throw err
    }
  })

  authRoutes.post('/api/login', async (c) => {
    // 限流先行（密码验证之前），按 IP 计数；超出 → 429 + Retry-After
    const ip = getClientIp(c)
    const rate = checkLoginRate(ip)
    if (!rate.allowed) {
      c.header('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)))
      return c.json<ErrorResponse>(
        { error: 'Too many login attempts, please try again later' },
        429,
      )
    }

    const body = parseAuthBody(await c.req.json().catch(() => null))
    if (!body) {
      return c.json<ErrorResponse>({ error: 'Invalid JSON body' }, 400)
    }
    const result = validateAuth(body)
    if (!result.ok) {
      return c.json<ErrorResponse>({ error: result.message }, 400)
    }
    const { username, password } = result

    const user = store.findUserByUsername(username)
    if (!user) {
      return c.json<ErrorResponse>({ error: 'Invalid credentials' }, 401)
    }
    const ok = await verifyPassword(password, user.password_hash)
    if (!ok) {
      return c.json<ErrorResponse>({ error: 'Invalid credentials' }, 401)
    }
    const token = signToken(user.id, user.username)
    return c.json<AuthTokenResponse>({ token, user: { id: user.id, username: user.username } })
  })

  authRoutes.get('/api/me', authMiddleware, (c) => {
    const { userId, username } = c.get('user')
    return c.json<MeResponse>({ user: { id: userId, username } })
  })

  return authRoutes
}
