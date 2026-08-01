/**
 * shared/physics.ts — 物理积分纯函数
 *
 * 手写欧拉积分 + 弹性碰撞，禁止第三方物理引擎（详见 ADR-0005）。
 * dt 上限钳制为 MAX_DT_SECONDS（1/30s），防止卡顿后能量爆炸。
 */
import {
  GRAVITY,
  RESTITUTION,
  AIR_FRICTION,
  FLOOR_HIT_VX_FACTOR,
  SETTLE_THRESHOLD,
  MAX_DT_SECONDS,
} from './constants'

export interface PhysicsState {
  x: number
  y: number
  vx: number
  vy: number
}

export interface PhysicsBounds {
  w: number
  h: number
  size: number
}

export interface SteppedPhysics extends PhysicsState {
  settled: boolean
}

export function stepPhysics(s: PhysicsState, dt: number, bounds: PhysicsBounds): SteppedPhysics {
  const steppedDt = Math.min(dt, MAX_DT_SECONDS)

  let { x, y, vx, vy } = s
  let settled = false

  vy += GRAVITY * steppedDt
  vx *= Math.pow(AIR_FRICTION, steppedDt)

  x += vx * steppedDt
  y += vy * steppedDt

  const floorY = bounds.h - bounds.size
  if (y >= floorY) {
    y = floorY
    // 落地瞬间水平方向受地面摩擦冲量（每次撞地 vx *= FLOOR_HIT_VX_FACTOR）
    vx *= FLOOR_HIT_VX_FACTOR
    if (Math.abs(vy) < SETTLE_THRESHOLD) {
      vy = 0
      settled = Math.abs(vx) < SETTLE_THRESHOLD
    } else {
      vy = -vy * RESTITUTION
    }
  }
  if (x <= 0) {
    x = 0
    vx = -vx * RESTITUTION
  }
  if (x >= bounds.w - bounds.size) {
    x = bounds.w - bounds.size
    vx = -vx * RESTITUTION
  }
  if (y < 0) {
    y = 0
    vy = 0
  }

  return { x, y, vx, vy, settled }
}

export function clampPosition(
  pos: { x: number; y: number },
  bounds: PhysicsBounds,
): { x: number; y: number } {
  return {
    x: Math.min(Math.max(pos.x, 0), bounds.w - bounds.size),
    y: Math.min(Math.max(pos.y, 0), bounds.h - bounds.size),
  }
}

export function sampleDragVelocity(
  positions: { x: number; y: number; t: number }[],
  now: number,
): { vx: number; vy: number } {
  if (positions.length < 2) return { vx: 0, vy: 0 }

  const cutoff = now - 100
  const recent = positions.filter((p) => p.t >= cutoff)
  if (recent.length < 2) return { vx: 0, vy: 0 }

  const first = recent[0]!
  const last = recent[recent.length - 1]!
  const dtSeconds = (last.t - first.t) / 1000
  if (dtSeconds <= 0) return { vx: 0, vy: 0 }

  return {
    vx: (last.x - first.x) / dtSeconds,
    vy: (last.y - first.y) / dtSeconds,
  }
}
