/**
 * tests/core/tab-sync.test.tsx — useTabSync 集成测试
 *
 * 用两个独立的 useReducer + useTabSync 实例（共享 MockBroadcastChannel bus）验证：
 *   - 拖拽中位置广播（broadcastUpdate 显式调用，模拟 useDragInteraction 内部节流）
 *   - 状态变化自动广播（INTERACTION / GO_SLEEP / DRAG_END 等）
 *   - last-writer-wins：旧 timestamp 不覆盖新状态
 *   - 自身回声过滤（state-update.originTabId === self）
 *   - hello / state-request 流程（新上线拿到在线标签的状态）
 *
 * MockBroadcastChannel 与 tab-channel.test.ts 同款（in-memory bus，按 name 分组，不回声）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, act } from '@testing-library/react'
import { useReducer } from 'react'
import type { Dispatch } from 'react'
import { useTabSync } from '../../src/hooks/useTabSync'
import { petReducer } from '../../src/hooks/usePetReducer'
import type { PetAction } from '../../src/hooks/usePetReducer'
import type { PetSnapshotBroadcast, PetState, TabMessage } from '@shared/types'

class MockBroadcastChannel {
  private static buses = new Map<string, Set<MockBroadcastChannel>>()
  private listeners = new Set<(e: { data: unknown }) => void>()
  readonly name: string

  constructor(name: string) {
    this.name = name
    let bus = MockBroadcastChannel.buses.get(name)
    if (!bus) {
      bus = new Set()
      MockBroadcastChannel.buses.set(name, bus)
    }
    bus.add(this)
  }
  addEventListener(type: string, listener: (e: { data: unknown }) => void): void {
    if (type !== 'message') return
    this.listeners.add(listener)
  }
  removeEventListener(type: string, listener: (e: { data: unknown }) => void): void {
    if (type !== 'message') return
    this.listeners.delete(listener)
  }
  postMessage(data: unknown): void {
    const bus = MockBroadcastChannel.buses.get(this.name)
    if (!bus) return
    for (const peer of bus) {
      if (peer === this) continue
      for (const listener of peer.listeners) {
        listener({ data })
      }
    }
  }
  close(): void {
    MockBroadcastChannel.buses.get(this.name)?.delete(this)
    this.listeners.clear()
  }
  static reset(): void {
    MockBroadcastChannel.buses.clear()
  }
}

function makeInitialState(overrides: Partial<PetState> = {}): PetState {
  return {
    visualState: 'idle',
    position: { x: 100, y: 100 },
    velocity: { vx: 0, vy: 0 },
    moodSnapshot: { value: 80, lastUpdated: 1000 },
    lastInteractionAt: 1000,
    lastBroadcastTs: -Infinity,
    ...overrides,
  }
}

interface HarnessApi {
  getState: () => PetState
  dispatch: Dispatch<PetAction>
  broadcastUpdate: (s: PetState) => void
}

function renderHarness(initialState: PetState): HarnessApi {
  const stateRef: { current: PetState | null } = { current: null }
  const api: HarnessApi = {
    getState: () => stateRef.current!,
    dispatch: () => {},
    broadcastUpdate: () => {},
  }

  function Harness() {
    const [state, dispatch] = useReducer(petReducer, initialState)
    const { broadcastUpdate } = useTabSync({ state, dispatch })
    stateRef.current = state
    api.dispatch = dispatch
    api.broadcastUpdate = broadcastUpdate
    return null
  }

  render(<Harness />)
  return api
}

const originalBroadcastChannel = globalThis.BroadcastChannel

describe('useTabSync', () => {
  beforeEach(() => {
    MockBroadcastChannel.reset()
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      value: MockBroadcastChannel,
      writable: true,
      configurable: true,
    })
  })

  afterEach(() => {
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      value: originalBroadcastChannel,
      writable: true,
      configurable: true,
    })
    vi.useRealTimers()
  })

  it('broadcasts INTERACTION mood bump to peer tab', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1000))

    // A 与 B 初始 mood 都为 80；mount 时 B 通过 state-response 已与 A 同步（仍是 80）
    const apiA = renderHarness(makeInitialState())
    const apiB = renderHarness(makeInitialState())

    expect(apiB.getState().moodSnapshot.value).toBe(80)

    act(() => {
      apiA.dispatch({ type: 'INTERACTION' })
    })

    expect(apiA.getState().moodSnapshot.value).toBe(82)
    expect(apiB.getState().moodSnapshot.value).toBe(82)
    expect(apiB.getState().visualState).toBe('petted')
  })

  it('broadcastUpdate during drag propagates position to peer', () => {
    const apiA = renderHarness(makeInitialState({ visualState: 'dragging' }))
    const apiB = renderHarness(makeInitialState({ visualState: 'dragging' }))

    act(() => {
      apiA.dispatch({ type: 'DRAG_MOVE', position: { x: 250, y: 250 }, timestamp: 5000 })
    })

    const stateAfterDrag = apiA.getState()
    expect(stateAfterDrag.position).toEqual({ x: 250, y: 250 })

    act(() => {
      apiA.broadcastUpdate(stateAfterDrag)
    })

    expect(apiB.getState().position).toEqual({ x: 250, y: 250 })
  })

  it('rejects older timestamp (last-writer-wins)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(5000))

    // 单独渲染一个 B（不让 A 的 state-response 干扰），手动构造旧 timestamp 的 TAB_UPDATE
    const apiB = renderHarness(
      makeInitialState({
        position: { x: 800, y: 600 },
        moodSnapshot: { value: 80, lastUpdated: 5000 },
        lastBroadcastTs: 5000,
      }),
    )

    act(() => {
      apiB.dispatch({
        type: 'TAB_UPDATE',
        state: {
          visualState: 'sleeping',
          position: { x: 0, y: 0 },
          velocity: { vx: 0, vy: 0 },
          moodSnapshot: { value: 50, lastUpdated: 1000 },
          lastInteractionAt: 1000,
          timestamp: 3000, // 比 B 的 lastBroadcastTs 老
        } satisfies PetSnapshotBroadcast,
      })
    })

    expect(apiB.getState().position).toEqual({ x: 800, y: 600 })
    expect(apiB.getState().visualState).toBe('idle')
    expect(apiB.getState().lastBroadcastTs).toBe(5000)
  })

  it('filters own echo: A broadcasting does not double-apply to itself', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1000)) // 与 lastUpdated=1000 一致，衰减为 0

    const apiA = renderHarness(makeInitialState())

    act(() => {
      apiA.dispatch({ type: 'INTERACTION' })
    })

    // A 自己广播后不会收到自己的 state-update（BroadcastChannel spec 不回声）
    expect(apiA.getState().moodSnapshot.value).toBe(82)
  })

  it('hello + state-request flow: new tab receives state-response from online peer', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(3000))

    const _apiA = renderHarness(
      makeInitialState({
        position: { x: 700, y: 500 },
        moodSnapshot: { value: 95, lastUpdated: 2500 },
        lastInteractionAt: 2500,
      }),
    )

    const apiB = renderHarness(
      makeInitialState({
        position: { x: 100, y: 100 },
        moodSnapshot: { value: 50, lastUpdated: 1000 },
      }),
    )

    expect(apiB.getState().position).toEqual({ x: 700, y: 500 })
    expect(apiB.getState().moodSnapshot).toEqual({ value: 95, lastUpdated: 2500 })
  })

  it('state-response reflects state changes BEFORE the new tab mounts (no stale closure)', () => {
    // P1-2 回归测试：mount-only effect 的 listener 通过 ref 调到最新的 handleMessage，
    // 否则 A mount 后 INTERACTION 提升的心情（80 → 82，idle → petted）不会被传给
    // 后来的 B —— B 拿到的会是 A 初始的陈旧 state。
    vi.useFakeTimers()
    vi.setSystemTime(new Date(1000))

    // A 先 mount，初始 mood=80、visualState=idle
    const apiA = renderHarness(makeInitialState({ moodSnapshot: { value: 80, lastUpdated: 1000 } }))

    // A 互动 → mood 80 → 82、visualState idle → petted
    act(() => {
      apiA.dispatch({ type: 'INTERACTION' })
    })
    expect(apiA.getState().moodSnapshot.value).toBe(82)
    expect(apiA.getState().visualState).toBe('petted')

    // 推进一点时间，避免和 B 的 mount 同 tick
    vi.setSystemTime(new Date(2000))

    // B 现在 mount，发 hello + state-request
    const apiB = renderHarness(makeInitialState({ moodSnapshot: { value: 50, lastUpdated: 1000 } }))

    // 关键断言：B 拿到 A 操作后的最新状态（82 / petted），不是 A 的初始状态（80 / idle）
    expect(apiB.getState().moodSnapshot.value).toBe(82)
    expect(apiB.getState().visualState).toBe('petted')
  })

  it('does not broadcast state-update on first mount (only hello + state-request)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(5000))

    const postSpy = vi.spyOn(MockBroadcastChannel.prototype, 'postMessage')

    renderHarness(makeInitialState())

    const messages = postSpy.mock.calls.map((c) => c[0] as TabMessage)
    expect(messages.filter((m) => m.kind === 'hello').length).toBe(1)
    expect(messages.filter((m) => m.kind === 'state-request').length).toBe(1)
    expect(messages.some((m) => m.kind === 'state-update')).toBe(false)
  })

  it('GO_SLEEP propagates visualState=sleeping to peer', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(3000))

    const apiA = renderHarness(makeInitialState())
    const apiB = renderHarness(makeInitialState())

    act(() => {
      apiA.dispatch({ type: 'GO_SLEEP' })
    })

    expect(apiA.getState().visualState).toBe('sleeping')
    expect(apiB.getState().visualState).toBe('sleeping')
  })

  it('DRAG_END propagates position + visualState to peer', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(3000))

    const apiA = renderHarness(makeInitialState({ visualState: 'dragging' }))
    const apiB = renderHarness(makeInitialState())

    act(() => {
      apiA.dispatch({
        type: 'DRAG_END',
        position: { x: 400, y: 350 },
        velocity: { vx: 0, vy: 0 },
      })
    })

    expect(apiA.getState().visualState).toBe('idle')
    expect(apiA.getState().position).toEqual({ x: 400, y: 350 })
    expect(apiB.getState().visualState).toBe('idle')
    expect(apiB.getState().position).toEqual({ x: 400, y: 350 })
  })

  it('loop suppression: peer does not re-broadcast received state-update', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(3000))

    const apiA = renderHarness(makeInitialState())
    renderHarness(makeInitialState())

    const postSpy = vi.spyOn(MockBroadcastChannel.prototype, 'postMessage')
    postSpy.mockClear()

    act(() => {
      apiA.dispatch({ type: 'INTERACTION' })
    })

    // A 的 INTERACTION 触发 1 次 state-update；B 接受后因 isApplyingRemoteRef 跳过广播
    const stateUpdates = postSpy.mock.calls
      .map((c) => c[0] as TabMessage)
      .filter((m) => m.kind === 'state-update')
    expect(stateUpdates.length).toBe(1)
  })
})
