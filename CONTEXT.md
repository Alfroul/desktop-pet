# 领域词汇表 — Desktop Pet

> **用途**：项目内部统一术语。每个 Slice 会话开工前必读，避免不同阶段对同一概念用不同名字。
> **维护规则**：
> - 新增术语直接加到「当前术语」段
> - 术语改名（rename）必须在「术语演进历史」段记录旧名 → 新名 + 触发原因 + 影响文件数
> - 「当前术语」段不允许出现"代码中从未被引用"的死术语（阶段完工自检会 grep 验证）

---

## 当前术语

| 术语 | 全称/缩写 | 定义 | 首次出现 |
|---|---|---|---|
| MoodSnapshot | — | 心情快照 `{ value: number; lastUpdated: number }`。后端**唯一**持久化的心情数据格式，衰减值由前端读取时算出，后端永不算 | Spike |
| VisualState | — | 桌宠视觉状态枚举：`'idle' \| 'dragging' \| 'falling' \| 'sleeping' \| 'petted'`（共 5 种）。CSS 动画和 className 切换基于此字段 | Spike |
| PetState | — | 前端持有的完整宠物状态对象：`{ visualState, position, velocity, moodSnapshot, lastInteractionAt }`。多标签同步与状态机共用的统一形状 | Spike |
| PetPosition | — | `{ x: number; y: number }`，CSS transform 的位移量（px） | Spike |
| PetVelocity | — | `{ vx: number; vy: number }`，px/s。物理积分输入/输出 | Spike |
| TabMessage | — | 多标签通信的 discriminated union，4 个 kind：`hello` / `state-request` / `state-response` / `state-update` | Spike |
| TabId | — | 单个浏览器标签页的唯一字符串标识（uuid 或 timestamp+rand）。`TabMessage` 用它过滤自身回声、定位 `state-response` 接收方 | Spike |
| ServerTime | — | 后端 `Date.now()` 返回的毫秒时间戳。所有 API 响应都附带，客户端用作衰减基准以避免时钟漂移 | Spike（设计）/ 阶段 3（实现） |
| 显著事件 | Significant Event | 触发后端写入的事件白名单，目前为：**drag end / 用户互动提升心情 / page hide**。非显著事件（拖拽中、状态机内部切换）不写后端 | 设计 / 阶段 8 实现 |
| Anchor / 锚点 | lastUpdated Anchor | 后端只存"最后更新的快照"+ 时间戳的存储模式。读取时由 `computeMood(snapshot, now)` 算当前值，避免后台 Job | Spike |
| BroadcastChannel | — | 浏览器原生同源跨标签通信 API。本项目 channel name = `'desktop-pet-sync'`。SSE/WebSocket/SharedWorker 均不采用 | Spike |
| sendBeacon | — | 浏览器在 `pagehide` / `visibilitychange:hidden` 时用于".fire and forget" 网络请求的 API。本项目**未采用** `navigator.sendBeacon`，改用 `fetch keepalive`（理由见 ADR-0007）| 设计 / 阶段 8 实现 |
| PetStateResponse | — | `GET /api/pet/state` 响应体类型：`{ posX, posY, mood: MoodSnapshot, serverTime }` | Spike |
| PetStateRequest | — | `PUT /api/pet/state` 请求体类型：`{ posX, posY, moodValue }`。注意只发 value，不发 lastUpdated（lastUpdated 由服务端时钟覆盖） | Spike |
| PetStatePutResponse | — | `PUT /api/pet/state` 响应体：`{ mood: MoodSnapshot, serverTime }`。客户端拿到后即拥有"真相来源" | Spike |
| PhysicsState | — | 物理积分输入：`{ x, y, vx, vy }`。比 PetState 简化，不含 mood 和 visualState | Spike |
| PhysicsBounds | — | 物理积分输入：`{ w, h, size }`，分别为视口宽高和宠物尺寸（碰撞用） | Spike |
| SETTLE_THRESHOLD | — | 常量（默认 50）。落地后 `|vy|` 小于它即归零并判定 `settled=true`，状态切回 idle | Spike |
| Leader Election | — | 多标签选主协议。**本项目明确不采用**：单用户场景不存在真并发，用 last-writer-wins + 时间戳即可（见 ADR-0006） | Spike（明确否定） |
| SETTLE / settled | — | `stepPhysics` 返回的布尔字段。true 表示物体已停止（速度归零且在地面），调用方据此把 `visualState` 从 `falling` 切回 `idle` | Spike |
| sampleDragVelocity | — | `shared/physics.ts` 的纯函数。从最近 100ms 的指针位置样本（`{x, y, t}[]`）取首尾两点算平均速度（px/s），用于拖拽释放时给 `stepPhysics` 提供初速度。样本不足 2 个返回 `{0, 0}` | 阶段 2 |
| AuthContext / AuthProvider | — | 前端全局认证状态的 React Context。AuthProvider 在 mount 时调 `fetchMe()`，根据结果 setUser；提供 `login` / `register` / `logout`。`useAuth()` 必须在 Provider 内调用 | 阶段 4 |
| LoginPanel | — | 登录/注册表单组件。本地校验（username 1-32、password ≥6）+ 模式切换 + 服务端错误显示，调用 `useAuth()` 的 `login` / `register` | 阶段 4 |
| DesktopPet | — | 桌宠主组件，组合 `usePetReducer` + `PetVisual` + `MoodBar`。1s tick 刷新心情显示，onClick dispatch `INTERACTION`。本阶段不接 backend | 阶段 4 |
| PetVisual | — | 纯视觉 `<button>`：根据 `visualState` / `moodLevel` 切 className（CSS 动画驱动），用 `transform: translate()` 定位。无业务状态 | 阶段 4 |
| MoodBar | — | 心情值显示条，宽度按 `value` 0-100 占比，固定在视口右下角 | 阶段 4 |
| petReducer / usePetReducer | — | 桌宠状态机。`petReducer` 是纯函数（可独立单测），`usePetReducer` 用 `useReducer` 包装并附加两个副作用：30s 无互动 → `GO_SLEEP`，`petted` 1s → `BACK_TO_IDLE` | 阶段 4 |
| PetAction | — | reducer 的 discriminated union，10 个 `type`：`DRAG_START` / `DRAG_MOVE` / `DRAG_END` / `PHYSICS_TICK`（阶段 5 实现，当前 no-op）/ `INTERACTION` / `GO_SLEEP` / `WAKE_UP` / `BACK_TO_IDLE` / `PERSISTED_STATE_LOADED` / `TAB_UPDATE` | 阶段 4 |
| UnauthorizedError | — | `src/lib/api.ts` 的 `fetchJson` 在 401 时清 token 后抛出的标记错误，供上层（AuthProvider 观察到 user=null）路由到登录页 | 阶段 4 |
| useDragInteraction | — | `src/hooks/useDragInteraction.ts` 的拖拽交互 hook。pointerDown 时 `setPointerCapture` 锁定指针；pointerMove 节流 16ms（60fps）dispatch DRAG_MOVE；pointerUp/Cancel 用 `sampleDragVelocity` 算释放速度后 dispatch DRAG_END 或 INTERACTION（单击） | 阶段 5 |
| usePhysicsLoop | — | `src/hooks/usePhysicsLoop.ts` 的 rAF 循环 hook。仅 visualState==='falling' 时启用；每帧 dt 钳制到 MAX_DT_SECONDS 后 dispatch PHYSICS_TICK；第一帧只记时间，第二帧起 dispatch | 阶段 5 |
| pointer capture | Pointer Capture API | 浏览器 PointerEvent API：`element.setPointerCapture(pointerId)` 锁定指针后，即便指针离开视口元素仍能收到 pointermove/pointerup。useDragInteraction 必备 | 阶段 5 |
| position history | — | 拖拽期间最近 100ms 的指针位置样本队列 `{x,y,t}[]`，存在 useDragInteraction 的 ref 中。pointerUp 时传给 `sampleDragVelocity` 算释放速度 | 阶段 5 |
| FLOOR_HIT_VX_FACTOR | — | 常量（默认 0.5）。stepPhysics 落地分支每次接触地面时 `vx *= FLOOR_HIT_VX_FACTOR`，模拟地面摩擦冲量。3 次撞地后 vx 衰减到 12.5%，让"被地面吸住"感强烈 | 阶段 5 |
| useMoodSync | — | `src/hooks/useMoodSync.ts` 的心情显示 hook。输入 moodSnapshot，每秒调 `computeMood` 重算 `currentMood`；moodSnapshot 变化时立即重算（不等 tick）。不写后端、不写 BroadcastChannel（阶段 7-8 才接） | 阶段 6 |
| currentMood | — | **计算值**：`computeMood(moodSnapshot, now)` 在调用时算出的当前心情（0-100）。每秒变化。区别于 `moodSnapshot.value`（**锚点**：写入时的值，永不主动改） | 阶段 6 |
| moodLevel | — | **分级**：基于 `currentMood` 的视觉分级 `'low' \| 'mid' \| 'high'`，阈值 `<30 → low`、`30..70 → mid`、`>70 → high`（在 `useMoodSync` 内部，非 shared 常量）。驱动 PetVisual 的 filter 与 idle bob 速度、MoodBar 的 fill 渐变 | 阶段 6 |
| applyMoodDelta | — | `shared/mood.ts` 纯函数 `applyMoodDelta(snapshot, delta, now)`：先 `computeMood` 拿到当前值再加 delta 后 `makeSnapshot`。reducer 在 INTERACTION(+2) / DRAG_END(+1) 用它写新快照。**关键**：基于 computeMood 后的值（不是 snapshot.value），所以「老快照 + 互动」不会回到 100 | 阶段 6 |
| PetSnapshotBroadcast | — | 多标签广播的状态快照。是 PetState 字段的超集 + `timestamp: number`（发送方 `Date.now()`），用于 last-writer-wins 仲裁。`TabMessage.state` 全部使用此类型 | 阶段 7 |
| lastBroadcastTs | — | `PetState.lastBroadcastTs`：本标签最近一次接受的远端广播 timestamp。`mergeBroadcast` 仅当 `incoming.timestamp ≥ lastBroadcastTs` 才接受 non-mood 字段。初始 `-Infinity`（让首次广播无条件通过）。moodSnapshot 不用此字段，仍按自身 lastUpdated 独立仲裁 | 阶段 7 |
| createTabChannel / TabChannel | — | `src/lib/tabChannel.ts` 的封装。优先 `new BroadcastChannel(BROADCAST_CHANNEL_NAME)`，不支持时回退到 localStorage 'storage' 事件（setItem + 立即 removeItem 触发其他标签）。返回 `{ tabId, post, close }`，tabId 用 `crypto.randomUUID()` 生成 | 阶段 7 |
| useTabSync | — | `src/hooks/useTabSync.ts` 的多标签同步 hook。mount 时发 `hello` + `state-request` 握手；自动监听 state.visualState / moodSnapshot.lastUpdated / lastInteractionAt 变化广播 `state-update`；用 `lastSentFingerprintRef` + `isApplyingRemoteRef` 双层防环路；返回 `broadcastUpdate(state)` 给 useDragInteraction 在拖拽时节流 50ms 调用 | 阶段 7 |
| hello / state-request / state-response / state-update | — | `TabMessage` 的四个 kind。新标签发 hello + state-request 握手；在线标签用 state-response（带 targetTabId 路由）回应；状态变化时主动广播 state-update（带 originTabId 过滤自身回声）。详见 ADR-0003 / 设计 §6 | 阶段 7 |
| origin echo filtering | — | 自身回声过滤：useTabSync 收到 `state-update` 时若 `originTabId === self.tabId` 直接忽略。BroadcastChannel spec 默认不回声给发送者，但此过滤在 storage 回退路径与 protocol 层都提供冗余防御 | 阶段 7 |
| useBackendSync | — | `src/hooks/useBackendSync.ts` 的后端持久化同步 hook。mount 时同步 `loadLocalState`（避免默认位置闪烁）+ 异步 `getPetState`；显著事件触发 debounced PUT；pagehide/visibilitychange:hidden 触发 keepalive flush；PUT 失败指数退避重试。返回 `{ getAlignedNow, hydrated }` | 阶段 8 |
| 显著事件白名单（约束 1）| Significant Event Whitelist | 仅以下事件触发后端写入：**DRAG_END**（visualState 从 dragging 变为其他）/ **INTERACTION**（moodSnapshot.lastUpdated 变化）/ **VISIBILITY_HIDDEN**（pagehide / visibilitychange:hidden / beforeunload）。不在白名单的事件（PHYSICS_TICK、GO_SLEEP、WAKE_UP、BACK_TO_IDLE、DRAG_MOVE）永不写后端 | 阶段 8 |
| serverTime anchor | — | 客户端用作衰减基准的服务端时钟锚点。`getPetState` / `putPetState` 响应都带 `serverTime`，useBackendSync 据此算 `serverTimeOffset = response.serverTime - Date.now()`，后续 `computeMood` 用对齐后的时间避免客户端时钟漂移污染衰减 | 阶段 8 |
| serverTimeOffset | — | `useBackendSync` 维护的 ref：`response.serverTime - Date.now()`。每次 GET/PUT 成功后重新对齐。`getAlignedNow() = Date.now() + serverTimeOffset`，注入到 useMoodSync 替代裸 Date.now() | 阶段 8 |
| getAlignedNow | — | `useBackendSync` 返回的 `() => number`。mount 前 serverTimeOffset=0（fallback 到 Date.now()）；GET 响应后才有意义。DesktopPet 把它传给 useMoodSync 替代默认时钟 | 阶段 8 |
| keepalive flush | — | 页面卸载时的兜底写入：`fetch(url, { method: 'PUT', keepalive: true, ... })`。`navigator.sendBeacon` 限制（只能 POST、Content-Type 受限、无自定义 header）使其不适用于 PUT + Bearer；fetch keepalive 是更现代的方案，浏览器保证页面关闭后请求仍能发出 | 阶段 8 |
| 指数退避重试 | Exponential Backoff | PUT 失败时的重试策略：500ms / 1s / 2s（`BACKEND_WRITE_DEBOUNCE_MS * 2^attempt`）。`BACKEND_RETRY_MAX=3` 表示最多重试 3 次（共 4 次尝试），用尽后放弃当前 body；下次显著事件会再次尝试 | 阶段 8 |
| localStorage 兜底 | pet_local_state | `src/lib/storage.ts` 的 saveLocalState/loadLocalState。GET 失败时（网络断 / 5xx）保证用户在新会话开始看到上次的位置/心情，而不是默认初始值。每次成功 PUT 后同步刷新；mount 时 useLayoutEffect 同步加载（在 getPetState 异步返回前生效） | 阶段 8 |
| hydrated | — | `useBackendSync` 返回的布尔标志。mount 流程完成（getPetState 已 settle）后置 true。DesktopPet 在 hydrated=false 时显示 spinner，避免默认位置短暂闪烁 | 阶段 8 |

---

## 术语演进历史

| 变更日期 | 旧术语 | 新术语 | 原因 | 影响范围 |
|---|---|---|---|---|
| （暂无变更）| | | | |

---

## 关键决策术语对照（→ ADR）

| 决策 | 术语 | ADR |
|---|---|---|
| 用 TypeScript 全栈 + React + Hono + SQLite | （无新术语） | [ADR-0001](docs/adr/0001-技术栈选择.md) |
| `shared/` 目录是前后端共享纯逻辑内核 | Anchor / 纯函数 / MoodSnapshot / PhysicsState | [ADR-0002](docs/adr/0002-shared-目录为前后端共享纯逻辑内核.md) |
| 多标签同步用 BroadcastChannel 而非 SharedWorker | BroadcastChannel / TabMessage / TabId | [ADR-0003](docs/adr/0003-多标签同步用-BroadcastChannel-而非-SharedWorker.md) |
| 心情衰减用纯函数快照而非后台 Job | MoodSnapshot / Anchor / ServerTime | [ADR-0004](docs/adr/0004-心情衰减用纯函数快照而非后台-Job.md) |
| 物理实现手写欧拉积分而非第三方引擎 | PhysicsState / PhysicsBounds / SETTLE_THRESHOLD | [ADR-0005](docs/adr/0005-物理实现手写欧拉积分而非第三方引擎.md) |
| 不做 leader election，采用 last-writer-wins | Leader Election（明确不采用） | [ADR-0006](docs/adr/0006-不做-leader-election-采用-last-writer-wins.md) |
| 用 fetch keepalive 替代 navigator.sendBeacon | keepalive flush / sendBeacon（明确不采用） | [ADR-0007](docs/adr/0007-fetch-keepalive-替代-sendBeacon.md) |
