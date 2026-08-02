import { describe, it, expect } from 'vitest'
import { computeMood, makeSnapshot, applyMoodDelta } from '@shared/mood'
import { MOOD_DECAY_PER_HOUR, MOOD_MAX, MOOD_MIN } from '@shared/constants'

describe('computeMood', () => {
  it('decays by MOOD_DECAY_PER_HOUR over one hour', () => {
    const snapshot = { value: 100, lastUpdated: 0 }
    expect(computeMood(snapshot, 3_600_000)).toBeCloseTo(90, 5)
  })

  it('clamps to MOOD_MIN after long elapsed', () => {
    const snapshot = { value: 50, lastUpdated: 0 }
    expect(computeMood(snapshot, 10 * 3_600_000)).toBe(MOOD_MIN)
  })

  it('returns snapshot.value unchanged when elapsed is 0', () => {
    const snapshot = { value: 80, lastUpdated: 1234 }
    expect(computeMood(snapshot, 1234)).toBe(80)
  })

  it('clamps to MOOD_MAX on negative elapsed (clock skew / regression)', () => {
    // 客户端时钟比服务端早（serverTimeOffset 校正前）或时钟回退时，elapsed 为负会让
    // decayed > snapshot.value。这里必须 clamp 到 MOOD_MAX，否则下游 PUT 会被后端 400 拒绝。
    const snapshot = { value: 100, lastUpdated: 3_600_000 }
    expect(computeMood(snapshot, 0)).toBe(MOOD_MAX)
  })

  it('references MOOD_DECAY_PER_HOUR from constants (not hardcoded)', () => {
    expect(MOOD_DECAY_PER_HOUR).toBe(10)
  })
})

describe('makeSnapshot', () => {
  it('clamps above MOOD_MAX', () => {
    expect(makeSnapshot(200, 1000).value).toBe(MOOD_MAX)
  })

  it('clamps below MOOD_MIN', () => {
    expect(makeSnapshot(-50, 1000).value).toBe(MOOD_MIN)
  })

  it('passes through in-range values and stamps lastUpdated', () => {
    const snapshot = makeSnapshot(50, 1234)
    expect(snapshot.value).toBe(50)
    expect(snapshot.lastUpdated).toBe(1234)
  })
})

describe('applyMoodDelta', () => {
  it('adds delta to current mood then clamps', () => {
    const snapshot = { value: 80, lastUpdated: 0 }
    const result = applyMoodDelta(snapshot, 20, 0)
    expect(result.value).toBe(100)
    expect(result.lastUpdated).toBe(0)
  })

  it('clamps to MOOD_MAX for large positive delta', () => {
    const snapshot = { value: 30, lastUpdated: 0 }
    expect(applyMoodDelta(snapshot, 100, 0).value).toBe(MOOD_MAX)
  })

  it('clamps to MOOD_MIN for large negative delta', () => {
    const snapshot = { value: 50, lastUpdated: 0 }
    expect(applyMoodDelta(snapshot, -100, 0).value).toBe(MOOD_MIN)
  })

  it('computes decayed current before applying delta', () => {
    const snapshot = { value: 100, lastUpdated: 0 }
    const oneHourLater = 3_600_000
    const result = applyMoodDelta(snapshot, 5, oneHourLater)
    expect(result.value).toBe(95)
    expect(result.lastUpdated).toBe(oneHourLater)
  })
})
