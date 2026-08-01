/**
 * src/lib/storage.ts — localStorage 兜底
 *
 * 用途：当 getPetState() 失败（网络断开、后端宕机）时，提供"上次成功状态"的本地缓存，
 * 保证用户在新会话开始时看到熟悉的位置/心情，而不是默认初始值闪烁。
 *
 * 仅前端使用，不与后端通信。后端恢复后下一次显著事件会正常 PUT 并刷新此缓存。
 *
 * 数据形状复用 PetSnapshotBroadcast：与 BroadcastChannel / useTabSync 的载荷一致，
 * 让 reducer PERSISTED_STATE_LOADED 可以无差别处理（来自后端 / 来自 localStorage）。
 *
 * 写入策略：每次成功 PUT 后立即 saveLocalState；mount 时 loadLocalState 立即同步
 * 应用（在 getPetState 异步返回前），让 UI 不闪。
 */
import type { PetSnapshotBroadcast } from '@shared/types'

const STORAGE_KEY = 'pet_local_state'

export function saveLocalState(state: PetSnapshotBroadcast): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 隐私模式 / 配额满 → 兜底缓存失效，不阻塞主流程
  }
}

export function loadLocalState(): PetSnapshotBroadcast | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PetSnapshotBroadcast
    if (
      typeof parsed !== 'object' ||
      parsed == null ||
      typeof parsed.position?.x !== 'number' ||
      typeof parsed.position?.y !== 'number' ||
      typeof parsed.moodSnapshot?.value !== 'number' ||
      typeof parsed.moodSnapshot?.lastUpdated !== 'number' ||
      typeof parsed.timestamp !== 'number'
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function clearLocalState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}
