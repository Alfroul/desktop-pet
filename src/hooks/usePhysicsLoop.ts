/**
 * src/hooks/usePhysicsLoop.ts — 物理循环 hook
 *
 * 仅当 enabled=true（即 visualState==='falling'）时启用 rAF 循环：
 *   - 每帧 dt = (now - lastTime) / 1000
 *   - dt 上限钳制为 MAX_DT_SECONDS（防卡顿后大跳导致能量爆炸）
 *   - dispatch PHYSICS_TICK { dt, bounds }
 *   - bounds 每帧从 getPhysicsBounds() 读取（resize 时自动跟随）
 *
 * 设计要点：
 *   - effect 依赖 [enabled, dispatch]；dispatch 引用稳定，实际只在 enabled 切换时重订阅
 *   - lastTime 用 ref，避免闭包陈旧
 *   - 第一帧只记 lastTime，不 dispatch（避免 dt 从随机值起算）
 */
import { useEffect, useRef } from 'react'
import { MAX_DT_SECONDS } from '@shared/constants'
import { getPhysicsBounds } from '../lib/viewport'
import type { PetAction } from './usePetReducer'

export function usePhysicsLoop(
  dispatch: React.Dispatch<PetAction>,
  enabled: boolean,
): void {
  const rafIdRef = useRef<number | null>(null)
  const lastTimeRef = useRef<number | null>(null)

  useEffect(() => {
    if (!enabled) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      lastTimeRef.current = null
      return
    }

    const tick = (now: number) => {
      if (lastTimeRef.current === null) {
        // 第一帧：仅记时间，下一帧才开始算 dt
        lastTimeRef.current = now
      } else {
        const rawDt = (now - lastTimeRef.current) / 1000
        lastTimeRef.current = now
        const dt = Math.min(rawDt, MAX_DT_SECONDS)
        const bounds = getPhysicsBounds()
        dispatch({ type: 'PHYSICS_TICK', dt, bounds })
      }
      rafIdRef.current = requestAnimationFrame(tick)
    }

    rafIdRef.current = requestAnimationFrame(tick)

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      lastTimeRef.current = null
    }
  }, [enabled, dispatch])
}
