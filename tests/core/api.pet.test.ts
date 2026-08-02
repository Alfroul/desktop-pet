/**
 * tests/core/api.pet.test.ts — GET / PUT /api/pet/state
 *
 * 重点验证约束 2（后端永不主动算衰减）：
 *   - GET 返回**原始 MoodSnapshot**（不应用 computeMood）
 *   - 客户端拿到 snapshot + serverTime 后，用同份 shared/mood.ts 自行算衰减
 *   - PUT 时 mood_updated_at 由服务端 Date.now() 决定（不信任客户端时钟）
 */
// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { computeMood } from '@shared/mood'
import { MOOD_DECAY_PER_HOUR } from '@shared/constants'
import { buildApp, registerUser, bearer, type TestApp } from '../helpers/buildApp'

describe('GET /api/pet/state', () => {
  let testApp: TestApp
  let token: string
  beforeEach(async () => {
    testApp = buildApp()
    const auth = await registerUser(testApp.app)
    token = auth.token
  })

  it('returns 401 without auth', async () => {
    const res = await testApp.app.request('/api/pet/state')
    expect(res.status).toBe(401)
  })

  it('returns default state right after registration (mood=100)', async () => {
    const res = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      posX: number
      posY: number
      mood: { value: number; lastUpdated: number }
      serverTime: number
    }
    expect(body.posX).toBe(0)
    expect(body.posY).toBe(0)
    expect(body.mood.value).toBe(100)
    expect(body.mood.lastUpdated).toBeGreaterThan(0)
    expect(body.serverTime).toBeGreaterThan(0)
    expect(body.serverTime).toBeGreaterThanOrEqual(body.mood.lastUpdated)
  })

  it('returns the RAW snapshot — backend does NOT apply computeMood (constraint 2)', async () => {
    // 把 mood_updated_at 手动改为 2 小时前，模拟"很久没互动"
    const { userId } = await parseTokenUser(testApp, token)
    const twoHoursAgo = Date.now() - 2 * 3_600_000
    // mood_value 仍是 100（注册默认），但 lastUpdated 是 2 小时前
    testApp.db
      .prepare('UPDATE pet_state SET mood_updated_at = ? WHERE user_id = ?')
      .run(twoHoursAgo, userId)

    const res = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { mood: { value: number; lastUpdated: number } }
    // 关键断言：后端返回原始 value=100，没算衰减
    expect(body.mood.value).toBe(100)
    expect(body.mood.lastUpdated).toBe(twoHoursAgo)
  })

  it('end-to-end: client computes decay via shared/mood.ts using serverTime', async () => {
    // 同上：模拟 2 小时未互动
    const { userId } = await parseTokenUser(testApp, token)
    const twoHoursAgo = Date.now() - 2 * 3_600_000
    testApp.db
      .prepare('UPDATE pet_state SET mood_updated_at = ? WHERE user_id = ?')
      .run(twoHoursAgo, userId)

    const res = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    const body = (await res.json()) as {
      mood: { value: number; lastUpdated: number }
      serverTime: number
    }
    // 客户端用同份纯函数算"当前心情"——应当已衰减
    const currentMood = computeMood(body.mood, body.serverTime)
    const expectedDecay = 2 * MOOD_DECAY_PER_HOUR
    // 容差 0.01：serverTime 与 mood.lastUpdated 都来自服务端 Date.now()，
    // 但 UPDATE 到 GET 之间有几 ms 的真实间隔，会算出"多衰减一点点"。
    // 用绝对容差而非 toBeCloseTo(x, 5)（0.5×10⁻⁵）以避免浮点漂移 flake。
    expect(Math.abs(currentMood - (100 - expectedDecay))).toBeLessThan(0.01)
  })
})

describe('PUT /api/pet/state', () => {
  let testApp: TestApp
  let token: string
  beforeEach(async () => {
    testApp = buildApp()
    const auth = await registerUser(testApp.app)
    token = auth.token
  })

  it('returns 401 without auth', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ posX: 1 }),
    })
    expect(res.status).toBe(401)
  })

  it('updates position only; mood snapshot untouched', async () => {
    const beforeRes = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    const before = (await beforeRes.json()) as { mood: { value: number; lastUpdated: number } }

    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ posX: 100, posY: 200 }),
    })
    expect(res.status).toBe(200)

    const afterRes = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    const after = (await afterRes.json()) as {
      posX: number
      posY: number
      mood: { value: number; lastUpdated: number }
    }
    expect(after.posX).toBe(100)
    expect(after.posY).toBe(200)
    // mood 没动：value 和 lastUpdated 都不变
    expect(after.mood.value).toBe(before.mood.value)
    expect(after.mood.lastUpdated).toBe(before.mood.lastUpdated)
  })

  it('updates moodValue and stamps lastUpdated with server time', async () => {
    const beforeRes = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    const before = (await beforeRes.json()) as { mood: { value: number; lastUpdated: number } }

    const t0 = Date.now()
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ moodValue: 50 }),
    })
    const t1 = Date.now()
    expect(res.status).toBe(200)
    const putBody = (await res.json()) as {
      mood: { value: number; lastUpdated: number }
      serverTime: number
    }
    expect(putBody.mood.value).toBe(50)
    // 服务端时钟覆盖客户端时钟；时间戳必须在请求处理窗口内
    expect(putBody.mood.lastUpdated).toBeGreaterThanOrEqual(t0)
    expect(putBody.mood.lastUpdated).toBeLessThanOrEqual(t1)
    expect(putBody.serverTime).toBe(putBody.mood.lastUpdated)
    expect(putBody.mood.lastUpdated).toBeGreaterThan(before.mood.lastUpdated)

    // GET 验证持久化
    const afterRes = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    const after = (await afterRes.json()) as { mood: { value: number; lastUpdated: number } }
    expect(after.mood.value).toBe(50)
    expect(after.mood.lastUpdated).toBe(putBody.mood.lastUpdated)
  })

  it('returns 400 when moodValue is NaN', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ moodValue: Number.NaN }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when moodValue is Infinity', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ moodValue: Number.POSITIVE_INFINITY }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when moodValue exceeds MOOD_MAX', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ moodValue: 101 }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when posX is out of range', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ posX: 99_999 }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when posY is negative', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ posY: -1 }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 on invalid JSON body', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: 'not-json',
    })
    expect(res.status).toBe(400)
  })

  it('treats empty body as no-op and returns 200', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: '{}',
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { mood: { value: number } }
    // 默认 mood=100，未变
    expect(body.mood.value).toBe(100)
  })

  it('server overwrites client-provided lastUpdated by ignoring it', async () => {
    // 客户端尝试伪造 lastUpdated（即使被解析为字段，服务端必须忽略它）
    const fakeLastUpdated = 0 // 1970-01-01
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ moodValue: 42, lastUpdated: fakeLastUpdated }),
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { mood: { lastUpdated: number } }
    // 服务端必须用 Date.now()，绝不能是 0
    expect(body.mood.lastUpdated).toBeGreaterThan(Date.now() - 5_000)
  })

  it('persists visualState + lastInteractionAt; GET round-trips them', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({
        visualState: 'sleeping',
        lastInteractionAt: 12_345,
      }),
    })
    expect(res.status).toBe(200)
    const putBody = (await res.json()) as {
      visualState: string
      lastInteractionAt: number
    }
    expect(putBody.visualState).toBe('sleeping')
    expect(putBody.lastInteractionAt).toBe(12_345)

    // GET 验证持久化（不只存在内存）
    const getRes = await testApp.app.request('/api/pet/state', { headers: bearer(token) })
    const getBody = (await getRes.json()) as {
      visualState: string
      lastInteractionAt: number
    }
    expect(getBody.visualState).toBe('sleeping')
    expect(getBody.lastInteractionAt).toBe(12_345)
  })

  it('omitting visualState on PUT preserves previous value (COALESCE)', async () => {
    // 先 PUT sleeping
    await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ visualState: 'sleeping' }),
    })
    // 再 PUT 心情（不传 visualState）→ sleeping 应保留
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ moodValue: 50 }),
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { visualState: string }
    expect(body.visualState).toBe('sleeping')
  })

  it('rejects unknown visualState with 400', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ visualState: 'flying' }),
    })
    expect(res.status).toBe(400)
  })

  it('rejects negative lastInteractionAt with 400', async () => {
    const res = await testApp.app.request('/api/pet/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ lastInteractionAt: -1 }),
    })
    expect(res.status).toBe(400)
  })
})

/**
 * 从 JWT 中解出 userId（测试专用，避免在测试里依赖 server/auth 内部）
 */
async function parseTokenUser(
  testApp: TestApp,
  token: string,
): Promise<{ userId: number; username: string }> {
  const res = await testApp.app.request('/api/me', { headers: bearer(token) })
  if (res.status !== 200) {
    throw new Error(`parseTokenUser: /api/me returned ${res.status}`)
  }
  const body = (await res.json()) as { user: { id: number; username: string } }
  return { userId: body.user.id, username: body.user.username }
}
