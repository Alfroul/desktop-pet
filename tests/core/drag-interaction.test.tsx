/**
 * tests/core/drag-interaction.test.tsx — useDragInteraction hook 测试
 *
 * 用 React Testing Library 渲染测试组件，模拟 pointer events 验证 dispatch 序列。
 * jsdom 不支持 setPointerCapture / releasePointerCapture，需 mock。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { useDragInteraction } from '../../src/hooks/useDragInteraction'
import type { PetAction } from '../../src/hooks/usePetReducer'
import type { Dispatch } from 'react'

interface HarnessProps {
  dispatch: Dispatch<PetAction>
}

function Harness({ dispatch }: HarnessProps) {
  const handlers = useDragInteraction(dispatch)
  return (
    <button data-testid="pet" type="button" {...handlers}>
      pet
    </button>
  )
}

function setViewport(w = 1024, h = 768) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true, writable: true })
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true, writable: true })
}

describe('useDragInteraction', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    })
    Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    })
    setViewport()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('pointerDown captures pointer and dispatches DRAG_START with centered position', () => {
    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')
    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })

    expect(pet.setPointerCapture).toHaveBeenCalledWith(1)
    expect(dispatch).toHaveBeenCalledWith({
      type: 'DRAG_START',
      // PET_SIZE=80, 居中减半 = 40
      position: { x: 60, y: 60 },
    })
  })

  it('pointerMove without prior pointerDown is ignored', () => {
    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    fireEvent.pointerMove(getByTestId('pet'), { pointerId: 1, clientX: 200, clientY: 100 })
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('pointerMove while dragging dispatches DRAG_MOVE with clamped position', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1_000))

    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')
    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })
    vi.setSystemTime(new Date(1_020)) // 推进 20ms 让节流放行
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 200, clientY: 150 })

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'DRAG_MOVE',
        position: { x: 160, y: 110 }, // 200-40, 150-40
      }),
    )
  })

  it('clamps DRAG_MOVE position to viewport - PET_SIZE', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1_000))

    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')
    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })
    vi.setSystemTime(new Date(1_020))
    // 视口 1024x768，最大合法 (x,y) = (944, 688)
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 5000, clientY: 5000 })

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'DRAG_MOVE',
        position: { x: 944, y: 688 },
      }),
    )
  })

  it('static single click (no movement) dispatches INTERACTION, not DRAG_END', () => {
    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')
    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerUp(pet, { pointerId: 1, clientX: 100, clientY: 100 })

    const types = dispatch.mock.calls.map((c) => c[0].type)
    expect(types).toContain('DRAG_START')
    expect(types).toContain('INTERACTION')
    expect(types).not.toContain('DRAG_END')
    expect(pet.releasePointerCapture).toHaveBeenCalledWith(1)
  })

  it('drag with non-trivial movement dispatches DRAG_END with non-zero velocity', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1_000))

    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')

    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })
    vi.setSystemTime(new Date(1_050)) // +50ms
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 200, clientY: 100 })
    vi.setSystemTime(new Date(1_080)) // +30ms
    fireEvent.pointerUp(pet, { pointerId: 1, clientX: 300, clientY: 100 })

    const endCall = dispatch.mock.calls.find((c) => c[0].type === 'DRAG_END')
    expect(endCall).toBeDefined()
    // 总位移 200px in 80ms → vx ≈ 2500 px/s
    expect(endCall![0].velocity.vx).toBeGreaterThan(1000)
    expect(endCall![0].velocity.vy).toBeCloseTo(0, 0)
  })

  it('drag that stops before release yields near-zero velocity', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1_000))

    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')

    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })
    vi.setSystemTime(new Date(1_010))
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 200, clientY: 100 })
    // 停顿 200ms 后才释放；sampleDragVelocity 仅取最近 100ms，此时样本不足 → 速度 0
    vi.setSystemTime(new Date(1_210))
    fireEvent.pointerUp(pet, { pointerId: 1, clientX: 200, clientY: 100 })

    const endCall = dispatch.mock.calls.find((c) => c[0].type === 'DRAG_END')
    expect(endCall).toBeDefined()
    expect(endCall![0].velocity).toEqual({ vx: 0, vy: 0 })
  })

  it('pointerCancel during drag dispatches DRAG_END (forced)', () => {
    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')
    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 200, clientY: 100 })
    fireEvent.pointerCancel(pet, { pointerId: 1, clientX: 200, clientY: 100 })

    const endCall = dispatch.mock.calls.find((c) => c[0].type === 'DRAG_END')
    expect(endCall).toBeDefined()
  })

  it('throttles DRAG_MOVE to ~60fps (16ms)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1_000))

    const dispatch = vi.fn()
    const { getByTestId } = render(<Harness dispatch={dispatch} />)
    const pet = getByTestId('pet')

    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 100, clientY: 100 })
    // 0ms、5ms、10ms 的 move 应被节流；16ms 的 move 应通过
    vi.setSystemTime(new Date(1_000))
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 110, clientY: 100 })
    vi.setSystemTime(new Date(1_005))
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 120, clientY: 100 })
    vi.setSystemTime(new Date(1_010))
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 130, clientY: 100 })
    vi.setSystemTime(new Date(1_016))
    fireEvent.pointerMove(pet, { pointerId: 1, clientX: 140, clientY: 100 })

    const moveCalls = dispatch.mock.calls.filter((c) => c[0].type === 'DRAG_MOVE')
    // pointerDown 时 lastDispatchRef=1000；1000/1005/1010 都被节流，1016 通过
    expect(moveCalls.length).toBe(1)
  })
})
