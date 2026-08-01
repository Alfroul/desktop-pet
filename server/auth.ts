/**
 * server/auth.ts — JWT 签发/校验 + bcrypt + Hono auth middleware
 *
 * Spike 阶段：全部 throw / middleware 直通。业务逻辑留给阶段 3。
 */
import type { Context, Next } from 'hono'

export async function hashPassword(plain: string): Promise<string> {
  throw new Error('Not implemented — 阶段 3')
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  throw new Error('Not implemented — 阶段 3')
}

export function signToken(userId: number, username: string): string {
  throw new Error('Not implemented — 阶段 3')
}

export function verifyToken(token: string): { userId: number; username: string } | null {
  throw new Error('Not implemented — 阶段 3')
}

export async function authMiddleware(_c: Context, next: Next): Promise<Response | void> {
  // Spike：暂不验证 token，直接放行
  await next()
}
