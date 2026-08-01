/**
 * src/lib/authClient.ts — JWT 存取 + auth API
 *
 * 契约：AuthTokenResponse / MeResponse（@shared/types）。
 * Token 永远从 localStorage 读写，不缓存到内存。
 */
import type { AuthTokenResponse, MeResponse } from '@shared/types'

const TOKEN_KEY = 'pet_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

export class AuthError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'AuthError'
    this.status = status
  }
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown }
    if (typeof body.error === 'string') return body.error
  } catch {
    /* fallthrough */
  }
  return `request failed (${res.status})`
}

async function postAuth(path: string, username: string, password: string): Promise<AuthTokenResponse> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!res.ok) {
    throw new AuthError(await readErrorMessage(res), res.status)
  }
  return (await res.json()) as AuthTokenResponse
}

export function register(username: string, password: string): Promise<AuthTokenResponse> {
  return postAuth('/api/register', username, password)
}

export function login(username: string, password: string): Promise<AuthTokenResponse> {
  return postAuth('/api/login', username, password)
}

export async function fetchMe(): Promise<MeResponse | null> {
  const token = getToken()
  if (!token) return null
  const res = await fetch('/api/me', {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (res.status === 401) {
    clearToken()
    return null
  }
  if (!res.ok) {
    throw new AuthError(await readErrorMessage(res), res.status)
  }
  return (await res.json()) as MeResponse
}
