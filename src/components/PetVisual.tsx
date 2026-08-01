/**
 * src/components/PetVisual.tsx — 纯视觉
 *
 * 不持有任何业务状态；只根据 props 切 className（CSS 动画驱动）。
 * 外层用 <button> 元素承载点击，阶段 5 在此加 onPointerDown 拖拽。
 */
import type { PetPosition, VisualState } from '@shared/types'
import { PET_SIZE } from '@shared/constants'

export type MoodLevel = 'low' | 'mid' | 'high'

export interface PetVisualProps {
  visualState: VisualState
  moodLevel: MoodLevel
  position: PetPosition
  onClick?: () => void
}

export function PetVisual({ visualState, moodLevel, position, onClick }: PetVisualProps) {
  const className = `pet pet-${visualState} mood-${moodLevel}`
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      aria-label="pet"
      style={{
        transform: `translate(${position.x}px, ${position.y}px)`,
        width: PET_SIZE,
        height: PET_SIZE,
      }}
    >
      <span className="pet-emoji" aria-hidden="true">🐱</span>
    </button>
  )
}
