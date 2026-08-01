/**
 * tests/core/api-client.test.ts — getPetState / putPetState / sendPetStateBeacon
 *
 * 用 vi.spyOn(globalThis, 'fetch') mock fetch，验证：
 *   - getPetState 成功 → 返回正确数据 + 带 Authorization header
 *   - getPetState 401 → 抛 UnauthorizedError + 清 token
 *   - getPetState 网络错误（fetch reject）→ 抛普通 Error
 *   - putPetState 成功 → 返回更新后 snapshot + PUT 方法
 *   - sendPetStateBeacon → 调用 fetch 且 keepalive: true（用 fetch keepalive 替代 sendBeacon）
 */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  getPetState,
  putPetState,
  sendPetStateBeacon,
  UnauthorizedError,
} from '../../src/lib/api'
import { getToken, setToken, clearToken } from '../../src/lib/authClient'

interface FetchMock {
  calls: { url: string; init: RequestInit }[]
  mockClear: () => void
}

function mockFetch(responses: ((url: string, init: RequestInit) => Response)[]): FetchMock {
  const calls: { url: string; init: RequestInit }[] = []
  let index = 0
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : (input as URL).toString()
    calls.push({ url, init: init ?? {} })
    const factory = responses[index] ?? responses[responses.length - 1]
    index += 1
    return Promise.resolve(factory!(url, init ?? {}))
  })
  return {
    calls,
    mockClear: () => spy.mockClear(),
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('getPetState', () => {
  afterEach(() => {
    clearToken()
    vi.restoreAllMocks()
  })

  it('returns parsed PetStateResponse with Authorization header', async () => {
    setToken('jwt-abc')
    const fetchMock = mockFetch([
      () =>
        jsonResponse({
          posX: 100,
          posY: 200,
          mood: { value: 87.5, lastUpdated: 1234 },
          serverTime: 5000,
        }),
    ])
    const resp = await getPetState()
    expect(resp).toEqual({
      posX: 100,
      posY: 200,
      mood: { value: 87.5, lastUpdated: 1234 },
      serverTime: 5000,
    })
    expect(fetchMock.calls[0]!.url).toBe('/api/pet/state')
    const headers = new Headers(fetchMock.calls[0]!.init.headers)
    expect(headers.get('Authorization')).toBe('Bearer jwt-abc')
  })

  it('throws UnauthorizedError and clears token on 401', async () => {
    setToken('jwt-stale')
    mockFetch([() => jsonResponse({ error: 'invalid token' }, 401)])
    await expect(getPetState()).rejects.toBeInstanceOf(UnauthorizedError)
    expect(getToken()).toBeNull()
  })

  it('throws Error on non-401 failure status', async () => {
    setToken('jwt-abc')
    mockFetch([() => jsonResponse({ error: 'internal' }, 500)])
    await expect(getPetState()).rejects.toThrow(/internal/)
  })

  it('throws plain Error on network failure (fetch rejects)', async () => {
    setToken('jwt-abc')
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('failed to fetch'))
    await expect(getPetState()).rejects.toThrow(/failed to fetch/)
  })

  it('omits Authorization header when no token set', async () => {
    clearToken()
    const fetchMock = mockFetch([
      () =>
        jsonResponse({
          posX: 0,
          posY: 0,
          mood: { value: 100, lastUpdated: 0 },
          serverTime: 1,
        }),
    ])
    await getPetState()
    const headers = new Headers(fetchMock.calls[0]!.init.headers)
    expect(headers.has('Authorization')).toBe(false)
  })
})

describe('putPetState', () => {
  afterEach(() => {
    clearToken()
    vi.restoreAllMocks()
  })

  it('sends PUT with JSON body and returns PetStatePutResponse', async () => {
    setToken('jwt-abc')
    const fetchMock = mockFetch([
      () =>
        jsonResponse({
          mood: { value: 89, lastUpdated: 6000 },
          serverTime: 6000,
        }),
    ])
    const resp = await putPetState({ posX: 1340, posY: 728, moodValue: 89 })
    expect(resp).toEqual({
      mood: { value: 89, lastUpdated: 6000 },
      serverTime: 6000,
    })
    expect(fetchMock.calls[0]!.init.method).toBe('PUT')
    const headers = new Headers(fetchMock.calls[0]!.init.headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('Authorization')).toBe('Bearer jwt-abc')
    expect(fetchMock.calls[0]!.init.body).toBe(
      JSON.stringify({ posX: 1340, posY: 728, moodValue: 89 }),
    )
  })

  it('throws UnauthorizedError on 401', async () => {
    setToken('jwt-stale')
    mockFetch([() => jsonResponse({ error: 'no' }, 401)])
    await expect(putPetState({ posX: 0, posY: 0, moodValue: 50 })).rejects.toBeInstanceOf(
      UnauthorizedError,
    )
    expect(getToken()).toBeNull()
  })
})

describe('sendPetStateBeacon', () => {
  afterEach(() => {
    clearToken()
    vi.restoreAllMocks()
  })

  it('calls fetch with keepalive:true, PUT method, and Authorization header', async () => {
    setToken('jwt-abc')
    const fetchMock = mockFetch([() => jsonResponse({}, 200)])
    const result = await sendPetStateBeacon({ posX: 1, posY: 2, moodValue: 50 })
    expect(result).toBe(true)
    expect(fetchMock.calls[0]!.init.method).toBe('PUT')
    expect(fetchMock.calls[0]!.init.keepalive).toBe(true)
    const headers = new Headers(fetchMock.calls[0]!.init.headers)
    expect(headers.get('Authorization')).toBe('Bearer jwt-abc')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(fetchMock.calls[0]!.init.body).toBe(
      JSON.stringify({ posX: 1, posY: 2, moodValue: 50 }),
    )
  })

  it('returns false when fetch throws (network failure)', async () => {
    setToken('jwt-abc')
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'))
    const result = await sendPetStateBeacon({ posX: 1, posY: 2, moodValue: 50 })
    expect(result).toBe(false)
  })

  it('still sends Authorization header even when fetch resolves non-ok', async () => {
    // keepalive 路径不解析响应体，只看 fetch 是否成功派发
    setToken('jwt-abc')
    const fetchMock = mockFetch([() => jsonResponse({ error: 'bad' }, 500)])
    // 500 在 keepalive 路径不算 reject → 返回 true
    const result = await sendPetStateBeacon({ posX: 1, posY: 2, moodValue: 50 })
    expect(result).toBe(true)
    expect(fetchMock.calls[0]!.init.keepalive).toBe(true)
  })

  it('omits Authorization header when no token', async () => {
    clearToken()
    const fetchMock = mockFetch([() => jsonResponse({}, 200)])
    await sendPetStateBeacon({ posX: 1, posY: 2, moodValue: 50 })
    const headers = new Headers(fetchMock.calls[0]!.init.headers)
    expect(headers.has('Authorization')).toBe(false)
  })
})
