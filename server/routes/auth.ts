/**
 * server/routes/auth.ts — 注册 / 登录 / me（factory stub，阶段 3 commit 1 占位）
 */
import { Hono } from 'hono'
import type { DbStore } from '../db'

export function createAuthRoutes(_store: DbStore) {
  const routes = new Hono()
  routes.post('/api/register', (c) => c.json({ error: 'Not implemented' }, 501))
  routes.post('/api/login', (c) => c.json({ error: 'Not implemented' }, 501))
  routes.get('/api/me', (c) => c.json({ error: 'Not implemented' }, 501))
  return routes
}
