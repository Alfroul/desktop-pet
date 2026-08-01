/**
 * src/components/MoodBar.tsx — 心情值条
 *
 * 显示当前心情值（0-100）：宽度按百分比、颜色按 moodLevel、心跳动画给「活着」的呼吸感。
 * 由 useMoodSync 每秒推一次新值；moodLevel 切换会改 fill 渐变方向。
 */
import type { MoodLevel } from './PetVisual'

interface MoodBarProps {
  value: number
  moodLevel: MoodLevel
}

export function MoodBar({ value, moodLevel }: MoodBarProps) {
  const clamped = Math.max(0, Math.min(100, value))
  return (
    <div
      className={`mood-bar mood-bar-${moodLevel}`}
      role="meter"
      aria-label="心情值"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    >
      <div className="mood-bar-fill" style={{ width: `${clamped}%` }} />
      <span className="mood-bar-label">心情：{Math.round(clamped)}/100</span>
    </div>
  )
}
