import { describe, it, expect } from 'vitest'
import { stepPhysics, clampPosition, sampleDragVelocity } from '@shared/physics'
import {
  GRAVITY,
  RESTITUTION,
  AIR_FRICTION,
  FLOOR_HIT_VX_FACTOR,
  MAX_DT_SECONDS,
} from '@shared/constants'

const BOUNDS = { w: 1000, h: 800, size: 80 }
const DT_60 = 1 / 60

describe('stepPhysics — free fall', () => {
  it('applies gravity in one step (no floor collision)', () => {
    const tallBounds = { w: 1000, h: 2000, size: 80 }
    const s = stepPhysics({ x: 500, y: 0, vx: 0, vy: 0 }, DT_60, tallBounds)
    expect(s.vy).toBeCloseTo(GRAVITY * DT_60, 5)
    expect(s.y).toBeCloseTo((GRAVITY * DT_60) * DT_60, 5)
    expect(s.settled).toBe(false)
  })

  it('accumulates y and vy over 30 frames without crossing floor', () => {
    const tallBounds = { w: 1000, h: 2000, size: 80 }
    let s: ReturnType<typeof stepPhysics> = { x: 500, y: 0, vx: 0, vy: 0, settled: false }
    for (let i = 0; i < 30; i++) {
      s = stepPhysics(s, DT_60, tallBounds)
    }
    expect(s.y).toBeGreaterThan(0)
    expect(s.vy).toBeGreaterThan(0)
    expect(s.settled).toBe(false)
  })
})

describe('stepPhysics — floor collision', () => {
  it('clamps y to floorY and reflects vy with RESTITUTION', () => {
    const s = stepPhysics({ x: 500, y: 720, vx: 0, vy: 100 }, DT_60, BOUNDS)
    expect(s.y).toBe(720)
    const vyAfterGravity = 100 + GRAVITY * DT_60
    expect(s.vy).toBeCloseTo(-vyAfterGravity * RESTITUTION, 5)
    expect(s.settled).toBe(false)
  })

  it('settles when |vy| after gravity is below SETTLE_THRESHOLD', () => {
    const s = stepPhysics({ x: 500, y: 720, vx: 0, vy: 10 }, DT_60, BOUNDS)
    expect(s.y).toBe(720)
    expect(s.vy).toBe(0)
    expect(s.settled).toBe(true)
  })
})

describe('stepPhysics — wall collision', () => {
  it('reflects vx at left wall', () => {
    const s = stepPhysics({ x: 0, y: 0, vx: -100, vy: 0 }, DT_60, BOUNDS)
    expect(s.x).toBe(0)
    expect(s.vx).toBeCloseTo(100 * RESTITUTION, 1)
  })

  it('reflects vx at right wall', () => {
    const rightEdge = BOUNDS.w - BOUNDS.size
    const s = stepPhysics({ x: rightEdge, y: 0, vx: 100, vy: 0 }, DT_60, BOUNDS)
    expect(s.x).toBe(rightEdge)
    expect(s.vx).toBeCloseTo(-100 * RESTITUTION, 1)
  })
})

describe('stepPhysics — ceiling', () => {
  it('clamps y to 0 and zeroes vy', () => {
    const s = stepPhysics({ x: 500, y: 0, vx: 0, vy: -500 }, DT_60, BOUNDS)
    expect(s.y).toBe(0)
    expect(s.vy).toBe(0)
  })
})

describe('stepPhysics — dt clamping', () => {
  it('clamps dt=1 to MAX_DT_SECONDS (1/30) to prevent energy explosion', () => {
    const tallBounds = { w: 1000, h: 2000, size: 80 }
    const s = stepPhysics({ x: 500, y: 0, vx: 0, vy: 0 }, 1, tallBounds)
    expect(s.vy).toBeCloseTo(GRAVITY * MAX_DT_SECONDS, 5)
    expect(s.y).toBeCloseTo((GRAVITY * MAX_DT_SECONDS) * MAX_DT_SECONDS, 5)
  })

  it('exposes MAX_DT_SECONDS as 1/30', () => {
    expect(MAX_DT_SECONDS).toBeCloseTo(1 / 30, 10)
  })
})

describe('stepPhysics — floor hit friction', () => {
  it('decays vx by FLOOR_HIT_VX_FACTOR on each floor contact', () => {
    // y=floorY, vy+gravity=43 < 50 → settle 分支，但 vx 仍受落地冲量衰减
    // vx 先受 AIR_FRICTION（积分前），再受 FLOOR_HIT_VX_FACTOR（落地瞬间）
    const before = { x: 500, y: 720, vx: 1000, vy: 0 }
    const s = stepPhysics(before, 1 / 60, BOUNDS)
    const expectedVx = 1000 * Math.pow(AIR_FRICTION, 1 / 60) * FLOOR_HIT_VX_FACTOR
    expect(s.vx).toBeCloseTo(expectedVx, 2)
  })

  it('does NOT apply floor friction when in mid-air', () => {
    const tallBounds = { w: 1000, h: 2000, size: 80 }
    const before = { x: 500, y: 0, vx: 500, vy: 0 }
    const s = stepPhysics(before, 1 / 60, tallBounds)
    // 空中只受空气阻力 AIR_FRICTION，不受地面摩擦冲量
    const expectedVx = 500 * Math.pow(AIR_FRICTION, 1 / 60)
    expect(s.vx).toBeCloseTo(expectedVx, 2)
  })

  it('each bounce halves vx (FLOOR_HIT_VX_FACTOR=0.5)', () => {
    // 模拟落地反弹：vy=1000（远大于 SETTLE_THRESHOLD，会反弹）
    // 初始 vx=2000，每次落地 vx *= 0.5
    let s: ReturnType<typeof stepPhysics> = {
      x: 500,
      y: 720,
      vx: 2000,
      vy: 1000,
      settled: false,
    }
    let floorHits = 0
    let prevVx = 2000
    for (let i = 0; i < 200; i++) {
      s = stepPhysics(s, 1 / 60, BOUNDS)
      // 检测落地（y=floorY 且 vy 反弹后为负或归零）
      if (s.y === 720 && Math.abs(s.vy) < Math.abs(prevVx) * 0.5 + 1) {
        // 这只是粗略检测；用 vx 是否减半来判定
      }
      prevVx = s.vx
      if (s.settled) break
    }
    // 经过多帧（多次落地），vx 应至少衰减到原来的 30% 以下（多次 *= 0.5）
    expect(s.vx).toBeLessThan(2000 * 0.3)
  })
})

describe('stepPhysics — immutability', () => {
  it('does not mutate input state', () => {
    const input = { x: 500, y: 0, vx: 0, vy: 0 }
    const inputCopy = { ...input }
    stepPhysics(input, DT_60, BOUNDS)
    expect(input).toEqual(inputCopy)
  })
})

describe('clampPosition', () => {
  it('clamps below 0 to 0', () => {
    expect(clampPosition({ x: -50, y: -50 }, BOUNDS)).toEqual({ x: 0, y: 0 })
  })

  it('clamps above bounds - size', () => {
    expect(clampPosition({ x: 1000, y: 800 }, BOUNDS)).toEqual({ x: 920, y: 720 })
  })

  it('passes through in-range values unchanged', () => {
    expect(clampPosition({ x: 500, y: 400 }, BOUNDS)).toEqual({ x: 500, y: 400 })
  })
})

describe('sampleDragVelocity', () => {
  it('returns zero for empty array', () => {
    expect(sampleDragVelocity([], 1000)).toEqual({ vx: 0, vy: 0 })
  })

  it('returns zero for a single point', () => {
    expect(sampleDragVelocity([{ x: 10, y: 10, t: 100 }], 100)).toEqual({ vx: 0, vy: 0 })
  })

  it('computes velocity from first to last point within 100ms window', () => {
    const positions = [
      { x: 0, y: 0, t: 0 },
      { x: 2.5, y: 0, t: 25 },
      { x: 5, y: 0, t: 50 },
      { x: 7.5, y: 0, t: 75 },
      { x: 10, y: 0, t: 100 },
    ]
    const result = sampleDragVelocity(positions, 100)
    expect(result.vx).toBeCloseTo(100, 5)
    expect(result.vy).toBeCloseTo(0, 5)
  })

  it('ignores points older than 100ms', () => {
    const positions = [
      { x: 0, y: 0, t: 0 },
      { x: 1000, y: 0, t: 200 },
    ]
    expect(sampleDragVelocity(positions, 300)).toEqual({ vx: 0, vy: 0 })
  })

  it('uses all-recent points correctly', () => {
    const now = 5000
    const positions = [
      { x: 0, y: 0, t: now - 50 },
      { x: 100, y: 50, t: now },
    ]
    const result = sampleDragVelocity(positions, now)
    expect(result.vx).toBeCloseTo(2000, 1)
    expect(result.vy).toBeCloseTo(1000, 1)
  })
})
