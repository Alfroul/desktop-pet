/**
 * tests/helpers/buildApp.ts — 构造 in-memory Hono 应用 + Store
 *
 * 每个 API 测试都从空 DB 起步，互不污染。返回 { app, store, db }：
 *   - app：Hono 实例，用 app.request(path, init) 做进程内调用（不开 HTTP 端口）
 *   - store：DbStore，测试可直接 UPDATE 内部状态以模拟时钟漂移等场景
 *   - db：底层 better-sqlite3 实例，可执行 db.exec() 等
 */
import Database, { type Database as DatabaseType } from 'better-sqlite3'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { initSchema, createStore, type DbStore } from '../../server/db'
import { createAuthRoutes } from '../../server/routes/auth'
import { createPetRoutes } from '../../server/routes/pet'

export interface TestApp {
  app: Hono
  store: DbStore
  db: DatabaseType
}

export function buildApp(): TestApp {
  const db = new Database(':memory:')
  initSchema(db)
  const store = createStore(db)

  const app = new Hono()
  app.use('*', cors({ origin: 'http://localhost:5173', credentials: true }))
  app.route('/', createAuthRoutes(store))
  app.route('/', createPetRoutes(store))

  return { app, store, db }
}

/**
 * 注册一个测试用户并返回 token + 用户信息。
 * 用于需要鉴权的测试用例的快速 setup。
 */
export async function registerUser(
  app: Hono,
  username = 'alice',
  password = 'password123',
): Promise<{ token: string; userId: number; username: string }> {
  const res = await app.request('/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (res.status !== 201) {
    throw new Error(`registerUser failed: status=${res.status} body=${await res.text()}`)
  }
  const body = (await res.json()) as { token: string; user: { id: number; username: string } }
  return { token: body.token, userId: body.user.id, username: body.user.username }
}

export function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` }
}
