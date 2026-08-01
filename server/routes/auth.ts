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
 * GET /api/me（受 authMiddleware 保护）
 */
import { Hono } from 'hono'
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
