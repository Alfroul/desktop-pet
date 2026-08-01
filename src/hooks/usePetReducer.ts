/**
 * src/hooks/usePetReducer.ts — 桌宠状态机
 *
 * 完整 PetAction 实现：
 *   - DRAG_START / DRAG_MOVE / DRAG_END / PHYSICS_TICK（阶段 5）
 *   - INTERACTION / GO_SLEEP / WAKE_UP / BACK_TO_IDLE / PERSISTED_STATE_LOADED / TAB_UPDATE（阶段 4）
 *
 * 副作用：sleeping 检测、petted→idle 计时（在 usePetReducer 中以 useEffect 驱动）。
 * petReducer 自身是纯函数，可独立单测。
 *
 * 阶段 5 设计：
 *   - DRAG_START 视为互动（更新 lastInteractionAt），停止物理运动
 *   - DRAG_MOVE 不在 reducer 内 clamp（useDragInteraction 已 clamp，reducer 信任入参）
 *   - DRAG_END 用 SETTLE_THRESHOLD 判定释放速度是否接近 0
 *   - PHYSICS_TICK 调 stepPhysics 后再 clampPosition 防御 resize 时越界
 *   - sleeping timer 仅在 idle 时启用（避免 dragging/falling 中被误触发）
 *
 * 阶段 6 设计：
 *   - INTERACTION / DRAG_END 调 applyMoodDelta 写新快照（互动恢复心情，约束 2）
 *   - 心情永不在 reducer 中自动衰减（衰减由 useMoodSync 用 computeMood 读取时算）
 *   - bump 量：INTERACTION +2（点击/抚摸）、DRAG_END +1（拖拽小幅恢复）
 *   - applyMoodDelta 内部基于 computeMood 后的当前值加 delta，避免「老快照 + delta」错误
 */
import { useEffect, useReducer } from 'react'
import { SETTLE_THRESHOLD, SLEEP_TIMEOUT_MS } from '@shared/constants'
import { applyMoodDelta } from '@shared/mood'
import { clampPosition, stepPhysics, type PhysicsBounds } from '@shared/physics'
import type { PetPosition, PetState, PetVelocity, VisualState } from '@shared/types'

export type PetAction =
  | { type: 'DRAG_START'; position: PetPosition }
  | { type: 'DRAG_MOVE'; position: PetPosition; timestamp: number }
  | { type: 'DRAG_END'; position: PetPosition; velocity: PetVelocity }
  | { type: 'PHYSICS_TICK'; dt: number; bounds: PhysicsBounds }
  | { type: 'INTERACTION' }
  | { type: 'GO_SLEEP' }
  | { type: 'WAKE_UP' }
  | { type: 'BACK_TO_IDLE' }
  | { type: 'PERSISTED_STATE_LOADED'; state: Partial<PetState> }
  | { type: 'TAB_UPDATE'; state: Partial<PetState> }

const PETTED_DURATION_MS = 1000

function isVelocityNearZero(v: PetVelocity): boolean {
  return Math.abs(v.vx) < SETTLE_THRESHOLD && Math.abs(v.vy) < SETTLE_THRESHOLD
}

export function petReducer(state: PetState, action: PetAction): PetState {
  switch (action.type) {
    case 'DRAG_START': {
      return {
        ...state,
        visualState: 'dragging',
        position: action.position,
        velocity: { vx: 0, vy: 0 },
        lastInteractionAt: Date.now(),
      }
    }

    case 'DRAG_MOVE': {
      if (state.visualState !== 'dragging') return state
      return {
        ...state,
        position: action.position,
        lastInteractionAt: action.timestamp,
      }
    }

    case 'DRAG_END': {
      // 即使不在 dragging（理论上不该发生），也按 release 处理：依据 velocity 决定 idle / falling
      const dragEndNow = Date.now()
      const moodAfterDrag = applyMoodDelta(state.moodSnapshot, 1, dragEndNow)
      if (isVelocityNearZero(action.velocity)) {
        return {
          ...state,
          visualState: 'idle',
          position: action.position,
          velocity: { vx: 0, vy: 0 },
          lastInteractionAt: dragEndNow,
          moodSnapshot: moodAfterDrag,
        }
      }
      return {
        ...state,
        visualState: 'falling',
        position: action.position,
        velocity: action.velocity,
        lastInteractionAt: dragEndNow,
        moodSnapshot: moodAfterDrag,
      }
    }

    case 'PHYSICS_TICK': {
      if (state.visualState !== 'falling') return state
      const stepped = stepPhysics(
        {
          x: state.position.x,
          y: state.position.y,
          vx: state.velocity.vx,
          vy: state.velocity.vy,
        },
        action.dt,
        action.bounds,
      )
      const clamped = clampPosition({ x: stepped.x, y: stepped.y }, action.bounds)
      if (stepped.settled) {
        return {
          ...state,
          visualState: 'idle',
          position: clamped,
          velocity: { vx: 0, vy: 0 },
        }
      }
      return {
        ...state,
        position: clamped,
        velocity: { vx: stepped.vx, vy: stepped.vy },
      }
    }

    case 'INTERACTION': {
      const now = Date.now()
      const moodSnapshot = applyMoodDelta(state.moodSnapshot, 2, now)
      if (state.visualState === 'sleeping') {
        return { ...state, visualState: 'idle', lastInteractionAt: now, moodSnapshot }
      }
      return { ...state, visualState: 'petted', lastInteractionAt: now, moodSnapshot }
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

  // 仅 idle 时设 sleeping timer：dragging/falling/petted 不应被 sleeping 中断。
  // 任意 INTERACTION / DRAG_* 都更新 lastInteractionAt，确保 idle 重入时 timer 从新时间起算。
  useEffect(() => {
    if (state.visualState !== 'idle') return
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
