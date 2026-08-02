/**
 * tests/core/api.auth.test.ts — POST /api/register · POST /api/login · GET /api/me
 *
 * 用 Hono 进程内 test client (app.request) + in-memory SQLite。
 */
// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest'
import { buildApp, registerUser, bearer, type TestApp } from '../helpers/buildApp'
import { _resetLoginRateLimitForTests } from '../../server/routes/auth'

describe('POST /api/register', () => {
  let testApp: TestApp
  beforeEach(() => {
    testApp = buildApp()
  })

  it('returns 201 + token + user on valid registration', async () => {
    const res = await testApp.app.request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    })
    expect(res.status).toBe(201)
    const body = (await res.json()) as { token: string; user: { id: number; username: string } }
    expect(typeof body.token).toBe('string')
    expect(body.token.length).toBeGreaterThan(0)
    expect(body.user.username).toBe('alice')
    expect(body.user.id).toBeGreaterThan(0)
  })

  it('initializes pet_state with default mood=100 on registration', async () => {
    const { userId } = await registerUser(testApp.app)
    const row = testApp.store.getPetState(userId)
    expect(row).toBeDefined()
    expect(row!.mood_value).toBe(100)
    expect(row!.pos_x).toBe(0)
    expect(row!.pos_y).toBe(0)
  })

  it('returns 409 when username already exists', async () => {
    await registerUser(testApp.app, 'alice')
    const res = await testApp.app.request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'different456' }),
    })
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error).toBeTruthy()
  })

  it('returns 409 even when only casing differs (COLLATE NOCASE)', async () => {
    await registerUser(testApp.app, 'alice')
    const res = await testApp.app.request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ALICE', password: 'different456' }),
    })
    expect(res.status).toBe(409)
  })

  it('returns 400 when username is missing', async () => {
    const res = await testApp.app.request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'password123' }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when password is too short (< 6 chars)', async () => {
    const res = await testApp.app.request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob', password: '12345' }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 when username exceeds 32 chars', async () => {
    const res = await testApp.app.request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'a'.repeat(33), password: 'password123' }),
    })
    expect(res.status).toBe(400)
  })

  it('returns 400 on invalid JSON body', async () => {
    const res = await testApp.app.request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not-json',
    })
    expect(res.status).toBe(400)
  })
})

describe('POST /api/login', () => {
  let testApp: TestApp
  beforeEach(async () => {
    // loginBuckets 是模块级 Map，跨 testApp 不重置；每个测试前手动清空
    _resetLoginRateLimitForTests()
    testApp = buildApp()
    await registerUser(testApp.app, 'alice', 'password123')
  })

  it('returns 200 + token on correct password', async () => {
    const res = await testApp.app.request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { token: string; user: { id: number; username: string } }
    expect(typeof body.token).toBe('string')
    expect(body.user.username).toBe('alice')
  })

  it('returns 401 on wrong password', async () => {
    const res = await testApp.app.request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'wrong-password' }),
    })
    expect(res.status).toBe(401)
  })

  it('returns 401 when user does not exist (no existence leak)', async () => {
    const res = await testApp.app.request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ghost', password: 'password123' }),
    })
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe('Invalid credentials')
  })

  it('matches username case-insensitively (COLLATE NOCASE)', async () => {
    const res = await testApp.app.request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ALICE', password: 'password123' }),
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { user: { username: string } }
    expect(body.user.username).toBe('alice')
  })

  it('returns 400 on missing fields', async () => {
    const res = await testApp.app.request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice' }),
    })
    expect(res.status).toBe(400)
  })
})

describe('POST /api/login — rate limit', () => {
  let testApp: TestApp
  beforeEach(() => {
    _resetLoginRateLimitForTests()
    testApp = buildApp()
  })

  it('returns 429 after 10 attempts from same IP within 1 minute', async () => {
    await registerUser(testApp.app, 'alice', 'password123')
    // 用 x-forwarded-for 模拟固定 IP，避免被其他用例的 'unknown' bucket 干扰
    const headers = {
      'Content-Type': 'application/json',
      'x-forwarded-for': '203.0.113.7',
    }
    // 前 10 次（含成功 + 失败）应都被处理
    for (let i = 0; i < 10; i++) {
      const res = await testApp.app.request('/api/login', {
        method: 'POST',
        headers,
        body: JSON.stringify({ username: 'alice', password: 'password123' }),
      })
      expect(res.status).toBe(200)
    }
    // 第 11 次应被限流
    const blocked = await testApp.app.request('/api/login', {
      method: 'POST',
      headers,
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    })
    expect(blocked.status).toBe(429)
    const body = (await blocked.json()) as { error: string }
    expect(body.error).toMatch(/too many/i)
    // Retry-After header 必须存在且为正整数（秒）
    const retryAfter = blocked.headers.get('retry-after')
    expect(retryAfter).toBeTruthy()
    expect(Number(retryAfter)).toBeGreaterThan(0)
  })

  it('counts failed attempts toward the limit (prevents brute-force)', async () => {
    await registerUser(testApp.app, 'alice', 'password123')
    const headers = {
      'Content-Type': 'application/json',
      'x-forwarded-for': '198.51.100.42',
    }
    // 10 次错误密码（合法长度，绕过前置校验，走真实密码比较）
    for (let i = 0; i < 10; i++) {
      const res = await testApp.app.request('/api/login', {
        method: 'POST',
        headers,
        body: JSON.stringify({ username: 'alice', password: 'wrongpass' }),
      })
      expect(res.status).toBe(401)
    }
    // 第 11 次正确密码也应被限流
    const blocked = await testApp.app.request('/api/login', {
      method: 'POST',
      headers,
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    })
    expect(blocked.status).toBe(429)
  })

  it('isolates rate limit per IP (different IPs do not interfere)', async () => {
    await registerUser(testApp.app, 'alice', 'password123')
    // IP A：撞满限流
    const headersA = {
      'Content-Type': 'application/json',
      'x-forwarded-for': '10.0.0.1',
    }
    for (let i = 0; i < 10; i++) {
      await testApp.app.request('/api/login', {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({ username: 'alice', password: 'password123' }),
      })
    }
    const blocked = await testApp.app.request('/api/login', {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    })
    expect(blocked.status).toBe(429)
    // IP B：未撞限流，应能登录
    const headersB = {
      'Content-Type': 'application/json',
      'x-forwarded-for': '10.0.0.2',
    }
    const resB = await testApp.app.request('/api/login', {
      method: 'POST',
      headers: headersB,
      body: JSON.stringify({ username: 'alice', password: 'password123' }),
    })
    expect(resB.status).toBe(200)
  })
})

describe('GET /api/me', () => {
  let testApp: TestApp
  beforeEach(() => {
    testApp = buildApp()
  })

  it('returns 401 when no Authorization header is present', async () => {
    const res = await testApp.app.request('/api/me')
    expect(res.status).toBe(401)
  })

  it('returns 401 when token is malformed', async () => {
    const res = await testApp.app.request('/api/me', {
      headers: bearer('not-a-jwt'),
    })
    expect(res.status).toBe(401)
  })

  it('returns 401 when Authorization header lacks Bearer prefix', async () => {
    const { token } = await registerUser(testApp.app)
    const res = await testApp.app.request('/api/me', {
      headers: { Authorization: token },
    })
    expect(res.status).toBe(401)
  })

  it('returns user info on valid token', async () => {
    const { token, userId, username } = await registerUser(testApp.app, 'alice')
    const res = await testApp.app.request('/api/me', { headers: bearer(token) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { user: { id: number; username: string } }
    expect(body.user.id).toBe(userId)
    expect(body.user.username).toBe(username)
  })
})
