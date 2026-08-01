/**
 * src/hooks/useMoodSync.ts — 心情显示与互动恢复
 *
 * 职责（约束 2 — 心情衰减用纯函数快照而非后台 Job）：
 *   - 每秒 tick 调 computeMood(snapshot, now)，重算当前心情值
 *   - moodSnapshot 变化时（互动 bump / 跨标签更新 / 后端拉取）立即重算，不等下一 tick
 *   - 不写后端（useBackendSync 负责）、不写 BroadcastChannel（useTabSync 负责）
 *
 * 与 reducer 的边界：bump mood 是 reducer 的职责（INTERACTION / DRAG_END）；
 * 这里只读不算。衰减从未发生写入，computeMood 在调用时算出当前值。
 *
 * 阶段 8：可选 getNow() 注入对齐后的服务端时钟，避免客户端时钟漂移污染衰减基准。
 * useBackendSync 在 mount 时拿 GET /api/pet/state 的 serverTime 计算 serverTimeOffset，
 * 然后把 getAlignedNow() 传进来；未注入时退化为 Date.now()（兼容阶段 6 已有的测试）。
 *
 * 阈值：MOOD_LOW_THRESHOLD=30、MOOD_HIGH_THRESHOLD=70（与设计文档 §5 一致）。
 *   - <30 → 'low'（视觉冷色 + 缓慢 bob）
 *   - 30..70 → 'mid'
 *   - >70 → 'high'（视觉暖色 + 轻快 bob）
 */
import { useEffect, useState } from 'react'
import { computeMood } from '@shared/mood'
import type { MoodSnapshot } from '@shared/types'
import type { MoodLevel } from '../components/PetVisual'

const MOOD_LOW_THRESHOLD = 30
const MOOD_HIGH_THRESHOLD = 70

export function moodLevelOf(value: number): MoodLevel {
  if (value < MOOD_LOW_THRESHOLD) return 'low'
  if (value > MOOD_HIGH_THRESHOLD) return 'high'
  return 'mid'
}

export interface MoodSyncResult {
  currentMood: number
  moodLevel: MoodLevel
}

export interface UseMoodSyncOptions {
  /**
   * 自定义"当前时间"函数。阶段 8 起由 useBackendSync 提供 getAlignedNow()，
   * 让衰减基准对齐到服务端时钟。默认 Date.now()（阶段 6 行为，保留兼容旧测试）。
   */
  getNow?: () => number
}

export function useMoodSync(moodSnapshot: MoodSnapshot, options: UseMoodSyncOptions = {}): MoodSyncResult {
  const getNow = options.getNow ?? (() => Date.now())
  const compute = () => computeMood(moodSnapshot, getNow())
  const [currentMood, setCurrentMood] = useState<number>(compute)

  // moodSnapshot 变化时立即重算，让互动 bump 立刻反映到 UI（不等下一秒 tick）。
  useEffect(() => {
    setCurrentMood(compute())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moodSnapshot.value, moodSnapshot.lastUpdated, getNow])

  // 1s tick：衰减极慢（10/小时 = 1/6 分钟），1s 精度足够。
  // 依赖 moodSnapshot 是因为 compute 闭包捕获了它，bump 后必须重订阅才能算新值。
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentMood(compute()), 1000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moodSnapshot.value, moodSnapshot.lastUpdated, getNow])

  return { currentMood, moodLevel: moodLevelOf(currentMood) }
}
