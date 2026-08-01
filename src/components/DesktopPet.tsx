/**
 * src/components/DesktopPet.tsx — 主组件
 *
 * 阶段 5：接入 useDragInteraction（pointer events + 速度采样）+ usePhysicsLoop（rAF + dt）。
 *   - 单击 / 拖拽 / 释放 全部由 useDragInteraction 内部决定 dispatch 哪个 action
 *   - 仅在 visualState==='falling' 时启用物理循环
 * 仍然不接 backend（阶段 8 才接）；定位 / 状态机 / 心情显示全部本地。
 */
import { useEffect, useState } from 'react'
import { computeMood } from '@shared/mood'
import { PetVisual, type MoodLevel } from './PetVisual'
import { MoodBar } from './MoodBar'
import { usePetReducer } from '../hooks/usePetReducer'
import { useDragInteraction } from '../hooks/useDragInteraction'
import { usePhysicsLoop } from '../hooks/usePhysicsLoop'

const MOOD_LOW = 33
const MOOD_HIGH = 66

function moodLevelOf(value: number): MoodLevel {
  if (value < MOOD_LOW) return 'low'
  if (value < MOOD_HIGH) return 'mid'
  return 'high'
}

export function DesktopPet() {
  const { state, dispatch } = usePetReducer()
  const [now, setNow] = useState(() => Date.now())

  // 1s tick 让心情值实时刷新（衰减极慢，1s 精度足够）。
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const dragHandlers = useDragInteraction(dispatch)
  usePhysicsLoop(dispatch, state.visualState === 'falling')

  const mood = computeMood(state.moodSnapshot, now)
  const moodLevel = moodLevelOf(mood)

  return (
    <>
      <PetVisual
        visualState={state.visualState}
        moodLevel={moodLevel}
        position={state.position}
        {...dragHandlers}
      />
      <div className="mood-hud">
        <MoodBar value={mood} />
      </div>
    </>
  )
}
