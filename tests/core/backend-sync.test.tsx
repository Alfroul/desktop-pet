/**
 * tests/core/backend-sync.test.tsx — useBackendSync 集成测试
 *
 * 用 vi.mock 替换 api/storage 模块，验证：
 *   - mount → 调 getPetState → dispatch PERSISTED_STATE_LOADED
 *   - mount 时 getPetState 失败 → 用 localStorage 兜底 → 不抛错
 *   - 显著事件（moodSnapshot.lastUpdated 变化）→ 调 putPetState（debounced 500ms）
 *   - 连续多次显著事件 → 去抖合并成 1 次 PUT
 *   - pagehide / visibilitychange:hidden → 触发 keepalive PUT（sendPetStateBeacon）
 *   - 重试：putPetState 失败 → 指数退避（500/1s/2s）三次后放弃；下次显著事件再尝试
 *   - 不显著事件（PHYSICS_TICK → falling→idle）不写后端
 */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, act } from '@testing-library/react'
import { useReducer } from 'react'
import type { Dispatch } from 'react'
import { useBackendSync } from '../../src/hooks/useBackendSync'
import { petReducer } from '../../src/hooks/usePetReducer'
import type { PetAction } from '../../src/hooks/usePetReducer'
import type { PetSnapshotBroadcast, PetState, PetStatePutResponse, PetStateResponse } from '@shared/types'

// ----- Mocks -------------------------------------------------------------

const apiMocks = vi.hoisted(() => ({
  getPetState: vi.fn<() => Promise<PetStateResponse>>(),
  putPetState: vi.fn<(body: unknown) => Promise<PetStatePutResponse>>(),
  sendPetStateBeacon: vi.fn<() => Promise<boolean>>(),
}))

vi.mock('../../src/lib/api', () => ({
  getPetState: apiMocks.getPetState,
  putPetState: apiMocks.putPetState,
  sendPetStateBeacon: apiMocks.sendPetStateBeacon,
  UnauthorizedError: class UnauthorizedError extends Error {
    constructor(message = 'Unauthorized') {
      super(message)
      this.name = 'UnauthorizedError'
    }
  },
  HttpError: class HttpError extends Error {
    status: number
    constructor(status: number, message: string) {
      super(message)
      this.name = 'HttpError'
      this.status = status
    }
  },
}))

const storageMocks = vi.hoisted(() => ({
  loadLocalState: vi.fn<() => PetSnapshotBroadcast | null>(),
  saveLocalState: vi.fn<(state: PetSnapshotBroadcast) => void>(),
}))

vi.mock('../../src/lib/storage', () => ({
  loadLocalState: storageMocks.loadLocalState,
  saveLocalState: storageMocks.saveLocalState,
}))

// ----- Helpers -----------------------------------------------------------

function makeInitialState(overrides: Partial<PetState> = {}): PetState {
  // 注意：lastUpdated 故意用 1（而非 Date.now()），让 fake timer 下的 INTERACTION
  // 通过 applyMoodDelta 产生新的 lastUpdated，触发 useBackendSync 的显著事件检测。
  return {
    visualState: 'idle',
    position: { x: 100, y: 100 },
    velocity: { vx: 0, vy: 0 },
    moodSnapshot: { value: 80, lastUpdated: 1 },
    lastInteractionAt: 1,
    lastBroadcastTs: -Infinity,
    ...overrides,
  }
}

function makeGetResponse(overrides: Partial<PetStateResponse> = {}): PetStateResponse {
  return {
    posX: 200,
    posY: 300,
    mood: { value: 90, lastUpdated: 5000 },
    visualState: 'idle',
    lastInteractionAt: 5000,
    serverTime: 5500,
    ...overrides,
  }
}

function makePutResponse(overrides: Partial<PetStatePutResponse> = {}): PetStatePutResponse {
  return {
    mood: { value: 92, lastUpdated: 6000 },
    visualState: 'idle',
    lastInteractionAt: 6000,
    serverTime: 6000,
    ...overrides,
  }
}

interface HarnessApi {
  getState: () => PetState
  dispatch: Dispatch<PetAction>
  getAlignedNow: () => number
  hydrated: () => boolean
}

function renderHarness(initialState: PetState): HarnessApi {
  const stateRef: { current: PetState | null } = { current: null }
  const api: HarnessApi = {
    getState: () => stateRef.current!,
    dispatch: () => {},
    getAlignedNow: () => Date.now(),
    hydrated: () => false,
  }

  function Harness() {
    const [state, dispatch] = useReducer(petReducer, initialState)
    const { getAlignedNow, hydrated } = useBackendSync({ state, dispatch })
    stateRef.current = state
    api.dispatch = dispatch
    api.getAlignedNow = getAlignedNow
    api.hydrated = () => hydrated
    return null
  }

  render(<Harness />)
  return api
}

// ----- Tests -------------------------------------------------------------

describe('useBackendSync', () => {
  beforeEach(() => {
    apiMocks.getPetState.mockReset()
    apiMocks.putPetState.mockReset()
    apiMocks.sendPetStateBeacon.mockReset()
    storageMocks.loadLocalState.mockReset()
    storageMocks.saveLocalState.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('mount flow', () => {
    it('calls getPetState on mount and dispatches PERSISTED_STATE_LOADED', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      apiMocks.getPetState.mockResolvedValue(makeGetResponse({ posX: 42, posY: 7, mood: { value: 90, lastUpdated: 5000 }, serverTime: 5500 }))
      storageMocks.loadLocalState.mockReturnValue(null)

      const api = renderHarness(makeInitialState({ position: { x: 0, y: 0 } }))

      // 等待 getPetState 微任务链完成（then / finally）
      await act(async () => {
        await vi.runAllTimersAsync()
      })

      expect(apiMocks.getPetState).toHaveBeenCalledTimes(1)
      expect(api.hydrated()).toBe(true)
      expect(api.getState().position).toEqual({ x: 42, y: 7 })
      expect(api.getState().moodSnapshot).toEqual({ value: 90, lastUpdated: 5000 })
    })

    it('applies localStorage fallback synchronously before getPetState resolves', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(20_000))
      const localSnapshot: PetSnapshotBroadcast = {
        visualState: 'idle',
        position: { x: 888, y: 999 },
        velocity: { vx: 0, vy: 0 },
        moodSnapshot: { value: 70, lastUpdated: 1000 },
        lastInteractionAt: 1000,
        timestamp: 1500,
      }
      storageMocks.loadLocalState.mockReturnValue(localSnapshot)
      // getPetState never resolves yet (pending) — verify localStorage state is applied
      apiMocks.getPetState.mockReturnValue(new Promise(() => {}))

      const api = renderHarness(makeInitialState())

      // useLayoutEffect 已同步执行（render 内）— state 应已是 local 状态
      expect(api.getState().position).toEqual({ x: 888, y: 999 })
      expect(api.getState().moodSnapshot).toEqual({ value: 70, lastUpdated: 1000 })
      expect(api.hydrated()).toBe(false)
    })

    it('falls back to localStorage when getPetState rejects with network error and does not throw', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(20_000))
      storageMocks.loadLocalState.mockReturnValue({
        visualState: 'idle',
        position: { x: 100, y: 200 },
        velocity: { vx: 0, vy: 0 },
        moodSnapshot: { value: 50, lastUpdated: 1000 },
        lastInteractionAt: 1000,
        timestamp: 1500,
      })
      apiMocks.getPetState.mockRejectedValue(new Error('network down'))

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      // hydrated 应变 true（finally 分支），且 state 仍保持 localStorage 兜底
      expect(api.hydrated()).toBe(true)
      expect(api.getState().position).toEqual({ x: 100, y: 200 })
    })

    it('does NOT retry when getPetState rejects with 404 (deterministic error)', async () => {
      // 404 = pet_state 行不存在（被外部删除等），重试 3 次也无意义；直接放弃并用 localStorage 兜底。
      // 验证：getPetState 只被调用 1 次（不是 1 + BACKEND_RETRY_MAX = 4 次）。
      vi.useFakeTimers()
      vi.setSystemTime(new Date(20_000))
      storageMocks.loadLocalState.mockReturnValue({
        visualState: 'idle',
        position: { x: 0, y: 0 },
        velocity: { vx: 0, vy: 0 },
        moodSnapshot: { value: 80, lastUpdated: 1000 },
        lastInteractionAt: 1000,
        timestamp: 1500,
      })
      const { HttpError } = await import('../../src/lib/api')
      apiMocks.getPetState.mockRejectedValue(new HttpError(404, 'Pet state not found'))

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      expect(api.hydrated()).toBe(true)
      expect(apiMocks.getPetState).toHaveBeenCalledTimes(1)
    })

    it('saves the server snapshot to localStorage after successful GET', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())

      renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      expect(storageMocks.saveLocalState).toHaveBeenCalledWith(
        expect.objectContaining({
          position: { x: 200, y: 300 },
          moodSnapshot: { value: 90, lastUpdated: 5000 },
        }),
      )
    })
  })

  describe('serverTime alignment', () => {
    it('exposes getAlignedNow offset by serverTime - Date.now()', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      // serverTime=15000，Date.now()=10000 → offset=+5000
      apiMocks.getPetState.mockResolvedValue(makeGetResponse({ serverTime: 15000 }))

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      expect(api.getAlignedNow()).toBe(15_000)
    })
  })

  describe('significant events → debounced PUT', () => {
    it('INTERACTION mood bump triggers putPetState after 500ms debounce', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.putPetState.mockResolvedValue(makePutResponse())

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })
      expect(api.hydrated()).toBe(true)

      // 显著事件：INTERACTION → moodSnapshot.lastUpdated 变化
      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })

      // 还没到 debounce 窗口
      expect(apiMocks.putPetState).not.toHaveBeenCalled()

      await act(async () => {
        vi.advanceTimersByTime(500)
      })

      expect(apiMocks.putPetState).toHaveBeenCalledTimes(1)
    })

    it('consecutive INTERACTIONs merge into a single PUT', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.putPetState.mockResolvedValue(makePutResponse())

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })
      // 立即再次互动，仍在 debounce 窗口内 → 应合并
      await act(async () => {
        vi.advanceTimersByTime(200)
      })
      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })
      await act(async () => {
        vi.advanceTimersByTime(200)
      })
      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })
      await act(async () => {
        vi.advanceTimersByTime(500)
      })

      expect(apiMocks.putPetState).toHaveBeenCalledTimes(1)
    })

    it('DRAG_END (dragging → falling) triggers PUT', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.putPetState.mockResolvedValue(makePutResponse())

      const api = renderHarness(makeInitialState({ visualState: 'dragging' }))

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      // readyRef=true 后 visualState 仍是 dragging（mount 时不会自己改），手动切到 dragging 模拟 INTERACTION
      act(() => {
        api.dispatch({ type: 'DRAG_START', position: { x: 50, y: 50 } })
      })
      act(() => {
        api.dispatch({
          type: 'DRAG_END',
          position: { x: 60, y: 60 },
          velocity: { vx: 100, vy: -50 },
        })
      })

      await act(async () => {
        vi.advanceTimersByTime(500)
      })

      expect(apiMocks.putPetState).toHaveBeenCalledTimes(1)
      const body = apiMocks.putPetState.mock.calls[0]![0] as { posX: number; posY: number; moodValue: number }
      expect(body.posX).toBe(60)
      expect(body.posY).toBe(60)
    })

    it('does NOT call putPetState for non-significant events (PHYSICS_TICK falling→idle)', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.putPetState.mockResolvedValue(makePutResponse())

      const api = renderHarness(
        makeInitialState({
          visualState: 'falling',
          position: { x: 500, y: 720 },
          velocity: { vx: 0, vy: 10 },
        }),
      )

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      // PHYSICS_TICK 让物体 settled → idle（不是显著事件）
      act(() => {
        api.dispatch({
          type: 'PHYSICS_TICK',
          dt: 1 / 60,
          bounds: { w: 1000, h: 800, size: 80 },
        })
      })

      await act(async () => {
        vi.advanceTimersByTime(1000)
      })

      expect(apiMocks.putPetState).not.toHaveBeenCalled()
    })
  })

  describe('retry on failure', () => {
    it('retries with exponential backoff (500 / 1000 / 2000 ms) and gives up after 3 retries', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.putPetState.mockRejectedValue(new Error('server down'))

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })
      // initial debounce 500ms → 第一次 PUT (call #1) 失败
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(1)

      // 退避 500ms → 重试 1 (call #2) 失败
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(2)

      // 退避 1000ms → 重试 2 (call #3) 失败
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(3)

      // 退避 2000ms → 重试 3 (call #4) 失败
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(4)

      // 第 3 次重试失败后 → retryCount = 3 = BACKEND_RETRY_MAX → 放弃
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(4)
    })

    it('retries until success: 1st fails, 2nd succeeds → stops retrying', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.putPetState
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValueOnce(makePutResponse())

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(2)

      // 成功后不再重试
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(2)
    })

    it('next significant event retries again after giving up', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.putPetState.mockRejectedValue(new Error('persistent failure'))

      const api = renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      // 第一次显著事件 → 1 + 3 = 4 次失败后放弃
      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500 + 500 + 1000 + 2000)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(4)

      // 第二次显著事件 → 又能重试（每次显著事件重置 retryCount）
      act(() => {
        api.dispatch({ type: 'INTERACTION' })
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(apiMocks.putPetState).toHaveBeenCalledTimes(5)
    })
  })

  describe('pagehide / visibilitychange → keepalive PUT', () => {
    it('pagehide event triggers sendPetStateBeacon', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.sendPetStateBeacon.mockResolvedValue(true)

      renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      act(() => {
        window.dispatchEvent(new Event('pagehide'))
      })

      expect(apiMocks.sendPetStateBeacon).toHaveBeenCalledTimes(1)
    })

    it('visibilitychange → hidden triggers sendPetStateBeacon', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.sendPetStateBeacon.mockResolvedValue(true)

      renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      })
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })

      expect(apiMocks.sendPetStateBeacon).toHaveBeenCalledTimes(1)

      // restore
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      })
    })

    it('beforeunload event triggers sendPetStateBeacon', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.sendPetStateBeacon.mockResolvedValue(true)

      renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      act(() => {
        window.dispatchEvent(new Event('beforeunload'))
      })

      expect(apiMocks.sendPetStateBeacon).toHaveBeenCalledTimes(1)
    })

    it('does not duplicate keepalive flush when pagehide + beforeunload fire within 1s', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      apiMocks.getPetState.mockResolvedValue(makeGetResponse())
      apiMocks.sendPetStateBeacon.mockResolvedValue(true)

      renderHarness(makeInitialState())

      await act(async () => {
        await vi.runAllTimersAsync()
      })

      act(() => {
        window.dispatchEvent(new Event('pagehide'))
      })
      expect(apiMocks.sendPetStateBeacon).toHaveBeenCalledTimes(1)

      // 同一瞬间又触发 beforeunload → 节流 1s 内不重复
      act(() => {
        window.dispatchEvent(new Event('beforeunload'))
      })
      expect(apiMocks.sendPetStateBeacon).toHaveBeenCalledTimes(1)

      // 1s 后再次触发 → 允许
      await act(async () => {
        vi.advanceTimersByTime(1000)
      })
      act(() => {
        window.dispatchEvent(new Event('beforeunload'))
      })
      expect(apiMocks.sendPetStateBeacon).toHaveBeenCalledTimes(2)
    })

    it('does NOT send keepalive before hydration completes', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(10_000))
      storageMocks.loadLocalState.mockReturnValue(null)
      // getPetState pending → hydrated=false
      apiMocks.getPetState.mockReturnValue(new Promise(() => {}))
      apiMocks.sendPetStateBeacon.mockResolvedValue(true)

      renderHarness(makeInitialState())

      // 还未 hydrate 时 pagehide 不应触发 flush（避免把默认状态写回后端覆盖真实值）
      act(() => {
        window.dispatchEvent(new Event('pagehide'))
      })
      expect(apiMocks.sendPetStateBeacon).not.toHaveBeenCalled()
    })
  })
})
