/**
 * tests/core/physics-loop.test.tsx — usePhysicsLoop hook 测试
 *
 * 用 fake timers + rAF 调度捕获，验证：
 *   - enabled=true 时启动 rAF
 *   - enabled=false 时取消 rAF
 *   - 第一帧只记时间，不 dispatch
 *   - 第二帧开始 dispatch PHYSICS_TICK { dt, bounds }
 *   - dt 在 dt 大跳时被钳制到 MAX_DT_SECONDS
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render } from '@testing-library/react'
import { usePhysicsLoop } from '../../src/hooks/usePhysicsLoop'
import type { PetAction } from '../../src/hooks/usePetReducer'
import type { Dispatch } from 'react'

interface HarnessProps {
  enabled: boolean
  dispatch: Dispatch<PetAction>
}

function Harness({ enabled, dispatch }: HarnessProps) {
  usePhysicsLoop(dispatch, enabled)
  return null
}

describe('usePhysicsLoop', () => {
  let rafCallbacks: FrameRequestCallback[]
  let rafMock: ReturnType<typeof vi.fn>
  let cancelMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    rafCallbacks = []
    rafMock = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length // 假 id
    })
    cancelMock = vi.fn((id: number) => {
      // 简单模拟：从队列移除对应 callback
      rafCallbacks.splice(id - 1, 1)
    })
    vi.stubGlobal('requestAnimationFrame', rafMock)
    vi.stubGlobal('cancelAnimationFrame', cancelMock)
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true, writable: true })
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true, writable: true })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('starts rAF when enabled becomes true', () => {
    const dispatch = vi.fn()
    render(<Harness enabled={true} dispatch={dispatch} />)
    expect(rafMock).toHaveBeenCalledTimes(1)
  })

  it('does not start rAF when enabled is false', () => {
    const dispatch = vi.fn()
    render(<Harness enabled={false} dispatch={dispatch} />)
    expect(rafMock).not.toHaveBeenCalled()
  })

  it('cancels rAF when enabled transitions from true to false', () => {
    const dispatch = vi.fn()
    const { rerender } = render(<Harness enabled={true} dispatch={dispatch} />)
    expect(rafMock).toHaveBeenCalledTimes(1)

    rerender(<Harness enabled={false} dispatch={dispatch} />)
    expect(cancelMock).toHaveBeenCalled()
  })

  it('first frame records time but does not dispatch PHYSICS_TICK', () => {
    const dispatch = vi.fn()
    render(<Harness enabled={true} dispatch={dispatch} />)
    expect(rafCallbacks.length).toBe(1)

    // 触发第一帧（任意 timestamp）
    rafCallbacks[0]!(1_000)
    // 第一帧结束后再请求下一帧，但 dispatch 不应被调用
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('second frame dispatches PHYSICS_TICK with dt and bounds', () => {
    const dispatch = vi.fn()
    render(<Harness enabled={true} dispatch={dispatch} />)

    rafCallbacks[0]!(1_000) // 第一帧只记时间
    rafCallbacks[1]!(1_016) // 第二帧 dt=16ms

    expect(dispatch).toHaveBeenCalledTimes(1)
    const action = dispatch.mock.calls[0]![0] as PetAction
    expect(action.type).toBe('PHYSICS_TICK')
    if (action.type === 'PHYSICS_TICK') {
      expect(action.dt).toBeCloseTo(0.016, 5)
      expect(action.bounds).toEqual({ w: 1024, h: 768, size: 80 })
    }
  })

  it('clamps dt to MAX_DT_SECONDS (1/30) on large frame gaps', () => {
    const dispatch = vi.fn()
    render(<Harness enabled={true} dispatch={dispatch} />)

    rafCallbacks[0]!(1_000) // 第一帧
    // 模拟卡顿 100ms 后的第二帧
    rafCallbacks[1]!(1_100)

    expect(dispatch).toHaveBeenCalledTimes(1)
    const action = dispatch.mock.calls[0]![0] as PetAction
    if (action.type === 'PHYSICS_TICK') {
      // 原始 dt=0.1，被钳为 1/30 ≈ 0.0333
      expect(action.dt).toBeCloseTo(1 / 30, 5)
    }
  })

  it('dispatches multiple PHYSICS_TICK across multiple frames', () => {
    const dispatch = vi.fn()
    render(<Harness enabled={true} dispatch={dispatch} />)

    rafCallbacks[0]!(1_000)
    rafCallbacks[1]!(1_016)
    rafCallbacks[2]!(1_032)
    rafCallbacks[3]!(1_048)

    // 第一帧不 dispatch，后续 3 帧每帧 dispatch 一次
    expect(dispatch).toHaveBeenCalledTimes(3)
  })

  it('stops dispatching after enabled becomes false', () => {
    const dispatch = vi.fn()
    const { rerender } = render(<Harness enabled={true} dispatch={dispatch} />)

    rafCallbacks[0]!(1_000)
    rafCallbacks[1]!(1_016)
    expect(dispatch).toHaveBeenCalledTimes(1)

    rerender(<Harness enabled={false} dispatch={dispatch} />)
    const callsBefore = dispatch.mock.calls.length

    // 即使再调 callback（理论上不该被调用，因为 effect 取消了 rAF），dispatch 也不会增加
    // 这里我们验证 cancel 已被调用
    expect(cancelMock).toHaveBeenCalled()
    expect(dispatch.mock.calls.length).toBe(callsBefore)
  })
})
