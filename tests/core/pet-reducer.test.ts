/**
 * tests/core/pet-reducer.test.ts — petReducer 纯函数测试
 *
 * 直接调 reducer（不渲染组件）。覆盖完整 PetAction 行为。
 * 注意：DRAG_MOVE 不在 reducer 内 clamp（useDragInteraction 已 clamp，reducer 信任入参）。
 *
 * 阶段 6：新增 INTERACTION / DRAG_END 的 mood bump 行为覆盖。
 *   - bump 量：INTERACTION +2、DRAG_END +1
 *   - 用 fake timers 锁 Date.now() 避免衰减污染断言
 *   - 「mood 已衰减到 0」用「快照 value=100 + 时间前进 10 小时」模拟
 *
 * 阶段 7：PERSISTED_STATE_LOADED / TAB_UPDATE 入参改为 PetSnapshotBroadcast；
 *   mergeBroadcast 用 timestamp 仲裁（last-writer-wins，ADR-0006）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { petReducer } from '../../src/hooks/usePetReducer'
import type { PetSnapshotBroadcast, PetState } from '@shared/types'

function makeState(overrides: Partial<PetState> = {}): PetState {
  return {
    visualState: 'idle',
    position: { x: 100, y: 100 },
    velocity: { vx: 0, vy: 0 },
    moodSnapshot: { value: 80, lastUpdated: 1000 },
    lastInteractionAt: 1000,
    lastBroadcastTs: -Infinity,
    ...overrides,
  }
}

/**
 * 构造一个完整的 PetSnapshotBroadcast。所有字段默认合理，
 * 测试只需覆盖关心的字段；timestamp 默认 0（很久以前，会被任意 lastBroadcastTs 拒绝）。
 */
function makeBroadcast(
  overrides: Partial<PetSnapshotBroadcast> = {},
): PetSnapshotBroadcast {
  return {
    visualState: 'idle',
    position: { x: 0, y: 0 },
    velocity: { vx: 0, vy: 0 },
    moodSnapshot: { value: 0, lastUpdated: 0 },
    lastInteractionAt: 0,
    timestamp: 0,
    ...overrides,
  }
}

const BOUNDS = { w: 1000, h: 800, size: 80 }

describe('INTERACTION', () => {
  it('from idle → petted and updates lastInteractionAt', () => {
    const before = makeState({ visualState: 'idle' })
    const now = Date.now()
    const after = petReducer(before, { type: 'INTERACTION' })
    expect(after.visualState).toBe('petted')
    expect(after.lastInteractionAt).toBeGreaterThanOrEqual(now)
  })

  it('from sleeping → wakes up to idle (updates lastInteractionAt)', () => {
    const before = makeState({ visualState: 'sleeping', lastInteractionAt: 1000 })
    const now = Date.now()
    const after = petReducer(before, { type: 'INTERACTION' })
    expect(after.visualState).toBe('idle')
    expect(after.lastInteractionAt).toBeGreaterThanOrEqual(now)
  })

  it('from petted → keeps petted, refreshes lastInteractionAt (extends window)', () => {
    const before = makeState({ visualState: 'petted', lastInteractionAt: 1000 })
    const after = petReducer(before, { type: 'INTERACTION' })
    expect(after.visualState).toBe('petted')
    expect(after.lastInteractionAt).toBeGreaterThan(1000)
  })
})

describe('GO_SLEEP', () => {
  it('transitions to sleeping and keeps lastInteractionAt', () => {
    const before = makeState({ visualState: 'idle', lastInteractionAt: 1000 })
    const after = petReducer(before, { type: 'GO_SLEEP' })
    expect(after.visualState).toBe('sleeping')
    expect(after.lastInteractionAt).toBe(1000)
  })

  it('is idempotent when already sleeping', () => {
    const before = makeState({ visualState: 'sleeping' })
    const after = petReducer(before, { type: 'GO_SLEEP' })
    expect(after).toEqual(before)
  })
})

describe('WAKE_UP', () => {
  it('transitions to idle and updates lastInteractionAt', () => {
    const before = makeState({ visualState: 'sleeping', lastInteractionAt: 1000 })
    const now = Date.now()
    const after = petReducer(before, { type: 'WAKE_UP' })
    expect(after.visualState).toBe('idle')
    expect(after.lastInteractionAt).toBeGreaterThanOrEqual(now)
  })
})

describe('BACK_TO_IDLE', () => {
  it('returns to idle from petted without touching lastInteractionAt', () => {
    const before = makeState({ visualState: 'petted', lastInteractionAt: 1000 })
    const after = petReducer(before, { type: 'BACK_TO_IDLE' })
    expect(after.visualState).toBe('idle')
    expect(after.lastInteractionAt).toBe(1000)
  })
})

describe('PERSISTED_STATE_LOADED', () => {
  it('merges mood snapshot when incoming lastUpdated is newer', () => {
    const before = makeState({
      moodSnapshot: { value: 60, lastUpdated: 1000 },
    })
    const after = petReducer(before, {
      type: 'PERSISTED_STATE_LOADED',
      state: makeBroadcast({
        moodSnapshot: { value: 90, lastUpdated: 2000 },
        timestamp: 2000,
      }),
    })
    expect(after.moodSnapshot).toEqual({ value: 90, lastUpdated: 2000 })
  })

  it('keeps current mood snapshot when incoming lastUpdated is older', () => {
    const before = makeState({
      moodSnapshot: { value: 60, lastUpdated: 3000 },
    })
    const after = petReducer(before, {
      type: 'PERSISTED_STATE_LOADED',
      state: makeBroadcast({
        moodSnapshot: { value: 90, lastUpdated: 1000 },
        timestamp: 1000,
      }),
    })
    expect(after.moodSnapshot).toEqual({ value: 60, lastUpdated: 3000 })
  })

  it('overrides position and visualState when timestamp ≥ current.lastBroadcastTs', () => {
    const before = makeState({
      position: { x: 0, y: 0 },
      visualState: 'idle',
      lastBroadcastTs: 500,
    })
    const after = petReducer(before, {
      type: 'PERSISTED_STATE_LOADED',
      state: makeBroadcast({
        position: { x: 42, y: 7 },
        visualState: 'sleeping',
        timestamp: 500,
      }),
    })
    expect(after.position).toEqual({ x: 42, y: 7 })
    expect(after.visualState).toBe('sleeping')
    expect(after.lastBroadcastTs).toBe(500)
  })

  it('rejects non-mood fields when timestamp is older than lastBroadcastTs', () => {
    const before = makeState({
      position: { x: 200, y: 200 },
      visualState: 'sleeping',
      lastBroadcastTs: 2000,
    })
    const after = petReducer(before, {
      type: 'PERSISTED_STATE_LOADED',
      state: makeBroadcast({
        position: { x: 0, y: 0 },
        visualState: 'idle',
        timestamp: 1000, // 比 lastBroadcastTs 老
      }),
    })
    expect(after.position).toEqual({ x: 200, y: 200 })
    expect(after.visualState).toBe('sleeping')
    expect(after.lastBroadcastTs).toBe(2000)
  })
})

describe('TAB_UPDATE', () => {
  it('applies newer mood snapshot like PERSISTED_STATE_LOADED', () => {
    const before = makeState({
      moodSnapshot: { value: 50, lastUpdated: 1000 },
    })
    const after = petReducer(before, {
      type: 'TAB_UPDATE',
      state: makeBroadcast({
        moodSnapshot: { value: 75, lastUpdated: 1500 },
        timestamp: 1500,
      }),
    })
    expect(after.moodSnapshot).toEqual({ value: 75, lastUpdated: 1500 })
  })

  it('last-writer-wins: incoming.timestamp ≥ lastBroadcastTs accepts non-mood fields', () => {
    const before = makeState({
      position: { x: 0, y: 0 },
      visualState: 'idle',
      lastBroadcastTs: 1000,
    })
    const after = petReducer(before, {
      type: 'TAB_UPDATE',
      state: makeBroadcast({
        position: { x: 999, y: 999 },
        visualState: 'sleeping',
        timestamp: 1000, // 等于 lastBroadcastTs，仍接受（≥）
      }),
    })
    expect(after.position).toEqual({ x: 999, y: 999 })
    expect(after.visualState).toBe('sleeping')
  })

  it('last-writer-wins: incoming.timestamp < lastBroadcastTs rejects non-mood fields', () => {
    const before = makeState({
      position: { x: 500, y: 500 },
      visualState: 'idle',
      lastBroadcastTs: 2000,
    })
    const after = petReducer(before, {
      type: 'TAB_UPDATE',
      state: makeBroadcast({
        position: { x: 0, y: 0 },
        visualState: 'sleeping',
        timestamp: 1500,
      }),
    })
    expect(after.position).toEqual({ x: 500, y: 500 })
    expect(after.visualState).toBe('idle')
    expect(after.lastBroadcastTs).toBe(2000) // 不更新
  })

  it('mood arbitration is independent of timestamp (uses lastUpdated)', () => {
    // timestamp 较新但 moodSnapshot.lastUpdated 较旧：mood 字段被拒，non-mood 字段被接受
    const before = makeState({
      moodSnapshot: { value: 80, lastUpdated: 5000 },
      lastBroadcastTs: 100,
    })
    const after = petReducer(before, {
      type: 'TAB_UPDATE',
      state: makeBroadcast({
        moodSnapshot: { value: 50, lastUpdated: 3000 }, // 较老的 mood 锚点
        position: { x: 200, y: 200 },
        timestamp: 5000,
      }),
    })
    expect(after.moodSnapshot).toEqual({ value: 80, lastUpdated: 5000 }) // 保留较新 mood
    expect(after.position).toEqual({ x: 200, y: 200 }) // 接受较新位置
  })

  it('returns unchanged when both timestamp and mood.lastUpdated are older', () => {
    const before = makeState({
      moodSnapshot: { value: 80, lastUpdated: 5000 },
      position: { x: 300, y: 300 },
      lastBroadcastTs: 4000,
    })
    const after = petReducer(before, {
      type: 'TAB_UPDATE',
      state: makeBroadcast({
        moodSnapshot: { value: 50, lastUpdated: 1000 },
        position: { x: 0, y: 0 },
        timestamp: 3000,
      }),
    })
    expect(after).toBe(before) // 完全不变（同引用）
  })
})

describe('DRAG_START', () => {
  it('sets visualState=dragging, zeroes velocity, updates position and lastInteractionAt', () => {
    const before = makeState({
      visualState: 'idle',
      position: { x: 0, y: 0 },
      velocity: { vx: 99, vy: 99 },
      lastInteractionAt: 1000,
    })
    const now = Date.now()
    const after = petReducer(before, { type: 'DRAG_START', position: { x: 200, y: 300 } })
    expect(after.visualState).toBe('dragging')
    expect(after.position).toEqual({ x: 200, y: 300 })
    expect(after.velocity).toEqual({ vx: 0, vy: 0 })
    expect(after.lastInteractionAt).toBeGreaterThanOrEqual(now)
  })

  it('sleeping → dragging directly (no idle in between)', () => {
    const before = makeState({ visualState: 'sleeping' })
    const after = petReducer(before, { type: 'DRAG_START', position: { x: 50, y: 50 } })
    expect(after.visualState).toBe('dragging')
  })
})

describe('DRAG_MOVE', () => {
  it('is ignored when not in dragging state', () => {
    const before = makeState({ visualState: 'idle', position: { x: 100, y: 100 } })
    const after = petReducer(before, {
      type: 'DRAG_MOVE',
      position: { x: 500, y: 500 },
      timestamp: 2000,
    })
    expect(after).toBe(before)
  })

  it('updates position and lastInteractionAt when dragging', () => {
    const before = makeState({
      visualState: 'dragging',
      position: { x: 100, y: 100 },
      lastInteractionAt: 1000,
    })
    const after = petReducer(before, {
      type: 'DRAG_MOVE',
      position: { x: 150, y: 120 },
      timestamp: 2500,
    })
    expect(after.position).toEqual({ x: 150, y: 120 })
    expect(after.lastInteractionAt).toBe(2500)
  })
})

describe('DRAG_END', () => {
  it('returns to idle and zeroes velocity when velocity is near zero', () => {
    const before = makeState({
      visualState: 'dragging',
      position: { x: 100, y: 100 },
      lastInteractionAt: 1000,
    })
    const after = petReducer(before, {
      type: 'DRAG_END',
      position: { x: 100, y: 100 },
      velocity: { vx: 0, vy: 0 },
    })
    expect(after.visualState).toBe('idle')
    expect(after.velocity).toEqual({ vx: 0, vy: 0 })
    expect(after.lastInteractionAt).toBeGreaterThanOrEqual(1000)
  })

  it('transitions to falling with written velocity when velocity is non-zero', () => {
    const before = makeState({
      visualState: 'dragging',
      position: { x: 100, y: 100 },
    })
    const after = petReducer(before, {
      type: 'DRAG_END',
      position: { x: 100, y: 100 },
      velocity: { vx: 100, vy: -50 },
    })
    expect(after.visualState).toBe('falling')
    expect(after.velocity).toEqual({ vx: 100, vy: -50 })
  })

  it('treats small velocity below SETTLE_THRESHOLD as near-zero', () => {
    const before = makeState({ visualState: 'dragging' })
    const after = petReducer(before, {
      type: 'DRAG_END',
      position: { x: 0, y: 0 },
      velocity: { vx: 30, vy: -20 }, // both < SETTLE_THRESHOLD (50)
    })
    expect(after.visualState).toBe('idle')
    expect(after.velocity).toEqual({ vx: 0, vy: 0 })
  })
})

describe('PHYSICS_TICK', () => {
  it('is ignored when not in falling state', () => {
    const before = makeState({ visualState: 'idle', position: { x: 100, y: 100 } })
    const after = petReducer(before, {
      type: 'PHYSICS_TICK',
      dt: 0.016,
      bounds: BOUNDS,
    })
    expect(after).toBe(before)
  })

  it('updates position and velocity via stepPhysics when falling', () => {
    const before = makeState({
      visualState: 'falling',
      position: { x: 500, y: 0 },
      velocity: { vx: 0, vy: 0 },
    })
    const after = petReducer(before, {
      type: 'PHYSICS_TICK',
      dt: 1 / 60,
      bounds: { w: 1000, h: 2000, size: 80 }, // 高边界，不触底
    })
    expect(after.visualState).toBe('falling')
    expect(after.position.y).toBeGreaterThan(0)
    expect(after.velocity.vy).toBeGreaterThan(0)
  })

  it('settles to idle and zeroes velocity when stepPhysics reports settled', () => {
    // 让物体在地面附近、速度极小，下一帧 stepPhysics 会 settled=true
    const before = makeState({
      visualState: 'falling',
      position: { x: 500, y: 720 }, // floorY = 800 - 80 = 720
      velocity: { vx: 0, vy: 10 }, // vy 加上 gravity 后仍 < SETTLE_THRESHOLD
    })
    const after = petReducer(before, {
      type: 'PHYSICS_TICK',
      dt: 1 / 60,
      bounds: BOUNDS,
    })
    expect(after.visualState).toBe('idle')
    expect(after.velocity).toEqual({ vx: 0, vy: 0 })
    expect(after.position.y).toBe(720)
  })

  it('clamps position to viewport after physics step (resize protection)', () => {
    const before = makeState({
      visualState: 'falling',
      position: { x: 950, y: 720 }, // x 接近右边界
      velocity: { vx: 1000, vy: 0 },
    })
    const after = petReducer(before, {
      type: 'PHYSICS_TICK',
      dt: 1 / 60,
      bounds: BOUNDS, // w=1000, h=800, size=80, 最大合法 x=920
    })
    expect(after.position.x).toBeLessThanOrEqual(BOUNDS.w - BOUNDS.size)
    expect(after.position.x).toBeGreaterThanOrEqual(0)
  })
})

describe('INTERACTION / DRAG_END mood bump (阶段 6)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1000))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('INTERACTION bumps mood by +2 (based on current computeMood value)', () => {
    const before = makeState({
      visualState: 'idle',
      moodSnapshot: { value: 80, lastUpdated: 1000 },
    })
    const after = petReducer(before, { type: 'INTERACTION' })
    expect(after.moodSnapshot).toEqual({ value: 82, lastUpdated: 1000 })
  })

  it('INTERACTION from sleeping bumps mood and wakes to idle', () => {
    const before = makeState({
      visualState: 'sleeping',
      moodSnapshot: { value: 80, lastUpdated: 1000 },
    })
    const after = petReducer(before, { type: 'INTERACTION' })
    expect(after.visualState).toBe('idle')
    expect(after.moodSnapshot).toEqual({ value: 82, lastUpdated: 1000 })
  })

  it('DRAG_END (settle to idle) bumps mood by +1', () => {
    const before = makeState({
      visualState: 'dragging',
      moodSnapshot: { value: 80, lastUpdated: 1000 },
    })
    const after = petReducer(before, {
      type: 'DRAG_END',
      position: { x: 100, y: 100 },
      velocity: { vx: 0, vy: 0 },
    })
    expect(after.visualState).toBe('idle')
    expect(after.moodSnapshot).toEqual({ value: 81, lastUpdated: 1000 })
  })

  it('DRAG_END (transition to falling) also bumps mood by +1', () => {
    const before = makeState({
      visualState: 'dragging',
      moodSnapshot: { value: 80, lastUpdated: 1000 },
    })
    const after = petReducer(before, {
      type: 'DRAG_END',
      position: { x: 100, y: 100 },
      velocity: { vx: 100, vy: -50 },
    })
    expect(after.visualState).toBe('falling')
    expect(after.moodSnapshot).toEqual({ value: 81, lastUpdated: 1000 })
  })

  it('repeated INTERACTION clamps mood to MOOD_MAX (100), not 101+', () => {
    const before = makeState({
      visualState: 'idle',
      moodSnapshot: { value: 99, lastUpdated: 1000 },
    })
    const after1 = petReducer(before, { type: 'INTERACTION' }) // 99+2=101 → clamp 100
    expect(after1.moodSnapshot.value).toBe(100)
    // 再次 INTERACTION：当前 mood=100，+2=102 → clamp 100
    const after2 = petReducer(after1, { type: 'INTERACTION' })
    expect(after2.moodSnapshot.value).toBe(100)
  })

  it('INTERACTION when mood has decayed to 0 starts from current mood (0+2=2), not snapshot.value', () => {
    // 快照 value=100，但 10 小时已过：computeMood = max(0, 100 - 10*10) = 0
    const tenHoursMs = 10 * 3600 * 1000
    vi.setSystemTime(new Date(1000 + tenHoursMs))
    const before = makeState({
      visualState: 'idle',
      moodSnapshot: { value: 100, lastUpdated: 1000 },
    })
    const after = petReducer(before, { type: 'INTERACTION' })
    // 0 + 2 = 2（不是 100+2 后 clamp，也不是 102）
    expect(after.moodSnapshot.value).toBe(2)
    expect(after.moodSnapshot.lastUpdated).toBe(1000 + tenHoursMs)
  })
})
