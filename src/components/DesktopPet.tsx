/**
 * src/components/DesktopPet.tsx — 主组件（阶段 4 简化版）
 *
 * 不接 backend（阶段 8 才接）；本阶段定位 / 状态机 / 心情显示全部本地。
 * 首次在前端使用 shared/mood.ts 的 computeMood。
 */
import { useEffect, useState } from 'react'
import { computeMood } from '@shared/mood'
import { PetVisual, type MoodLevel } from './PetVisual'
import { MoodBar } from './MoodBar'
import { usePetReducer } from '../hooks/usePetReducer'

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

  const mood = computeMood(state.moodSnapshot, now)
  const moodLevel = moodLevelOf(mood)

  return (
    <>
      <PetVisual
        visualState={state.visualState}
        moodLevel={moodLevel}
        position={state.position}
        onClick={() => dispatch({ type: 'INTERACTION' })}
      />
      <div className="mood-hud">
        <MoodBar value={mood} />
      </div>
    </>
  )
}
