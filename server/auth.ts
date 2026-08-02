/**
 * server/auth.ts — JWT 签发/校验 + bcrypt + Hono auth middleware
 *
 * 设计要点：
 * - JWT_SECRET 通过环境变量注入；缺失时 module load 即 throw（fail-fast），
 *   防止 silently 用源码里写死的弱密钥签发所有 JWT。
 *   server/index.ts 在 boot 时再检查一次，给出更友好的启动错误。
 *   测试环境通过 vite.config.ts 的 test.env 注入。
 * - authMiddleware 把 `{ userId, username }` 注入到 Hono Context Variables，
 *   下游路由通过 `c.get('user')` 类型安全读取。
 * - `AppEnv` 是后端所有 Hono 实例共享的 Env 类型。
 */
import bcrypt from 'bcryptjs'
import jwt, { type JwtPayload } from 'jsonwebtoken'
import type { Context, Next } from 'hono'

const jwtSecretInput = process.env.JWT_SECRET
if (!jwtSecretInput) {
  // 在 module load 阶段 throw（fail-fast），server/index.ts import 本模块时即触发，
  // 进程在 boot 前终止。错误信息友好打印到 stderr 让用户知道如何修复。
  // server/index.ts 不再重复检查（auth.ts 的 throw 先发生，那段代码不可达）。
  console.error(
    '[server] JWT_SECRET environment variable is required.\n' +
      'Copy .env.example to .env and set it. Generate one with:\n' +
      '  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
  )
  process.exit(1)
}
// 单独声明为 string，让所有后续函数能拿到 narrowed 类型
// （直接对 process.env.X 做 narrowing 不会跨函数保留，因为 TS 视 env 在执行中可变）
const JWT_SECRET: string = jwtSecretInput

export interface AuthUser {
  userId: number
  username: string
}

export interface AppEnv {
  Variables: {
    user: AuthUser
  }
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10)
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash)
}

export function signToken(userId: number, username: string): string {
  return jwt.sign({ userId, username }, JWT_SECRET, { expiresIn: '7d' })
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    if (typeof payload === 'string') return null
    return extractUser(payload)
  } catch {
    return null
  }
}

function extractUser(payload: JwtPayload): AuthUser | null {
  const { userId, username } = payload
  if (typeof userId !== 'number' || typeof username !== 'string') return null
  return { userId, username }
}

export async function authMiddleware(c: Context<AppEnv>, next: Next): Promise<Response | void> {
  const header = c.req.header('Authorization')
  if (!header || !header.toLowerCase().startsWith('bearer ')) {
    return c.json({ error: 'Unauthorized' }, 401)
  }
  const token = header.slice(7).trim()
  const user = verifyToken(token)
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401)
  }
  c.set('user', user)
  await next()
}
