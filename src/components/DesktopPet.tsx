/**
 * src/components/DesktopPet.tsx — 主组件
 *
 * 阶段 6：用 useMoodSync 取代临时 setInterval。
 *   - 单击 / 拖拽 / 释放 全部由 useDragInteraction 内部决定 dispatch 哪个 action
 *   - 仅在 visualState==='falling' 时启用物理循环
 *   - 心情由 useMoodSync 每秒重算 + moodSnapshot 变化时立即重算
 * reducer 在 INTERACTION / DRAG_END 内调 applyMoodDelta 写新快照，组件只读不写。
 * 仍然不接 backend（阶段 8 才接）/ BroadcastChannel（阶段 7 才接）。
 */
import { PetVisual } from './PetVisual'
import { MoodBar } from './MoodBar'
import { usePetReducer } from '../hooks/usePetReducer'
import { useDragInteraction } from '../hooks/useDragInteraction'
import { usePhysicsLoop } from '../hooks/usePhysicsLoop'
import { useMoodSync } from '../hooks/useMoodSync'

export function DesktopPet() {
  const { state, dispatch } = usePetReducer()
  const dragHandlers = useDragInteraction(dispatch)
  usePhysicsLoop(dispatch, state.visualState === 'falling')
  const { currentMood, moodLevel } = useMoodSync(state.moodSnapshot)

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
