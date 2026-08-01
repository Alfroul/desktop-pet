/**
 * src/components/PetVisual.tsx — 纯视觉
 *
 * 不持有任何业务状态；只根据 props 切 className（CSS 动画驱动）。
 * 外层 <button> 承载点击与拖拽（pointer events 由 useDragInteraction 注入）。
 */
import type { PetPosition, VisualState } from '@shared/types'
import { PET_SIZE } from '@shared/constants'

export type MoodLevel = 'low' | 'mid' | 'high'

type PointerHandler = (e: React.PointerEvent<HTMLButtonElement>) => void

export interface PetVisualProps {
  visualState: VisualState
  moodLevel: MoodLevel
  position: PetPosition
  onClick?: () => void
  onPointerDown?: PointerHandler
  onPointerMove?: PointerHandler
  onPointerUp?: PointerHandler
  onPointerCancel?: PointerHandler
}

export function PetVisual({
  visualState,
  moodLevel,
  position,
  onClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: PetVisualProps) {
  const className = `pet pet-${visualState} mood-${moodLevel}`
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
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
