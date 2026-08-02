/**
 * shared/mood.ts — 心情衰减纯函数
 *
 * 后端只存 MoodSnapshot（{ value, lastUpdated }），衰减由 computeMood 在读取时算。
 * 详见 docs/adr/0004-心情衰减用纯函数快照而非后台-Job.md。
 */
import type { MoodSnapshot } from './types'
import { MOOD_DECAY_PER_HOUR, MOOD_MIN, MOOD_MAX } from './constants'

export function computeMood(snapshot: MoodSnapshot, now: number): number {
  const elapsedHours = (now - snapshot.lastUpdated) / 3_600_000
  const decayed = snapshot.value - elapsedHours * MOOD_DECAY_PER_HOUR
  // 上界 clamp：客户端时钟比服务端早（serverTimeOffset 校正前）或时钟回退时，
  // elapsed 为负会让 decayed > snapshot.value，可能超过 MOOD_MAX。下游 useBackendSync
  // 会用这个值 PUT 后端，后端因 moodValue > MOOD_MAX 直接返回 400——钳掉这条路径。
  return Math.min(MOOD_MAX, Math.max(MOOD_MIN, decayed))
}

export function makeSnapshot(currentValue: number, now: number): MoodSnapshot {
  const clamped = Math.min(MOOD_MAX, Math.max(MOOD_MIN, currentValue))
  return { value: clamped, lastUpdated: now }
}

export function applyMoodDelta(
  snapshot: MoodSnapshot,
  delta: number,
  now: number,
): MoodSnapshot {
  const current = computeMood(snapshot, now)
  return makeSnapshot(current + delta, now)
}
