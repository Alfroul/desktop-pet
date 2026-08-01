/**
 * server/routes/pet.ts — GET / PUT /api/pet/state
 *
 * 约束 2（服务端体现）：
 *   GET 永远返回**原始 MoodSnapshot 锚点**（{ value, lastUpdated }），
 *   不在后端算衰减；客户端用 `computeMood(snapshot, serverTime)` 自行计算。
 *
 * PUT 关键点：
 *   - body 是 partial：`{ posX?, posY?, moodValue? }`
 *   - 服务端用 `Date.now()` 覆盖 mood_updated_at（**不信任客户端时钟**）
 *   - UPSERT 写入；返回最终落库的 snapshot + serverTime 作为"真相来源"
 */
import { Hono } from 'hono'
import { AppEnv, authMiddleware } from '../auth'
import type { DbStore } from '../db'
import { MOOD_MAX, MOOD_MIN } from '@shared/constants'
import type {
  ErrorResponse,
  PetStatePutResponse,
  PetStateResponse,
} from '@shared/types'

interface PetPutBody {
  posX?: unknown
  posY?: unknown
  moodValue?: unknown
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * 服务端对 posX / posY 的硬上限。客户端 useDragInteraction 已 clamp 到视口，
 * 此处仅作 API 防御（恶意/陈旧客户端 PUT 越界值时拒绝）。
 * 10000 覆盖 8K 显示器（7680）+ 充裕余量；客户端用真实视口。
 */
const POSITION_MAX = 10_000

export function createPetRoutes(store: DbStore) {
  const petRoutes = new Hono<AppEnv>()

  petRoutes.get('/api/pet/state', authMiddleware, (c) => {
    const { userId } = c.get('user')
    const row = store.getPetState(userId)
    if (!row) {
      return c.json<ErrorResponse>({ error: 'Pet state not found' }, 404)
    }
    const response: PetStateResponse = {
      posX: row.pos_x,
      posY: row.pos_y,
      mood: { value: row.mood_value, lastUpdated: row.mood_updated_at },
      serverTime: Date.now(),
    }
    return c.json(response)
  })

  petRoutes.put('/api/pet/state', authMiddleware, async (c) => {
    const { userId } = c.get('user')
    const raw = await c.req.json().catch(() => null)
    if (typeof raw !== 'object' || raw === null) {
      return c.json<ErrorResponse>({ error: 'Invalid JSON body' }, 400)
    }
    const body = raw as PetPutBody

    if (body.posX !== undefined && !isFiniteNumber(body.posX)) {
      return c.json<ErrorResponse>({ error: 'posX must be a finite number' }, 400)
    }
    if (body.posY !== undefined && !isFiniteNumber(body.posY)) {
      return c.json<ErrorResponse>({ error: 'posY must be a finite number' }, 400)
    }
    if (typeof body.posX === 'number' && (body.posX < 0 || body.posX > POSITION_MAX)) {
      return c.json<ErrorResponse>(
        { error: `posX must be within [0, ${POSITION_MAX}]` },
        400,
      )
    }
    if (typeof body.posY === 'number' && (body.posY < 0 || body.posY > POSITION_MAX)) {
      return c.json<ErrorResponse>(
        { error: `posY must be within [0, ${POSITION_MAX}]` },
        400,
      )
    }
    if (body.moodValue !== undefined && !isFiniteNumber(body.moodValue)) {
      return c.json<ErrorResponse>({ error: 'moodValue must be a finite number' }, 400)
    }
    if (
      typeof body.moodValue === 'number' &&
      (body.moodValue < MOOD_MIN || body.moodValue > MOOD_MAX)
    ) {
      return c.json<ErrorResponse>(
        { error: `moodValue must be within [${MOOD_MIN}, ${MOOD_MAX}]` },
        400,
      )
    }

    const existing = store.getPetState(userId)
    const now = Date.now()
    const posX = body.posX ?? existing?.pos_x ?? 0
    const posY = body.posY ?? existing?.pos_y ?? 0
    const moodValue = body.moodValue ?? existing?.mood_value ?? MOOD_MAX
    const moodUpdatedAt = body.moodValue !== undefined ? now : (existing?.mood_updated_at ?? now)

    store.upsertPetState(userId, posX, posY, moodValue, moodUpdatedAt, now)

    const response: PetStatePutResponse = {
      mood: { value: moodValue, lastUpdated: moodUpdatedAt },
      serverTime: now,
    }
    return c.json<PetStatePutResponse>(response)
  })

  return petRoutes
}
