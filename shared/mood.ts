/**
 * shared/mood.ts — 心情衰减纯函数
 *
 * Spike 阶段：仅签名占位，业务逻辑留给阶段 2。
 */
import type { MoodSnapshot } from './types'

export function computeMood(snapshot: MoodSnapshot, now: number): number {
  throw new Error('Not implemented — 阶段 2 实现')
}

export function makeSnapshot(currentValue: number, now: number): MoodSnapshot {
  throw new Error('Not implemented — 阶段 2 实现')
}
