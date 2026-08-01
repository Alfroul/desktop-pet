/**
 * src/lib/tabChannel.ts — BroadcastChannel 封装 + localStorage 回退
 *
 * 职责（约束 1 — 多标签同步优先用浏览器同源通信）：
 *   - 优先用 `new BroadcastChannel(BROADCAST_CHANNEL_NAME)`
 *   - 不支持时回退到 localStorage 'storage' 事件（写入特殊 key 再立即移除）
 *   - 每个标签一个 tabId（crypto.randomUUID()），用于 state-response 路由
 *     和 state-update 自身回声过滤
 *
 * 回退路径细节：
 *   - post：localStorage.setItem(KEY, JSON.stringify({ msg, t })) 后立即 removeItem，
 *     既触发其他标签的 storage 事件，又不留数据残渣
 *   - onMessage：解析 event.newValue，过滤自己的 tabId（storage 事件不在同 tab 触发，
 *     但本封装在 BroadcastChannel 路径也不回声，保持两条路径行为一致）
 *
 * 注意：BroadcastChannel 同 tab post 不会回声（spec 行为），localStorage 同 tab
 * 也不会触发 storage 事件（spec 行为），所以"自身回声过滤"在 useTabSync 层是冗余的
 * 防御 —— 但 originTabId 字段保留以便上层显式过滤。
 */
import { BROADCAST_CHANNEL_NAME } from '@shared/constants'
import type { TabId, TabMessage } from '@shared/types'

const STORAGE_KEY = 'pet_broadcast'

export interface TabChannel {
  /** 本标签的唯一 ID，由 createTabChannel 生成 */
  tabId: TabId
  /** 广播一条消息给其他标签（不回声给自己） */
  post: (msg: TabMessage) => void
  /** 关闭通道，移除监听器 */
  close: () => void
}

interface StoragePayload {
  msg: TabMessage
  t: number
}

function createTabId(): TabId {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // 兜底（极老浏览器，非必须但成本极低）
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * 创建一个标签级通道。onMessage 收到来自其他标签的消息（不回声）。
 * 调用方负责在 unmount 时调 close()。
 */
export function createTabChannel(onMessage: (msg: TabMessage) => void): TabChannel {
  const tabId = createTabId()

  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME)
    const listener = (e: MessageEvent) => {
      if (e.data == null) return
      onMessage(e.data as TabMessage)
    }
    bc.addEventListener('message', listener)
    return {
      tabId,
      post: (msg) => bc.postMessage(msg),
      close: () => {
        bc.removeEventListener('message', listener)
        bc.close()
      },
    }
  }

  // localStorage 回退：post 时写入再立即移除，触发其他标签的 storage 事件
  const storageListener = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || e.newValue == null) return
    let parsed: StoragePayload | null = null
    try {
      parsed = JSON.parse(e.newValue) as StoragePayload
    } catch {
      return
    }
    if (parsed == null || parsed.msg == null) return
    onMessage(parsed.msg)
  }
  window.addEventListener('storage', storageListener)
  return {
    tabId,
    post: (msg) => {
      const payload: StoragePayload = { msg, t: Date.now() }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
        localStorage.removeItem(STORAGE_KEY)
      } catch {
        // localStorage 不可用（隐私模式 / 配额满）—— 多标签同步失效，不阻塞主流程
      }
    },
    close: () => {
      window.removeEventListener('storage', storageListener)
    },
  }
}
