/**
 * src/hooks/useTabSync.ts — 多标签同步协议（约束 1）
 *
 * 职责：
 *   - mount 时创建 tabChannel，记录本 tab 的 tabId
 *   - mount 时广播 hello + state-request（询问"谁在线，给我最新状态"）
 *   - 处理入站消息：
 *       hello / state-request → 回 state-response(targetTabId = 来访者)
 *       state-response → 检查 targetTabId 是自己，是则 dispatch PERSISTED_STATE_LOADED
 *       state-update → 检查 originTabId 不是自己，是则 dispatch TAB_UPDATE
 *   - 自动监听 state 变化广播 state-update（高频率的拖拽位置由 useDragInteraction
 *     通过 broadcastUpdate 节流 50ms 直接触发，避免 useEffect 被 PHYSICS_TICK 灌满）
 *
 * 环路防御：lastSentFingerprint 记录"上次发出去的状态指纹"。本地 state 因合并远端
 * TAB_UPDATE 而变化时，再广播的 fingerprint 与远端的相同 → 跳过。
 *
 * 不重广播规则（ADR-0006）：reducer 永远不发广播，所有广播决策在本 hook。
 */
import { useCallback, useEffect, useRef } from 'react'
import type { Dispatch } from 'react'
import { createTabChannel, type TabChannel } from '../lib/tabChannel'
import type { PetAction } from './usePetReducer'
import type { PetSnapshotBroadcast, PetState, TabMessage } from '@shared/types'

export interface UseTabSyncArgs {
  state: PetState
  dispatch: Dispatch<PetAction>
}

export interface UseTabSyncResult {
  /** 由 useDragInteraction 在 DRAG_MOVE 期间调用（已节流） */
  broadcastUpdate: (nextState: PetState) => void
}

function toBroadcast(state: PetState, timestamp: number): PetSnapshotBroadcast {
  return {
    visualState: state.visualState,
    position: state.position,
    velocity: state.velocity,
    moodSnapshot: state.moodSnapshot,
    lastInteractionAt: state.lastInteractionAt,
    timestamp,
  }
}

/**
 * 状态指纹：用于"刚合并的远端状态 == 即将广播的状态"判断，跳过冗余广播。
 * 故意不含 timestamp —— 远端 state 已被 reducer 接受意味着 timestamp 较新，
 * 但业务字段一致时无需再向网络回放一遍。
 */
function fingerprint(s: PetState): string {
  return [
    s.visualState,
    s.position.x.toFixed(1),
    s.position.y.toFixed(1),
    s.velocity.vx.toFixed(1),
    s.velocity.vy.toFixed(1),
    s.moodSnapshot.value.toFixed(2),
    s.moodSnapshot.lastUpdated,
    s.lastInteractionAt,
  ].join('|')
}

export function useTabSync({ state, dispatch }: UseTabSyncArgs): UseTabSyncResult {
  const channelRef = useRef<TabChannel | null>(null)
  // 上次发出去的状态指纹；用于过滤"接收远端 → state 变化 → 再广播"的环路
  const lastSentFingerprintRef = useRef<string | null>(null)
  // 首次渲染不广播（mount 时由 hello/state-request 主动握手）
  const firstRenderRef = useRef(true)
  // 标记"下一次 state 变化是由远端消息触发的"——避免 B 收到 A 的广播后又向网络回放一次
  const isApplyingRemoteRef = useRef(false)
  // 最新 handleMessage 的 ref，规避 effect 用空 deps mount 一次导致的 stale closure：
  // 否则 A 的 state 在 mount 后变化，再收到新标签 B 的 hello/state-request 时，
  // 回应的 state-response 用的还是 A mount 时的初始 state。
  const handleMessageRef = useRef<(msg: TabMessage, selfTabId: string) => void>(() => {})

  // 把 toBroadcast / fingerprint 暴露给 broadcastUpdate，避免闭包陈旧
  const broadcastUpdate = useCallback((nextState: PetState) => {
    const channel = channelRef.current
    if (channel == null) return
    const fp = fingerprint(nextState)
    if (fp === lastSentFingerprintRef.current) return
    lastSentFingerprintRef.current = fp
    const msg: TabMessage = {
      kind: 'state-update',
      originTabId: channel.tabId,
      state: toBroadcast(nextState, Date.now()),
    }
    channel.post(msg)
  }, [])

  // mount 时建立通道 + 握手；unmount 时关闭
  useEffect(() => {
    const channel = createTabChannel((msg) => {
      handleMessageRef.current(msg, channel.tabId)
    })
    channelRef.current = channel

    // 握手：通知在线标签 + 请求当前状态
    channel.post({ kind: 'hello', tabId: channel.tabId })
    channel.post({ kind: 'state-request', tabId: channel.tabId })

    return () => {
      channel.close()
      channelRef.current = null
    }
  }, [])

  // 入站消息处理（每次渲染重新创建闭包以捕获最新 state；通过 ref 暴露给 mount-only effect）
  handleMessageRef.current = function handleMessage(msg: TabMessage, selfTabId: string) {
    switch (msg.kind) {
      case 'hello':
      case 'state-request': {
        // 来访者想要状态：用 state-response 直接回应（targetTabId = 来访者）
        const channel = channelRef.current
        if (channel == null) return
        channel.post({
          kind: 'state-response',
          targetTabId: msg.tabId,
          state: toBroadcast(state, Date.now()),
        })
        return
      }
      case 'state-response': {
        if (msg.targetTabId !== selfTabId) return
        isApplyingRemoteRef.current = true
        dispatch({ type: 'PERSISTED_STATE_LOADED', state: msg.state })
        return
      }
      case 'state-update': {
        if (msg.originTabId === selfTabId) return
        isApplyingRemoteRef.current = true
        dispatch({ type: 'TAB_UPDATE', state: msg.state })
        return
      }
    }
  }

  // 自动广播：监听 state 关键字段变化
  //   - 不监听 position/velocity：dragging 期间的位置变化由 useDragInteraction 节流广播
  //   - PHYSICS_TICK 期间 falling 内部位置变化不广播（仅 settled 时 visualState 变化触发一次）
  //   - isApplyingRemoteRef：合并远端 TAB_UPDATE / state-response 引起的 state 变化不再回放
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false
      return
    }
    if (isApplyingRemoteRef.current) {
      isApplyingRemoteRef.current = false
      return
    }
    broadcastUpdate(state)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.visualState, state.moodSnapshot.lastUpdated, state.lastInteractionAt, broadcastUpdate])

  return { broadcastUpdate }
}
