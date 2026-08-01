/**
 * server/routes/auth.ts — 注册 / 登录 / me stub
 */
import { Hono } from 'hono'

export const authRoutes = new Hono()

authRoutes.post('/api/register', (c) => c.json({ error: 'Not implemented' }, 501))
authRoutes.post('/api/login', (c) => c.json({ error: 'Not implemented' }, 501))
authRoutes.get('/api/me', (c) => c.json({ error: 'Not implemented' }, 501))
