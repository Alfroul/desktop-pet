# ADR 0003: 多标签同步用 BroadcastChannel 而非 SharedWorker

* Status: Accepted
* Date: 2026-08-01

## 背景

约束 1 要求"多标签页近实时同步（< 100ms 感知），优先使用浏览器同源通信"。可选方案：

1. **BroadcastChannel API**（浏览器原生，同源跨标签）
2. **SharedWorker**（共享 Worker，所有标签共用一个实例）
3. **localStorage `storage` 事件**（旧浏览器兼容）
4. **SSE / WebSocket**（需要后端做实时中转）
5. **`window.postMesage`**（需要 `window.opener` 关系）

题目同时要求"后端只做最终持久化，不做实时中转"，所以 4 直接排除。

## 决策

**主通道**：BroadcastChannel，channel name = `'desktop-pet-sync'`（见 `shared/constants.ts`）。

**回退通道**：当 `typeof BroadcastChannel === 'undefined'` 时，退化为监听 `window.addEventListener('storage', ...)` + `localStorage.setItem(name, value)`。现代浏览器覆盖率 > 96%，回退极少触发。

**消息协议**（详见 `shared/types.ts` 的 `TabMessage`）：
```
| { kind: 'hello'; tabId }
| { kind: 'state-request'; tabId }
| { kind: 'state-response'; targetTabId; state }
| { kind: 'state-update'; originTabId; state }
```

**频率分层**：
- 拖拽位置帧（高频）→ BroadcastChannel，节流到 ~50ms（20fps）
- 持久化快照（低频）→ 显著事件时通过 `fetch` PUT 后端
- 兜底（pagehide）→ `sendBeacon`

## 后果

**正面**
- 零依赖、零打包体积、原生 API
- 调试容易：DevTools 的 Application > BroadcastChannel 面板可见
- 同源限制恰好是题目限定（同一浏览器同 origin 的多个标签页）
- 不依赖后端，后端崩溃时同步仍能工作

**负面**
- 跨浏览器（Chrome ↔ Firefox）不同步——但题目限定同一浏览器
- 旧 Safari < 15.4 不支持——回退到 localStorage，体验降级但功能不丢
- 没有 leader 概念，所有标签平等，靠 `lastUpdated` 解决冲突（见 ADR-0006）

## 备选方案

- **SharedWorker**：单点状态更优雅，但生命周期管理（所有标签关闭即销毁）+ 调试复杂度高，对本规模过度设计
- **SSE / WebSocket**：违反约束 1 的精神（"后端只做持久化"），明确否定
- **`postMessage`**：需要 `window.opener` 关系，不适用于独立标签页
- **ServiceWorker**：定位是离线缓存，不是标签间通信，工具不匹配
