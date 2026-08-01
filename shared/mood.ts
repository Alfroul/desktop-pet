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
  return Math.max(MOOD_MIN, decayed)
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
