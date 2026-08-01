/**
 * src/components/MoodBar.tsx — 心情值条
 *
 * props.value 0-100，宽度按百分比。
 */
interface MoodBarProps {
  value: number
}

export function MoodBar({ value }: MoodBarProps) {
  const clamped = Math.max(0, Math.min(100, value))
  return (
    <div className="mood-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}>
      <div className="mood-bar-fill" style={{ width: `${clamped}%` }} />
      <span className="mood-bar-label">{Math.round(clamped)}</span>
    </div>
  )
}
