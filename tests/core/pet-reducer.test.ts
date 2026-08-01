/**
 * tests/core/pet-reducer.test.ts — petReducer 纯函数测试
 *
 * 直接调 reducer（不渲染组件）。DRAG_* / PHYSICS_TICK 留给阶段 5。
 */
import { describe, it, expect } from 'vitest'
import { petReducer } from '../../src/hooks/usePetReducer'
import type { PetState } from '@shared/types'

const FIXED_NOW = 5_000

function makeState(overrides: Partial<PetState> = {}): PetState {
  return {
    visualState: 'idle',
    position: { x: 100, y: 100 },
    velocity: { vx: 0, vy: 0 },
    moodSnapshot: { value: 80, lastUpdated: 1000 },
    lastInteractionAt: 1000,
    ...overrides,
  }
}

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
      state: {
        moodSnapshot: { value: 90, lastUpdated: 2000 },
      },
    })
    expect(after.moodSnapshot).toEqual({ value: 90, lastUpdated: 2000 })
  })

  it('keeps current mood snapshot when incoming lastUpdated is older', () => {
    const before = makeState({
      moodSnapshot: { value: 60, lastUpdated: 3000 },
    })
    const after = petReducer(before, {
      type: 'PERSISTED_STATE_LOADED',
      state: {
        moodSnapshot: { value: 90, lastUpdated: 1000 },
      },
    })
    expect(after.moodSnapshot).toEqual({ value: 60, lastUpdated: 3000 })
  })

  it('overrides position and visualState when provided', () => {
    const before = makeState({ position: { x: 0, y: 0 }, visualState: 'idle' })
    const after = petReducer(before, {
      type: 'PERSISTED_STATE_LOADED',
      state: {
        position: { x: 42, y: 7 },
        visualState: 'sleeping',
      },
    })
    expect(after.position).toEqual({ x: 42, y: 7 })
    expect(after.visualState).toBe('sleeping')
  })
})

describe('TAB_UPDATE', () => {
  it('applies newer mood snapshot like PERSISTED_STATE_LOADED', () => {
    const before = makeState({
      moodSnapshot: { value: 50, lastUpdated: 1000 },
    })
    const after = petReducer(before, {
      type: 'TAB_UPDATE',
      state: { moodSnapshot: { value: 75, lastUpdated: 1500 } },
    })
    expect(after.moodSnapshot).toEqual({ value: 75, lastUpdated: 1500 })
  })
})

describe('DRAG_* / PHYSICS_TICK (阶段 5 占位)', () => {
  it('DRAG_START is a no-op in stage 4', () => {
    const before = makeState()
    const after = petReducer(before, { type: 'DRAG_START', position: { x: 1, y: 1 } })
    expect(after).toBe(before)
  })

  it('DRAG_MOVE is a no-op in stage 4', () => {
    const before = makeState()
    const after = petReducer(before, {
      type: 'DRAG_MOVE',
      position: { x: 1, y: 1 },
      timestamp: FIXED_NOW,
    })
    expect(after).toBe(before)
  })

  it('DRAG_END is a no-op in stage 4', () => {
    const before = makeState()
    const after = petReducer(before, {
      type: 'DRAG_END',
      position: { x: 1, y: 1 },
      velocity: { vx: 0, vy: 0 },
    })
    expect(after).toBe(before)
  })

  it('PHYSICS_TICK is a no-op in stage 4', () => {
    const before = makeState()
    const after = petReducer(before, {
      type: 'PHYSICS_TICK',
      dt: 0.016,
      bounds: { w: 1024, h: 768, size: 80 },
    })
    expect(after).toBe(before)
  })
})
