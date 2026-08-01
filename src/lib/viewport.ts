/**
 * src/lib/viewport.ts — 视口尺寸 + clamp 工具
 *
 * PhysicsBounds 来自 shared/physics.ts（不是 shared/types.ts）。
 */
import { useEffect, useState } from 'react'
import { PET_SIZE } from '@shared/constants'
import type { PhysicsBounds } from '@shared/physics'

export interface ViewportSize {
  w: number
  h: number
}

export function getViewportSize(): ViewportSize {
  return { w: window.innerWidth, h: window.innerHeight }
}

export function getPhysicsBounds(): PhysicsBounds {
  const { w, h } = getViewportSize()
  return { w, h, size: PET_SIZE }
}

export function useViewportSize(): ViewportSize {
  const [size, setSize] = useState<ViewportSize>(getViewportSize)
  useEffect(() => {
    const onResize = () => setSize(getViewportSize())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}
