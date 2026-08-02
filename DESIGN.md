# DESIGN — 网页桌宠

> Joyy 全栈开发评估题 · 1 页设计说明 · 2026-08-01

**目标**：交付一个常驻网页右下角的交互式桌宠：可拖拽、会下落弹跳、心情随时间衰减、多标签页实时同步。三大硬约束决定整体架构。

主要工具：Claude Code（开发 / 调试 / Review 全流程）+ TypeScript 全栈 + React + Hono + SQLite。

---

## 约束 1 — 多标签同步优先浏览器通信

**选择**：`BroadcastChannel` 主通道 + `localStorage` `storage` 事件回退。后端只在显著事件时写入。

**放弃**：
- SharedWorker：单点状态优雅但生命周期管理（全标签关闭即销毁）复杂、调试难
- SSE / WebSocket：违反"后端只做最终持久化"的约束精神
- postMessage：需要 `window.opener` 关系，不适用独立标签

**权衡**：
- 老浏览器（IE / 老 Safari）退化为 `storage` 事件；现代浏览器覆盖率 >96%
- 跨浏览器（Chrome ↔ Firefox）不同步——题目限定"同一浏览器多个标签"，符合需求
- 拖拽帧（高频）节流到 50ms 广播；持久快照（低频）走显著事件
- 卸载时（`pagehide` / `visibilitychange:hidden`）用 `fetch keepalive` 兜底写入（`sendBeacon` 不能 PUT / 不能附 Authorization header，详见 ADR-0007）

**显著事件白名单**：`DRAG_END` / `INTERACTION`（心情 bump） / `VISIBILITY_HIDDEN`。其他事件（`PHYSICS_TICK`、`DRAG_MOVE`、`GO_SLEEP`）永不写后端。

---

## 约束 2 — 心情衰减无后台 Job

**选择**：纯函数 + 锚点快照。后端只存 `{ value, lastUpdated }`，读取时返回**原始** snapshot + `serverTime`；客户端用同份 `shared/mood.ts:computeMood(snapshot, now)` 算当前值。

**放弃**：
- 后台 Cron Job 扫表更新：直接违反约束
- Redis TTL 模拟：仍是后台行为，且引入新组件
- 客户端定时器写回：违反"不允许每次状态变化请求后端"

**权衡**：
- `computeMood` 是纯函数 → 可单测、可复用、可推算任意时刻的心情值；前后端用同一份代码杜绝漂移
- 时钟漂移通过 `serverTime` 字段对齐——所有 API 响应都带 serverTime，客户端维护 `serverTimeOffset`
- 服务端 grep 验证：无 `setInterval` / `setTimeout` / `cron`，无 `computeMood` import

---

## 约束 3 — 物理实现不允许第三方引擎

**选择**：`shared/physics.ts:stepPhysics` 手写半隐式欧拉积分 + 弹性碰撞 + 边界 clamp，纯函数 71 行。

**放弃**：
- matter.js / planck.js：直接违反约束
- CSS transition 模拟下落：无法处理多次弹跳与速度继承
- Web Animations API：控制粒度不够

**权衡**：
- rAF 驱动循环，`dt` 钳到 1/30s 防卡顿后能量爆炸
- 落地后 `|vy| < SETTLE_THRESHOLD` 即归零，状态切回 `idle`
- 拖拽释放时从最近 100ms 的指针位置采样估算速度（`sampleDragVelocity`）
- 参数（GRAVITY=2000, RESTITUTION=0.5, AIR_FRICTION=0.99）集中在 `constants.ts`
- `package.json` grep `matter|planck|cannon|phaser|rapier` → 0 结果

---

## 仓库结构（关键）

- **`shared/`** — 前后端共享纯逻辑内核（mood / physics / constants / types），vite alias + tsconfig paths 同时被两端 `import '@shared/*'`，从根本上消除前后端类型漂移
- **`src/`** — React 前端：组件 + hooks（reducer / 拖拽 / 物理 / 心情 / 标签 / 后端 sync）+ lib
- **`server/`** — Hono 后端：`auth.ts`（JWT + bcrypt）+ `routes/{auth,pet}.ts` + `db.ts`（better-sqlite3）
- **`tests/core/`** — 14 个测试文件 / 190 tests：纯函数层 + reducer 层 + API 集成 + hooks 集成 + UI
- **`docs/adr/`** — 7 个 ADR 记录所有重要决策（含本评估题特别关心的 BroadcastChannel / 心情衰减 / 手写物理 / keepalive flush）
