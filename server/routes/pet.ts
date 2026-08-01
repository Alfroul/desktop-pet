/**
 * server/routes/pet.ts — pet state GET / PUT stub
 */
import { Hono } from 'hono'

export const petRoutes = new Hono()

petRoutes.get('/api/pet/state', (c) => c.json({ error: 'Not implemented' }, 501))
petRoutes.put('/api/pet/state', (c) => c.json({ error: 'Not implemented' }, 501))
