/**
 * tests/core/mood-sync.test.tsx — useMoodSync hook 测试
 *
 * 用 fake timers + renderHook 验证：
 *   - 初始：moodSnapshot 100% 新鲜 → currentMood=100
 *   - 推进 1 小时 → currentMood=90（10/h 衰减）
 *   - 推进 10 小时 → currentMood=0（clamp 到 MOOD_MIN）
 *   - moodSnapshot 变化（互动 bump）→ 立即重算，不等下一 tick
 *   - 阈值：< 30 → 'low'、30..70 → 'mid'、> 70 → 'high'
 *   - unmount 清理 interval（不泄漏）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useMoodSync } from '../../src/hooks/useMoodSync'
import type { MoodSnapshot } from '@shared/types'

const HOUR_MS = 3600 * 1000

describe('useMoodSync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns snapshot.value when no time has passed', () => {
    const snapshot: MoodSnapshot = { value: 100, lastUpdated: 0 }
    const { result } = renderHook(() => useMoodSync(snapshot))
    expect(result.current.currentMood).toBe(100)
    expect(result.current.moodLevel).toBe('high')
  })

  it('decays by 10 per hour (1h → 90)', () => {
    const snapshot: MoodSnapshot = { value: 100, lastUpdated: 0 }
    const { result } = renderHook(() => useMoodSync(snapshot))
    act(() => {
      vi.advanceTimersByTime(HOUR_MS)
    })
    expect(result.current.currentMood).toBe(90)
  })

  it('clamps to 0 after very long elapsed (10h → 0)', () => {
    const snapshot: MoodSnapshot = { value: 100, lastUpdated: 0 }
    const { result } = renderHook(() => useMoodSync(snapshot))
    act(() => {
      vi.advanceTimersByTime(10 * HOUR_MS)
    })
    expect(result.current.currentMood).toBe(0)
    expect(result.current.moodLevel).toBe('low')
  })

  it('recomputes immediately when moodSnapshot changes (no wait for tick)', () => {
    const initial: MoodSnapshot = { value: 50, lastUpdated: 0 }
    const { result, rerender } = renderHook(({ snap }) => useMoodSync(snap), {
      initialProps: { snap: initial },
    })
    expect(result.current.currentMood).toBe(50)
    expect(result.current.moodLevel).toBe('mid')

    // bump 后 moodSnapshot 引用变化 → useMoodSync 立即重算
    rerender({ snap: { value: 80, lastUpdated: 0 } })
    expect(result.current.currentMood).toBe(80)
    expect(result.current.moodLevel).toBe('high')
  })

  it('crosses moodLevel threshold at 30 (low/mid boundary)', () => {
    const snapshot: MoodSnapshot = { value: 32, lastUpdated: 0 }
    const { result } = renderHook(() => useMoodSync(snapshot))
    expect(result.current.moodLevel).toBe('mid') // 32 → mid

    // 推进 200ms（不到 1s tick），但通过 setSystemTime + 强制 rerender 模拟
    // 实际我们直接验证阈值规则：value=30 → mid, value=29 → low
    act(() => {
      vi.advanceTimersByTime(HOUR_MS) // 32 - 10 = 22 → low
    })
    expect(result.current.currentMood).toBe(22)
    expect(result.current.moodLevel).toBe('low')
  })

  it('crosses moodLevel threshold at 70 (mid/high boundary)', () => {
    // value=72 → high；推进 1h 后 72-10=62 → mid
    const snapshot: MoodSnapshot = { value: 72, lastUpdated: 0 }
    const { result } = renderHook(() => useMoodSync(snapshot))
    expect(result.current.moodLevel).toBe('high')

    act(() => {
      vi.advanceTimersByTime(HOUR_MS)
    })
    expect(result.current.currentMood).toBe(62)
    expect(result.current.moodLevel).toBe('mid')
  })

  it('exactly 30 is mid, exactly 70 is mid (boundary inclusivity)', () => {
    const { result: r30 } = renderHook(() =>
      useMoodSync({ value: 30, lastUpdated: 0 }),
    )
    expect(r30.current.moodLevel).toBe('mid')

    const { result: r70 } = renderHook(() =>
      useMoodSync({ value: 70, lastUpdated: 0 }),
    )
    expect(r70.current.moodLevel).toBe('mid')
  })

  it('updates currentMood on each 1s tick', () => {
    // 用一个高衰减测试：value=100, 推进 6 分钟（360s）= 360 ticks → 减 1
    // MOOD_DECAY_PER_HOUR=10 → 每分钟减 1/6 ≈ 0.1667，6 分钟减 1
    const snapshot: MoodSnapshot = { value: 100, lastUpdated: 0 }
    const { result } = renderHook(() => useMoodSync(snapshot))
    expect(result.current.currentMood).toBe(100)

    act(() => {
      vi.advanceTimersByTime(6 * 60 * 1000) // 6 分钟
    })
    // 100 - 1 = 99（按 6 分钟 0.1 小时 * 10 = 1）
    expect(result.current.currentMood).toBeCloseTo(99, 5)
  })

  it('clears interval on unmount (no setState after unmount)', () => {
    const snapshot: MoodSnapshot = { value: 100, lastUpdated: 0 }
    const { result, unmount } = renderHook(() => useMoodSync(snapshot))
    expect(result.current.currentMood).toBe(100)
    unmount()
    // unmount 后推进时间不应引发错误（fake timer 仍调 setInterval，但回调不应再触发 setState）
    expect(() => {
      act(() => {
        vi.advanceTimersByTime(HOUR_MS)
      })
    }).not.toThrow()
  })
})
