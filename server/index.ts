/**
 * server/index.ts — Hono 启动入口
 *
 * 在启动时构造运行时 DB 单例 + Store，再注入到 routes 工厂。
 * 测试代码不走这里：tests/core/api.*.test.ts 通过 buildApp() helper 构造 in-memory 实例。
 */
import Database from 'better-sqlite3'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { initSchema, createStore } from './db'
import { createAuthRoutes } from './routes/auth'
import { createPetRoutes } from './routes/pet'

const dbFile = process.env.DATABASE_FILE || 'dev.db'
const db = new Database(dbFile)
initSchema(db)
const store = createStore(db)

if (!process.env.JWT_SECRET) {
  console.error(
    'JWT_SECRET environment variable is required (see .env.example). Server will not start.',
  )
  process.exit(1)
}

const app = new Hono()

// logger 中间件：dev 时打印每个请求的 method + path + status + 耗时，
// 生产环境也保留（请求量不大，调试便利 > 性能损耗）。如需静音可注释此处。
app.use('*', logger())

app.use(
  '*',
  cors({
    // 默认对齐 Vite dev server；部署到其他 origin 时通过 env 覆盖。
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  }),
)

app.route('/', createAuthRoutes(store))
app.route('/', createPetRoutes(store))

app.get('/api/health', (c) => c.json({ ok: true }))

const port = Number(process.env.PORT) || 3000

const server = serve({ fetch: app.fetch, port }, (info) => {
  // eslint-disable-next-line no-console
  console.log(`[server] Hono listening on http://localhost:${info.port}`)
})

process.on('SIGINT', () => {
  server.close()
  process.exit(0)
})
process.on('SIGTERM', () => {
  server.close()
  process.exit(0)
})
