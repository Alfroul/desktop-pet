/**
 * tests/core/tab-channel.test.ts — TabChannel 封装测试
 *
 * 验证 BroadcastChannel 路径 + localStorage 回退路径，以及 close 行为。
 *
 * BroadcastChannel mock：vitest/jsdom 默认无 BroadcastChannel，本测试在 beforeEach
 * 中安装一个 in-memory bus（按 name 分组、不回声给发送者）。每个测试后清理。
 *
 * localStorage 回退：mock `globalThis.BroadcastChannel = undefined`，模拟 storage
 * 事件触发（window.dispatchEvent），验证消息能通过回退路径到达对方。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTabChannel } from '../../src/lib/tabChannel'
import type { TabMessage } from '@shared/types'

/**
 * Minimal BroadcastChannel mock：按 name 分组的 in-memory bus，postMessage 不回声
 * 给发送者（与规范一致）。addEventListener 仅支持 'message'。
 */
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
      if (peer === this) continue // 不回声给发送者
      for (const listener of peer.listeners) {
        listener({ data })
      }
    }
  }

  close(): void {
    const bus = MockBroadcastChannel.buses.get(this.name)
    bus?.delete(this)
    this.listeners.clear()
  }

  static reset(): void {
    MockBroadcastChannel.buses.clear()
  }
}

const originalBroadcastChannel = globalThis.BroadcastChannel

describe('tabChannel (BroadcastChannel path)', () => {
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
  })

  it('delivers messages between two channels on the same name', () => {
    const received: TabMessage[] = []
    const _channelA = createTabChannel((msg) => received.push(msg))
    const channelB = createTabChannel(() => {})

    channelB.post({ kind: 'hello', tabId: 'b-id' })

    expect(received).toEqual([{ kind: 'hello', tabId: 'b-id' }])
  })

  it('does not echo back to the sender', () => {
    const ownReceived: TabMessage[] = []
    const channelA = createTabChannel((msg) => ownReceived.push(msg))
    // 单实例下：post 后自己不应收到（BroadcastChannel spec 行为）
    channelA.post({ kind: 'hello', tabId: channelA.tabId })
    expect(ownReceived).toEqual([])
  })

  it('close stops further delivery', () => {
    const received: TabMessage[] = []
    const channelA = createTabChannel((msg) => received.push(msg))
    const channelB = createTabChannel(() => {})

    channelA.close()
    channelB.post({ kind: 'hello', tabId: 'b-id' })

    expect(received).toEqual([])
  })

  it('close is idempotent (safe to call after close)', () => {
    const channel = createTabChannel(() => {})
    expect(() => channel.close()).not.toThrow()
    expect(() => channel.close()).not.toThrow()
  })

  it('tabId is unique across instances (UUID-like)', () => {
    const a = createTabChannel(() => {})
    const b = createTabChannel(() => {})
    const c = createTabChannel(() => {})
    expect(a.tabId).not.toBe(b.tabId)
    expect(b.tabId).not.toBe(c.tabId)
    expect(a.tabId).not.toBe(c.tabId)
    expect(a.tabId.length).toBeGreaterThan(8)
  })

  it('post after close is a no-op (does not throw)', () => {
    const channel = createTabChannel(() => {})
    channel.close()
    expect(() =>
      channel.post({ kind: 'hello', tabId: channel.tabId }),
    ).not.toThrow()
  })
})

describe('tabChannel (localStorage fallback)', () => {
  let storageHandlers: Set<(e: StorageEvent) => void>
  let storageStore: Map<string, string>
  let broadcastChannelSaved: typeof globalThis.BroadcastChannel | undefined

  beforeEach(() => {
    MockBroadcastChannel.reset()
    broadcastChannelSaved = globalThis.BroadcastChannel
    // 删除 BroadcastChannel，强制走 localStorage 回退
    // @ts-expect-error: 故意置 undefined 模拟不支持
    delete globalThis.BroadcastChannel

    storageHandlers = new Set()
    storageStore = new Map()

    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'storage') {
        storageHandlers.add(listener as (e: StorageEvent) => void)
      }
    })
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener) => {
      if (type === 'storage') {
        storageHandlers.delete(listener as (e: StorageEvent) => void)
      }
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string, value: string) => {
      storageStore.set(key, value)
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation((key: string) => {
      storageStore.delete(key)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      value: broadcastChannelSaved,
      writable: true,
      configurable: true,
    })
  })

  /** 模拟另一个标签 post 后本标签收到的 storage 事件 */
  function dispatchStorageEvent(key: string, newValue: string | null): void {
    const event = {
      key,
      newValue,
      oldValue: null,
      storageArea: localStorage,
    } as StorageEvent
    for (const handler of storageHandlers) {
      handler(event)
    }
  }

  it('falls back to localStorage when BroadcastChannel is unavailable', () => {
    const received: TabMessage[] = []
    createTabChannel((msg) => received.push(msg))

    // 模拟另一个标签 post：setItem('pet_broadcast', payload) → 立即 removeItem
    // 触发 storage 事件（jsdom 不会自动派发，需要手动）
    const payload = JSON.stringify({
      msg: { kind: 'hello', tabId: 'remote-tab' },
      t: 12345,
    })
    dispatchStorageEvent('pet_broadcast', payload)

    expect(received).toEqual([{ kind: 'hello', tabId: 'remote-tab' }])
  })

  it('ignores storage events with foreign keys', () => {
    const received: TabMessage[] = []
    createTabChannel((msg) => received.push(msg))

    dispatchStorageEvent('other-key', JSON.stringify({ msg: { kind: 'hello', tabId: 'x' } }))

    expect(received).toEqual([])
  })

  it('ignores malformed JSON in storage payload', () => {
    const received: TabMessage[] = []
    createTabChannel((msg) => received.push(msg))

    dispatchStorageEvent('pet_broadcast', '{not valid json')
    dispatchStorageEvent('pet_broadcast', JSON.stringify({ noMsg: true }))

    expect(received).toEqual([])
  })

  it('post writes then immediately removes the storage key (no residue)', () => {
    const channel = createTabChannel(() => {})
    channel.post({ kind: 'hello', tabId: channel.tabId })

    // setItem + removeItem 应该都被调用（在 setItem 之后立即 removeItem）
    expect(Storage.prototype.setItem).toHaveBeenCalledWith(
      'pet_broadcast',
      expect.any(String),
    )
    expect(Storage.prototype.removeItem).toHaveBeenCalledWith('pet_broadcast')
    // 残留为空（removeItem 已删）
    expect(storageStore.has('pet_broadcast')).toBe(false)
  })

  it('close removes the storage listener', () => {
    const received: TabMessage[] = []
    const channel = createTabChannel((msg) => received.push(msg))
    channel.close()

    const payload = JSON.stringify({ msg: { kind: 'hello', tabId: 'x' }, t: 1 })
    dispatchStorageEvent('pet_broadcast', payload)

    expect(received).toEqual([])
  })
})
