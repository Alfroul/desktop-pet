/**
 * src/lib/api.ts — 鉴权 fetch 封装
 *
 * 自动附加 Authorization header；401 时清 token 并抛 UnauthorizedError，
 * 让上层（AuthProvider 监听 user 状态）路由到登录页。
 *
 * 阶段 8 新增：
 *   - getPetState / putPetState：GET/PUT /api/pet/state，复用 fetchJson
 *   - sendPetStateBeacon：页面卸载兜底，用 fetch keepalive 替代 navigator.sendBeacon
 *     （sendBeacon 只能 POST、Content-Type 受限、无法附 Authorization header；
 *      fetch keepalive 是更现代的方案，支持任意方法和 header，浏览器保证在页面
 *      关闭后仍会把请求发出去。）
 */
import { clearToken, getToken } from './authClient'
import type { PetStatePutResponse, PetStateRequest, PetStateResponse } from '@shared/types'

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    super(message)
    this.name = 'UnauthorizedError'
  }
}

/**
 * HTTP 非 2xx 错误（除 401 由 UnauthorizedError 占用外）。
 * 保留 status 让上层做差异化处理（如 404 不重试、5xx 退避重试）。
 */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
    this.name = 'HttpError'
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
    throw new HttpError(res.status, message)
  }
  return (await res.json()) as T
}

/**
 * GET /api/pet/state → 拉取持久化的宠物状态锚点 + serverTime。
 * 401 时由 fetchJson 自动清 token 抛 UnauthorizedError。
 */
export function getPetState(): Promise<PetStateResponse> {
  return fetchJson<PetStateResponse>('/api/pet/state')
}

/**
 * PUT /api/pet/state → 写入新快照（posX/posY/moodValue）。
 * 服务端用自己的 Date.now() 覆盖 lastUpdated，返回最终落库的 snapshot + serverTime。
 */
export function putPetState(body: PetStateRequest): Promise<PetStatePutResponse> {
  return fetchJson<PetStatePutResponse>('/api/pet/state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/**
 * 页面卸载时的兜底写入（visibilitychange:hidden / pagehide / beforeunload）。
 *
 * 用 fetch keepalive 替代 navigator.sendBeacon：
 *   - sendBeacon 只能 POST、Content-Type 受限、无自定义 header → 不适用于 PUT + Bearer
 *   - fetch keepalive 支持任意方法和 header，浏览器保证页面关闭后请求仍能发出
 *
 * 返回 true 表示 fetch 调用成功派发（不代表服务端响应成功——keepalive 请求的响应
 * 通常无法读到，因为页面已经卸载）。失败时返回 false，调用方可选择入队下次重试。
 */
export async function sendPetStateBeacon(body: PetStateRequest): Promise<boolean> {
  const token = getToken()
  try {
    await fetch('/api/pet/state', {
      method: 'PUT',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })
    return true
  } catch {
    return false
  }
}
