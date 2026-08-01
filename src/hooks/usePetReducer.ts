/**
 * src/hooks/usePetReducer.ts — 桌宠状态机
 *
 * 本阶段（4）实现：INTERACTION / GO_SLEEP / WAKE_UP / BACK_TO_IDLE
 *                 / PERSISTED_STATE_LOADED / TAB_UPDATE
 * 阶段 5 实现：DRAG_START / DRAG_MOVE / DRAG_END / PHYSICS_TICK（暂 no-op）
 *
 * 副作用：sleeping 检测、petted→idle 计时（在 usePetReducer 中以 useEffect 驱动）。
 * petReducer 自身是纯函数，可独立单测。
 */
import { useEffect, useReducer } from 'react'
import { SLEEP_TIMEOUT_MS } from '@shared/constants'
import type { PetPosition, PetState, PetVelocity, VisualState } from '@shared/types'

export type PetAction =
  | { type: 'DRAG_START'; position: PetPosition }
  | { type: 'DRAG_MOVE'; position: PetPosition; timestamp: number }
  | { type: 'DRAG_END'; position: PetPosition; velocity: PetVelocity }
  | { type: 'PHYSICS_TICK'; dt: number; bounds: { w: number; h: number; size: number } }
  | { type: 'INTERACTION' }
  | { type: 'GO_SLEEP' }
  | { type: 'WAKE_UP' }
  | { type: 'BACK_TO_IDLE' }
  | { type: 'PERSISTED_STATE_LOADED'; state: Partial<PetState> }
  | { type: 'TAB_UPDATE'; state: Partial<PetState> }

const PETTED_DURATION_MS = 1000

export function petReducer(state: PetState, action: PetAction): PetState {
  switch (action.type) {
    case 'DRAG_START':
    case 'DRAG_MOVE':
    case 'DRAG_END':
    case 'PHYSICS_TICK':
      // 阶段 5 实现
      return state

    case 'INTERACTION': {
      const now = Date.now()
      if (state.visualState === 'sleeping') {
        return { ...state, visualState: 'idle', lastInteractionAt: now }
      }
      return { ...state, visualState: 'petted', lastInteractionAt: now }
    }

    case 'GO_SLEEP':
      if (state.visualState === 'sleeping') return state
      return { ...state, visualState: 'sleeping' }

    case 'WAKE_UP':
      return {
        ...state,
        visualState: 'idle',
        lastInteractionAt: Date.now(),
      }

    case 'BACK_TO_IDLE':
      return { ...state, visualState: 'idle' }

    case 'PERSISTED_STATE_LOADED':
    case 'TAB_UPDATE':
      return mergeState(state, action.state)

    default: {
      const _exhaustive: never = action
      return _exhaustive
    }
  }
}

function mergeState(current: PetState, partial: Partial<PetState>): PetState {
  const next: PetState = { ...current }
  if (partial.visualState) next.visualState = partial.visualState
  if (partial.position) next.position = partial.position
  if (partial.velocity) next.velocity = partial.velocity
  if (partial.lastInteractionAt !== undefined) {
    next.lastInteractionAt = partial.lastInteractionAt
  }
  if (partial.moodSnapshot) {
    const incomingTs = partial.moodSnapshot.lastUpdated
    if (incomingTs >= current.moodSnapshot.lastUpdated) {
      next.moodSnapshot = partial.moodSnapshot
    }
  }
  return next
}

function createInitialState(): PetState {
  const margin = 120
  return {
    visualState: 'idle',
    position: { x: window.innerWidth - margin, y: window.innerHeight - margin },
    velocity: { vx: 0, vy: 0 },
    moodSnapshot: { value: 100, lastUpdated: Date.now() },
    lastInteractionAt: Date.now(),
  }
}

export function usePetReducer(): { state: PetState; dispatch: React.Dispatch<PetAction> } {
  const [state, dispatch] = useReducer(petReducer, undefined, createInitialState)

  // 30s 无互动 → 睡觉。任何 INTERACTION 都会更新 lastInteractionAt，自动 reset。
  useEffect(() => {
    if (state.visualState === 'sleeping') return
    const timer = window.setTimeout(() => dispatch({ type: 'GO_SLEEP' }), SLEEP_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [state.visualState, state.lastInteractionAt])

  // petted 1s 后回 idle（持续互动会刷新 lastInteractionAt，进而延长 petted）。
  useEffect(() => {
    if (state.visualState !== 'petted') return
    const timer = window.setTimeout(
      () => dispatch({ type: 'BACK_TO_IDLE' }),
      PETTED_DURATION_MS,
    )
    return () => window.clearTimeout(timer)
  }, [state.visualState, state.lastInteractionAt])

  return { state, dispatch }
}

export type { PetState, VisualState }
