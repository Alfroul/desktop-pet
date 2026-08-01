/**
 * src/components/DesktopPet.tsx — 主组件
 *
 * 阶段 8：接入 useBackendSync（后端持久化同步）。
 *   - mount 流程：useBackendSync 同步 loadLocalState（避免默认位置闪烁）+ 异步 getPetState
 *   - 显著事件（DRAG_END / INTERACTION）触发 debounced PUT（500ms 合并）
 *   - pagehide / visibilitychange:hidden 触发 keepalive fetch 兜底
 *   - getAlignedNow() 传给 useMoodSync，让衰减基准对齐服务端时钟
 *   - hydrated=false 时显示 spinner，避免默认位置短暂闪烁
 *
 * 阶段 7：useTabSync 监听 state 变化自动广播（visualState/moodSnapshot/lastInteractionAt）；
 *   useDragInteraction 在 DRAG_MOVE 时节流 50ms 调 onBroadcastMove（同步拖拽中位置）。
 *
 * 阶段 6：useMoodSync 每秒重算 + moodSnapshot 变化时立即重算。
 * reducer 在 INTERACTION / DRAG_END 内调 applyMoodDelta 写新快照，组件只读不写。
 */
import { useCallback } from 'react'
import { PetVisual } from './PetVisual'
import { MoodBar } from './MoodBar'
import { usePetReducer } from '../hooks/usePetReducer'
import { useDragInteraction } from '../hooks/useDragInteraction'
import { usePhysicsLoop } from '../hooks/usePhysicsLoop'
import { useMoodSync } from '../hooks/useMoodSync'
import { useTabSync } from '../hooks/useTabSync'
import { useBackendSync } from '../hooks/useBackendSync'

export function DesktopPet() {
  const { state, dispatch } = usePetReducer()
  const { getAlignedNow, hydrated } = useBackendSync({ state, dispatch })
  const { broadcastUpdate } = useTabSync({ state, dispatch })
  const handleBroadcastMove = useCallback(() => {
    broadcastUpdate(state)
  }, [state, broadcastUpdate])
  const dragHandlers = useDragInteraction(dispatch, { onBroadcastMove: handleBroadcastMove })
  usePhysicsLoop(dispatch, state.visualState === 'falling')
  const { currentMood, moodLevel } = useMoodSync(state.moodSnapshot, { getNow: getAlignedNow })

  if (!hydrated) {
    return (
      <div className="app-loading" role="status" aria-live="polite">
        <div className="spinner" aria-hidden="true" />
      </div>
    )
  }

  return (
    <>
      <PetVisual
        visualState={state.visualState}
        moodLevel={moodLevel}
        position={state.position}
        {...dragHandlers}
      />
      <div className="mood-hud">
        <MoodBar value={currentMood} moodLevel={moodLevel} />
      </div>
    </>
  )
}
