/**
 * shared/physics.ts — 物理积分纯函数
 *
 * Spike 阶段：仅签名占位，业务逻辑留给阶段 2。
 */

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
  throw new Error('Not implemented — 阶段 2 实现')
}

export function clampPosition(
  pos: { x: number; y: number },
  bounds: PhysicsBounds,
): { x: number; y: number } {
  throw new Error('Not implemented — 阶段 2 实现')
}
