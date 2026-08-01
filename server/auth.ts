/**
 * server/auth.ts — JWT 签发/校验 + bcrypt + Hono auth middleware
 *
 * 设计要点：
 * - JWT_SECRET 通过环境变量注入；缺失时回退到 dev 占位符（仅本地开发）。
 * - authMiddleware 把 `{ userId, username }` 注入到 Hono Context Variables，
 *   下游路由通过 `c.get('user')` 类型安全读取。
 * - `AppEnv` 是后端所有 Hono 实例共享的 Env 类型。
 */
import bcrypt from 'bcryptjs'
import jwt, { type JwtPayload } from 'jsonwebtoken'
import type { Context, Next } from 'hono'

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me'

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
