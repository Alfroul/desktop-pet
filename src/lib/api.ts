/**
 * src/lib/api.ts — 鉴权 fetch 封装
 *
 * 自动附加 Authorization header；401 时清 token 并抛 UnauthorizedError，
 * 让上层（AuthProvider 监听 user 状态）路由到登录页。
 */
import { clearToken, getToken } from './authClient'

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    super(message)
    this.name = 'UnauthorizedError'
  }
}

export async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  const headers = new Headers(init.headers ?? {})
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const res = await fetch(url, { ...init, headers })
  if (res.status === 401) {
    clearToken()
    throw new UnauthorizedError()
  }
  if (!res.ok) {
    let message = `${url} failed (${res.status})`
    try {
      const body = (await res.json()) as { error?: unknown }
      if (typeof body.error === 'string') message = body.error
    } catch {
      /* keep default message */
    }
    throw new Error(message)
  }
  return (await res.json()) as T
}
