/**
 * server/routes/pet.ts — pet state GET / PUT（factory stub，阶段 3 commit 1 占位）
 */
import { Hono } from 'hono'
import type { DbStore } from '../db'

export function createPetRoutes(_store: DbStore) {
  const routes = new Hono()
  routes.get('/api/pet/state', (c) => c.json({ error: 'Not implemented' }, 501))
  routes.put('/api/pet/state', (c) => c.json({ error: 'Not implemented' }, 501))
  return routes
}
