/**
 * server/routes/pet.ts — GET / PUT /api/pet/state
 *
 * 约束 2（服务端体现）：
 *   GET 永远返回**原始 MoodSnapshot 锚点**（{ value, lastUpdated }），
 *   不在后端算衰减；客户端用 `computeMood(snapshot, serverTime)` 自行计算。
 *
 * PUT 关键点：
 *   - body 是 partial：`{ posX?, posY?, moodValue?, visualState?, lastInteractionAt? }`
 *   - 服务端用 `Date.now()` 覆盖 mood_updated_at（**不信任客户端时钟**）
 *   - 未传的字段由 SQL 层 COALESCE 保留旧值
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
  VisualState,
} from '@shared/types'

interface PetPutBody {
  posX?: unknown
  posY?: unknown
  moodValue?: unknown
  visualState?: unknown
  lastInteractionAt?: unknown
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * 受服务端信任的客户端 visualState 白名单。其他字符串（含恶意构造）→ 400。
 * 持久化下来后客户端会用这个值恢复 sleeping 计时上下文。
 */
const ALLOWED_VISUAL_STATES: ReadonlySet<VisualState> = new Set([
  'idle',
  'dragging',
  'falling',
  'sleeping',
  'petted',
])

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
    // row.visual_state 来自 schema DEFAULT 'idle' 或 client PUT 的合法值；
    // cast 前用白名单 double-check，防 DB 数据被外部直接改坏。
    const visualState = ALLOWED_VISUAL_STATES.has(row.visual_state as VisualState)
      ? (row.visual_state as VisualState)
      : 'idle'
    const response: PetStateResponse = {
      posX: row.pos_x,
      posY: row.pos_y,
      mood: { value: row.mood_value, lastUpdated: row.mood_updated_at },
      visualState,
      lastInteractionAt: row.last_interaction_at,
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
    if (
      body.visualState !== undefined &&
      (typeof body.visualState !== 'string' || !ALLOWED_VISUAL_STATES.has(body.visualState as VisualState))
    ) {
      return c.json<ErrorResponse>(
        { error: 'visualState must be one of idle/dragging/falling/sleeping/petted' },
        400,
      )
    }
    if (body.lastInteractionAt !== undefined && !isFiniteNumber(body.lastInteractionAt)) {
      return c.json<ErrorResponse>(
        { error: 'lastInteractionAt must be a finite number' },
        400,
      )
    }
    if (typeof body.lastInteractionAt === 'number' && body.lastInteractionAt < 0) {
      return c.json<ErrorResponse>(
        { error: 'lastInteractionAt must be non-negative' },
        400,
      )
    }

    // 校验已经完成（上面所有 isFiniteNumber / typeof / 白名单 check），把字段提取到
    // 类型确定的局部变量。原 body 字段是 unknown，进入下方事务闭包后 narrowing 失效，
    // 直接用会在 store.upsertPetState 的 number 形参处报 TS 错误。
    const inPosX = body.posX as number | undefined
    const inPosY = body.posY as number | undefined
    const inMoodValue = body.moodValue as number | undefined
    const inVisualState = body.visualState as VisualState | undefined
    const inLastInteractionAt = body.lastInteractionAt as number | undefined

    // SELECT + UPSERT + 重读必须在同一事务内，关闭并发 PUT 的 race window
    // （例如 keepalive flush 与下一次显著事件的 debounced PUT 撞在一起）。
    // better-sqlite3 的 transaction 是同步的，单条 PUT 仍是非并发的，但事务保证
    // 两个并发请求各自看到对方的写入，后写入者基于"已落库的最新 existing"做 fallback。
    const response = store.withTransaction(() => {
      const existing = store.getPetState(userId)
      const now = Date.now()
      const posX = inPosX ?? existing?.pos_x ?? 0
      const posY = inPosY ?? existing?.pos_y ?? 0
      const moodValue = inMoodValue ?? existing?.mood_value ?? MOOD_MAX
      const moodUpdatedAt = inMoodValue !== undefined ? now : (existing?.mood_updated_at ?? now)
      // 未传字段 fallback 到 existing（routes 层 fallback 比 SQL COALESCE 更可控——
      // COALESCE 在 INSERT VALUES 里会先吃掉 DEFAULT 'idle'，导致 ON CONFLICT 失效）
      const visualState = inVisualState ?? (existing?.visual_state ?? 'idle')
      const lastInteractionAt = inLastInteractionAt ?? (existing?.last_interaction_at ?? 0)

      store.upsertPetState(
        userId,
        posX,
        posY,
        moodValue,
        moodUpdatedAt,
        visualState,
        lastInteractionAt,
        now,
      )

      // 重读以拿到 COALESCE 后的真实落库值（未传字段保留旧值）
      const updated = store.getPetState(userId)!
      const persistedVisualState = ALLOWED_VISUAL_STATES.has(updated.visual_state as VisualState)
        ? (updated.visual_state as VisualState)
        : 'idle'

      const putResponse: PetStatePutResponse = {
        mood: { value: moodValue, lastUpdated: moodUpdatedAt },
        visualState: persistedVisualState,
        lastInteractionAt: updated.last_interaction_at,
        serverTime: now,
      }
      return putResponse
    })
    return c.json<PetStatePutResponse>(response)
  })

  return petRoutes
}
