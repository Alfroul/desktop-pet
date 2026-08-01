/**
 * src/hooks/useMoodSync.ts — 心情显示与互动恢复
 *
 * 职责（约束 2 — 心情衰减用纯函数快照而非后台 Job）：
 *   - 每秒 tick 调 computeMood(snapshot, now)，重算当前心情值
 *   - moodSnapshot 变化时（互动 bump / 跨标签更新）立即重算，不等下一 tick
 *   - 不写后端（阶段 8 才接 useBackendSync）、不写 BroadcastChannel（阶段 7 才接 useTabSync）
 *
 * 与 reducer 的边界：bump mood 是 reducer 的职责（INTERACTION / DRAG_END）；
 * 这里只读不算。衰减从未发生写入，computeMood 在调用时算出当前值。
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

export function useMoodSync(moodSnapshot: MoodSnapshot): MoodSyncResult {
  const compute = () => computeMood(moodSnapshot, Date.now())
  const [currentMood, setCurrentMood] = useState<number>(compute)

  // moodSnapshot 变化时立即重算，让互动 bump 立刻反映到 UI（不等下一秒 tick）。
  useEffect(() => {
    setCurrentMood(compute())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moodSnapshot.value, moodSnapshot.lastUpdated])

  // 1s tick：衰减极慢（10/小时 = 1/6 分钟），1s 精度足够。
  // 依赖 moodSnapshot 是因为 compute 闭包捕获了它，bump 后必须重订阅才能算新值。
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentMood(compute()), 1000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moodSnapshot.value, moodSnapshot.lastUpdated])

  return { currentMood, moodLevel: moodLevelOf(currentMood) }
}
