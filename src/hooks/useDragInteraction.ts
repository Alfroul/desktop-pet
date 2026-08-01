/**
 * src/hooks/useDragInteraction.ts — 拖拽交互 hook
 *
 * 职责：
 *   - pointerDown：setPointerCapture 锁定指针（移出视口仍能收 move）+ dispatch DRAG_START
 *   - pointerMove：节流 16ms（60fps）dispatch DRAG_MOVE；累计位置样本到 positionHistoryRef
 *   - pointerUp/cancel：sampleDragVelocity 算释放速度 → 决定 dispatch DRAG_END 还是 INTERACTION
 *
 * 单击 vs 拖拽：
 *   - 累计移动距离 < CLICK_THRESHOLD_PX：判定为单击 → dispatch INTERACTION（visualState → petted）
 *   - 累计移动距离 ≥ CLICK_THRESHOLD_PX：判定为拖拽 → dispatch DRAG_END（reducer 内依据 velocity 决定 idle/falling）
 *
 * 位置计算：pointer event 给的 clientX/Y 是指针位置，桌宠左上角 = clientX/Y - PET_SIZE/2（让指针居中在桌宠上）。
 * 调用方在 reducer 内不必 clamp；本 hook 在 dispatch 前已 clamp 到 viewport。
 */
import { useCallback, useRef } from 'react'
import { PET_SIZE } from '@shared/constants'
import { sampleDragVelocity } from '@shared/physics'
import { getPhysicsBounds } from '../lib/viewport'
import type { PetAction } from './usePetReducer'
import type { PetPosition } from '@shared/types'

const MOVE_THROTTLE_MS = 16 // ~60fps
const CLICK_THRESHOLD_PX = 5 // 累计位移 < 5px 视为单击

interface PositionSample {
  x: number
  y: number
  t: number
}

export interface DragInteractionHandlers {
  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void
  onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => void
  onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => void
  onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => void
}

function clampToViewport(x: number, y: number): PetPosition {
  const { w, h, size } = getPhysicsBounds()
  return {
    x: Math.min(Math.max(x, 0), w - size),
    y: Math.min(Math.max(y, 0), h - size),
  }
}

export function useDragInteraction(
  dispatch: React.Dispatch<PetAction>,
): DragInteractionHandlers {
  const draggingRef = useRef(false)
  const didMoveRef = useRef(false)
  const startPosRef = useRef<PetPosition | null>(null)
  const positionsRef = useRef<PositionSample[]>([])
  const lastDispatchRef = useRef(0)

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      draggingRef.current = true
      didMoveRef.current = false
      const x = e.clientX - PET_SIZE / 2
      const y = e.clientY - PET_SIZE / 2
      const now = Date.now()
      startPosRef.current = { x, y }
      positionsRef.current = [{ x, y, t: now }]
      lastDispatchRef.current = now
      dispatch({ type: 'DRAG_START', position: clampToViewport(x, y) })
    },
    [dispatch],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!draggingRef.current) return
      const now = Date.now()
      const x = e.clientX - PET_SIZE / 2
      const y = e.clientY - PET_SIZE / 2
      positionsRef.current.push({ x, y, t: now })
      // 修剪 100ms 之前的样本（sampleDragVelocity 也会过滤，这里防止数组无限增长）
      const cutoff = now - 100
      while (positionsRef.current.length > 2 && positionsRef.current[1]!.t < cutoff) {
        positionsRef.current.shift()
      }
      if (
        !didMoveRef.current &&
        startPosRef.current &&
        (Math.abs(x - startPosRef.current.x) > CLICK_THRESHOLD_PX ||
          Math.abs(y - startPosRef.current.y) > CLICK_THRESHOLD_PX)
      ) {
        didMoveRef.current = true
      }
      if (now - lastDispatchRef.current >= MOVE_THROTTLE_MS) {
        lastDispatchRef.current = now
        dispatch({ type: 'DRAG_MOVE', position: clampToViewport(x, y), timestamp: now })
      }
    },
    [dispatch],
  )

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!draggingRef.current) return
      draggingRef.current = false
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // pointerId 已不在 capture 中（理论上不该发生），忽略
      }
      const x = e.clientX - PET_SIZE / 2
      const y = e.clientY - PET_SIZE / 2
      const now = Date.now()
      const startPos = startPosRef.current
      startPosRef.current = null

      if (!didMoveRef.current) {
        // 单击：直接 INTERACTION（reducer 会把 visualState 从 dragging 改为 petted）
        positionsRef.current = []
        dispatch({ type: 'INTERACTION' })
        return
      }

      positionsRef.current.push({ x, y, t: now })
      const velocity = sampleDragVelocity(positionsRef.current, now)
      positionsRef.current = []
      dispatch({ type: 'DRAG_END', position: clampToViewport(x, y), velocity })
    },
    [dispatch],
  )

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => finishDrag(e),
    [finishDrag],
  )

  const onPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      // 取消视为零速度释放，避免卡在 dragging 状态
      if (!draggingRef.current) return
      didMoveRef.current = true // 强制走 DRAG_END 分支，velocity≈0 → idle
      finishDrag(e)
    },
    [finishDrag],
  )

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel }
}
