/**
 * src/hooks/useBackendSync.ts — 后端持久化同步（约束 1）
 *
 * 职责：
 *   1. mount 时同步 loadLocalState → PERSISTED_STATE_LOADED（避免默认位置闪烁）
 *   2. mount 时异步 getPetState → 拿到锚点 + serverTime 后：
 *        a) 计算 serverTimeOffset 并暴露 getAlignedNow()
 *        b) PERSISTED_STATE_LOADED（带 serverTime 校正过的 lastUpdated）
 *      失败时：401 抛 UnauthorizedError（AuthProvider 会清 user）；网络错误静默吞掉
 *   3. 监听显著事件（约束 1）→ debounce 500ms 调 putPetState：
 *        - DRAG_END：visualState 从 dragging 变为其他
 *        - INTERACTION：moodSnapshot.lastUpdated 变化
 *      其他变化（PHYSICS_TICK、GO_SLEEP、idle bob）→ 不写后端
 *   4. PUT 失败指数退避重试（500/1s/2s），3 次后放弃，下次显著事件再尝试
 *   5. visibilitychange:hidden / pagehide / beforeunload → sendPetStateBeacon
 *      （fetch keepalive，浏览器保证页面卸载后仍能发出）
 *   6. 每次成功 PUT 后 saveLocalState（保证下次启动有兜底）
 *
 * 与 useTabSync 的边界：
 *   - useTabSync 负责跨标签 BroadcastChannel（无网络）
 *   - useBackendSync 负责跨会话/设备持久化（HTTP）
 *   - 两者都用 PERSISTED_STATE_LOADED；reducer 的 mergeBroadcast 用 timestamp + lastUpdated
 *     仲裁，互不覆盖（见 usePetReducer.mergeBroadcast）
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Dispatch } from 'react'
import {
  BACKEND_HIDDEN_FLUSH_MIN_INTERVAL_MS,
  BACKEND_RETRY_MAX,
  BACKEND_WRITE_DEBOUNCE_MS,
} from '@shared/constants'
import { computeMood } from '@shared/mood'
import type {
  MoodSnapshot,
  PetSnapshotBroadcast,
  PetState,
  PetStateRequest,
  PetStateResponse,
} from '@shared/types'
import {
  getPetState,
  HttpError,
  putPetState,
  sendPetStateBeacon,
  UnauthorizedError,
} from '../lib/api'
import { loadLocalState, saveLocalState } from '../lib/storage'
import type { PetAction } from './usePetReducer'

export interface UseBackendSyncArgs {
  state: PetState
  dispatch: Dispatch<PetAction>
}

export interface UseBackendSyncResult {
  /**
   * 返回对齐到服务端时钟的"当前时间"。
   * mount 后第一次 getPetState 完成才有效；之前 fallback 到 Date.now()。
   * useMoodSync 用它替代 Date.now()，避免客户端时钟漂移污染衰减基准。
   */
  getAlignedNow: () => number
  /**
   * mount 流程是否完成（loadLocalState + getPetState 都已 settle）。
   * 在此之前 DesktopPet 显示 spinner，避免默认位置短暂闪烁。
   */
  hydrated: boolean
}

/**
 * 把任意 PetState / API 锚点转换成 PetSnapshotBroadcast 形状（用于 PERSISTED_STATE_LOADED + saveLocalState）。
 * timestamp 用作 reducer 仲裁：后端响应 → serverTime；本地兜底 → Date.now()。
 */
function toBroadcast(
  partial: {
    visualState: PetState['visualState']
    position: PetState['position']
    velocity?: PetState['velocity']
    moodSnapshot: MoodSnapshot
    lastInteractionAt: number
  },
  timestamp: number,
): PetSnapshotBroadcast {
  return {
    visualState: partial.visualState,
    position: partial.position,
    velocity: partial.velocity ?? { vx: 0, vy: 0 },
    moodSnapshot: partial.moodSnapshot,
    lastInteractionAt: partial.lastInteractionAt,
    timestamp,
  }
}

export function useBackendSync({ state, dispatch }: UseBackendSyncArgs): UseBackendSyncResult {
  // 服务端时钟与客户端的偏移：response.serverTime - Date.now()。后端响应前为 0（fallback Date.now()）。
  const serverTimeOffsetRef = useRef(0)
  // mount 流程是否完成（getPetState 已返回，无论成败）。
  // 在此之前的 visualState / mood 变化不触发 PUT，避免把初始状态写回服务端覆盖真实值。
  const readyRef = useRef(false)
  const [hydrated, setHydrated] = useState(false)
  // 上次记录的 visualState，用于检测 dragging→其他 这个 DRAG_END 信号。
  const prevVisualStateRef = useRef<PetState['visualState']>(state.visualState)
  // 上次 PUT 时记录的 moodSnapshot.lastUpdated；变化即代表 INTERACTION / DRAG_END 触发 bump。
  const lastSyncedMoodAtRef = useRef(state.moodSnapshot.lastUpdated)
  // debounced PUT 定时器
  const debounceTimerRef = useRef<number | null>(null)
  // 重试定时器
  const retryTimerRef = useRef<number | null>(null)
  // 当前待写入的请求体（连续显著事件合并到这一个 body）
  const pendingBodyRef = useRef<PetStateRequest | null>(null)
  // 当前 body 的重试次数
  const retryCountRef = useRef(0)
  // 上次 keepalive flush 时间（防止 pagehide + beforeunload 在 ms 内重复触发）
  const lastHiddenFlushRef = useRef(0)
  // 防止 readyRef 设为 true 后第一次 effect 把"刚 GET 到的状态变化"误判为显著事件
  const justHydratedRef = useRef(false)

  // 持有最新 state，让 flushPut / schedulePut / flushHidden 用空 deps 也能读到当前值。
  // 避免每次 state 变化都重建这三个 callback（进而让 listeners effect 反复重订阅）。
  // 渲染后立即同步，保证下次 timer/event 触发时拿到的是已提交的 state。
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  })

  const getAlignedNow = useCallback(() => Date.now() + serverTimeOffsetRef.current, [])

  // ============ mount 流程：同步加载本地兜底（before paint，避免默认位置闪烁） ============
  useLayoutEffect(() => {
    const local = loadLocalState()
    if (local) {
      dispatch({ type: 'PERSISTED_STATE_LOADED', state: local })
      // 本地兜底先于后端响应：mood 锚点跟随本地，待 getPetState 回来再仲裁
      lastSyncedMoodAtRef.current = local.moodSnapshot.lastUpdated
      // 首次 visualState 变化不应被显著事件 effect 当成 DRAG_END；记录已 hydrate 的视觉状态
      prevVisualStateRef.current = local.visualState
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ============ mount 流程：异步拉后端锚点（指数退避重试）============
  useEffect(() => {
    let cancelled = false
    let getRetryTimer: number | null = null

    const applyResponse = (resp: PetStateResponse) => {
      if (cancelled) return
      // 用 serverTime 对齐客户端时钟（避免客户端时钟漂移污染衰减基准）
      const clientNow = Date.now()
      serverTimeOffsetRef.current = resp.serverTime - clientNow
      // serverTime 校正后的 lastUpdated：服务端时钟覆盖；客户端用对齐时间作为锚点
      const anchoredSnapshot: MoodSnapshot = {
        value: resp.mood.value,
        lastUpdated: resp.mood.lastUpdated,
      }
      // 用持久化的 visualState / lastInteractionAt 恢复，不再写死 'idle'。
      // 这样重载后 sleeping 计时上下文能延续；fallback 'idle' / serverTime 是防御。
      const broadcast = toBroadcast(
        {
          visualState: resp.visualState,
          position: { x: resp.posX, y: resp.posY },
          moodSnapshot: anchoredSnapshot,
          lastInteractionAt: resp.lastInteractionAt || resp.serverTime,
        },
        resp.serverTime,
      )
      justHydratedRef.current = true
      dispatch({ type: 'PERSISTED_STATE_LOADED', state: broadcast })
      lastSyncedMoodAtRef.current = anchoredSnapshot.lastUpdated
      prevVisualStateRef.current = resp.visualState
      saveLocalState(broadcast)
    }

    // 与 PUT 重试对称：500ms / 1s / 2s，最多 BACKEND_RETRY_MAX 次。
    // 401 不重试，让 UnauthorizedError 冒泡到 AuthProvider（fetchJson 已清 token）。
    // 重试用尽：静默吞掉，UI 用 localStorage 兜底继续运行；下次显著事件触发 PUT 时
    // serverTimeOffset 仍为 0（fallback Date.now()）， PUT 成功后会重新对齐。
    const attemptFetch = (attempt: number) => {
      if (cancelled) return
      getPetState()
        .then((resp) => {
          if (cancelled) return
          applyResponse(resp)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          if (err instanceof UnauthorizedError) return
          // 404 是确定性错误（pet_state 行被外部删除等），重试不会成功；直接放弃，
          // UI 用 localStorage 兜底继续运行。下次显著事件触发 PUT 时会 UPSERT 重建行。
          if (err instanceof HttpError && err.status === 404) return
          if (attempt < BACKEND_RETRY_MAX) {
            const delay = BACKEND_WRITE_DEBOUNCE_MS * Math.pow(2, attempt)
            getRetryTimer = window.setTimeout(() => {
              getRetryTimer = null
              attemptFetch(attempt + 1)
            }, delay)
          }
        })
        .finally(() => {
          if (cancelled) return
          // 第一次 attempt 结束（无论成败）即标 ready：重试期间也允许用户用 localStorage 兜底交互
          readyRef.current = true
          setHydrated(true)
        })
    }

    attemptFetch(0)

    return () => {
      cancelled = true
      if (getRetryTimer !== null) {
        clearTimeout(getRetryTimer)
        getRetryTimer = null
      }
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ============ 显著事件 → debounced PUT ============
  const flushPut = useCallback(async () => {
    const s = stateRef.current
    const body = pendingBodyRef.current
    if (body == null) return
    try {
      const resp = await putPetState(body)
      // 成功 → 重置重试计数；同步本地兜底
      retryCountRef.current = 0
      // 只在 pendingBodyRef 仍指向本次发送的 body 时清空。
      // 飞行中到来的 schedulePut 可能把 pendingBodyRef 替换为更新的 body（含更新位置/心情），
      // 此时不清空——新 body 是另一个未持久化状态，应保留给下一次 flush。
      if (pendingBodyRef.current === body) {
        pendingBodyRef.current = null
      }
      // schedulePut 永远把所有字段都填进 body（无 partial 写入），故 body.posX / posY /
      // moodValue 都非空。resp.visualState / mood / lastInteractionAt 来自服务端落库值，
      // 是真相来源；position 用 body 的（与服务端一致），其余 state 字段作为最后兜底。
      const snapshot = toBroadcast(
        {
          visualState: resp.visualState,
          position: { x: body.posX ?? s.position.x, y: body.posY ?? s.position.y },
          moodSnapshot: { value: resp.mood.value, lastUpdated: resp.mood.lastUpdated },
          lastInteractionAt: resp.lastInteractionAt || s.lastInteractionAt,
        },
        resp.serverTime,
      )
      // serverTime 可能与客户端有偏差，每次成功 PUT 后重新对齐
      serverTimeOffsetRef.current = resp.serverTime - Date.now()
      saveLocalState(snapshot)
      lastSyncedMoodAtRef.current = resp.mood.lastUpdated
    } catch (err: unknown) {
      if (err instanceof UnauthorizedError) {
        // 401 已清 token；不再重试（AuthProvider 会跳登录）
        pendingBodyRef.current = null
        retryCountRef.current = 0
        return
      }
      // 其他错误：指数退避重试
      if (retryCountRef.current < BACKEND_RETRY_MAX) {
        const attempt = retryCountRef.current
        retryCountRef.current += 1
        const delay = BACKEND_WRITE_DEBOUNCE_MS * Math.pow(2, attempt)
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null
          void flushPut()
        }, delay)
      } else {
        // 重试用尽：放弃当前 body；下次显著事件会再尝试
        retryCountRef.current = 0
        pendingBodyRef.current = null
      }
    }
    // 空 deps：state 通过 stateRef 读，ref 变更不触发 callback 重建。
    // flushPut 自引用（重试路径）安全：useCallback 第一次返回的函数引用稳定，
    // 闭包内的 flushPut 指向自身（同一引用），重试时仍调到最新版。
  }, [])

  const schedulePut = useCallback(() => {
    const s = stateRef.current
    // 用当前对齐时间算"当前心情"（computeMood 内部用 lastUpdated 当锚点）
    const alignedNow = Date.now() + serverTimeOffsetRef.current
    const currentMood = computeMood(s.moodSnapshot, alignedNow)
    pendingBodyRef.current = {
      posX: s.position.x,
      posY: s.position.y,
      moodValue: currentMood,
      // 持久化当前 visualState + lastInteractionAt，重载后能恢复 sleeping 计时上下文
      visualState: s.visualState,
      lastInteractionAt: s.lastInteractionAt,
    }
    // 重置重试计数（连续显著事件合并，给一个新的起点）
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    retryCountRef.current = 0
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current)
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null
      void flushPut()
    }, BACKEND_WRITE_DEBOUNCE_MS)
  }, [flushPut])

  // 仍需 state.visualState / state.moodSnapshot.lastUpdated 在 deps 里：
  // 它们的变化正是触发本 effect 的信号源；schedulePut 现在稳定，不会反复重订阅。
  useEffect(() => {
    const prev = prevVisualStateRef.current
    prevVisualStateRef.current = state.visualState

    if (!readyRef.current) return
    // mount→ready 后第一次 effect 是 GET 回来的状态变化（或本来就是初始状态），不算显著事件
    if (justHydratedRef.current) {
      justHydratedRef.current = false
      lastSyncedMoodAtRef.current = state.moodSnapshot.lastUpdated
      return
    }

    const dragEnded = prev === 'dragging' && state.visualState !== 'dragging'
    const moodBumped = state.moodSnapshot.lastUpdated > lastSyncedMoodAtRef.current
    if (!dragEnded && !moodBumped) return

    schedulePut()
  }, [state.visualState, state.moodSnapshot.lastUpdated, schedulePut])

  // ============ 页面隐藏 → keepalive flush ============
  const flushHidden = useCallback(() => {
    if (!readyRef.current) return
    const now = Date.now()
    if (now - lastHiddenFlushRef.current < BACKEND_HIDDEN_FLUSH_MIN_INTERVAL_MS) return
    lastHiddenFlushRef.current = now
    const s = stateRef.current
    const alignedNow = now + serverTimeOffsetRef.current
    const currentMood = computeMood(s.moodSnapshot, alignedNow)
    const body: PetStateRequest = {
      posX: s.position.x,
      posY: s.position.y,
      moodValue: currentMood,
      visualState: s.visualState,
      lastInteractionAt: s.lastInteractionAt,
    }
    // keepalive fetch：fire-and-forget；同时也刷一下本地兜底
    void sendPetStateBeacon(body)
    saveLocalState(
      toBroadcast(
        {
          visualState: s.visualState,
          position: s.position,
          velocity: s.velocity,
          moodSnapshot: s.moodSnapshot,
          lastInteractionAt: s.lastInteractionAt,
        },
        alignedNow,
      ),
    )
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushHidden()
    }
    const onPageHide = () => flushHidden()
    const onBeforeUnload = () => flushHidden()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [flushHidden])

  return { getAlignedNow, hydrated }
}
