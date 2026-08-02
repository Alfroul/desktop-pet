# CHANGELOG

## Unreleased

v0.1.0 之后的增量改进。核心仍是三大约束 + 评估题要求，未引入新功能。

### Bug fix
- `fix(server): wrap SELECT+UPSERT in transaction to close PUT race` (`9f05a6f`) —
  并发 PUT（keepalive flush 与下一次显著事件撞在一起）的 race window 用事务关闭
- `fix(mood): clamp computeMood upper bound to MOOD_MAX` (`e69113a`) —
  客户端时钟比服务端早时 `computeMood` 输出可能 >MOOD_MAX，导致 PUT 被 400 拒；纯函数加 clamp
- `fix(useBackendSync): PUT race + GET retry` (`8c786d7`) —
  GET 404 不重试（确定性错误）；PUT 重试用尽时清 pendingBody，下次显著事件重新尝试

### Security
- `feat(server): IP-level rate limit on POST /api/login` (`5b0cc61`) —
  每 IP 每分钟 10 次登录尝试，超出 429 + Retry-After；in-memory Map，进程重启清零（demo 可接受）

### Refactor / DX
- `refactor: dedup PETTED_DURATION, drop dead field, centralize magic numbers` (`6394474`) —
  CSS var `--petted-duration-ms` 与 reducer 的 BACK_TO_IDLE timer 共用同一常量；删 `useBackendSync` 里的 dead field
- `feat(server): add hono logger + skip 404 retry on GET pet state` (`c4d347b`) —
  请求级 method/path/status/耗时打印；GET 404 短路退出重试链
- `feat: persist visualState + lastInteractionAt across reloads` (`d01cb31`) —
  GET 响应恢复这两个字段（之前写死 'idle'），重载后 sleeping 计时上下文连续

### Maintenance（本次新增，未提交）
- 合并 `useMoodSync` 两个相同 deps 的 effect 为一个
- 删除死代码 `useViewportSize`（全项目无引用）
- 删除 `server/index.ts` JWT_SECRET 双重检查的死代码（`server/auth.ts` 已 fail-fast），
  并把 auth.ts 的错误信息改友好（含生成命令提示）
- 补 `.app-user` CSS（App.tsx 引用但 pet.css 缺定义）
- `useBackendSync.flushPut` 改用 stateRef pattern，deps 列表 5 字段 → 0；schedulePut/flushHidden 引用稳定
- `storage.ts:loadLocalState` 类型守卫补全（visualState 白名单 / position / velocity / lastInteractionAt）

### 测试统计
- **14 个测试文件 / 190 tests**（v0.1.0 末态 182 + 8 个新增：rate limit 3 + PUT race 1 + mood clamp 1 + GET 404 retry 3 + 1 重命名）
- 全量回归时长：~16s（Node 22 / Windows 11）

---

## v0.1.0 — 2026-08-01

首个交付版本。完整实现评估题要求：注册登录 + 桌宠视觉（5 种状态机）+ 拖拽 + 物理下落 + 心情衰减 + 多标签同步 + 后端持久化，全部满足三条硬约束。

### M1 — MVP

#### 阶段 1：Spike（架构骨架）
- `2417896` chore: scaffold workspace — Vite + Hono + tsconfig paths + 单 package.json
- `417a47f` docs: add CONTEXT.md and initial ADRs — 6 个 ADR（技术栈 / shared 内核 / BroadcastChannel / 心情衰减 / 物理手写 / 不做 leader election）

#### 阶段 2：shared/ 纯逻辑
- `648090c` feat(shared): add mood decay model and types — `computeMood` / `makeSnapshot` / `applyMoodDelta` 纯函数 + `MoodSnapshot` / `PetState` / `TabMessage` 类型契约
- `78e788d` feat(shared): add physics integration — `stepPhysics` 半隐式欧拉 + 弹性碰撞 + 边界 clamp；`sampleDragVelocity` 速度采样；`clampPosition`
- `7cb698f` chore: mark stage 2 as completed

#### 阶段 3：后端
- `c55c7cc` feat(server): sqlite schema and connection — users + pet_state（user_id PK，UPSERT）
- `efd1065` feat(server): register/login with bcrypt + jwt — bcrypt rounds=10、JWT 7d、参数化查询、UNIQUE COLLATE NOCASE
- `b41d4cb` feat(server): pet state GET/PUT with mood snapshot — GET 返回原始 snapshot + serverTime（约束 2 服务端体现）；PUT 用 server Date.now() 覆盖 lastUpdated
- `4b80689` chore: mark stage 3 as completed

#### 阶段 4：前端 auth + 宠物视觉 + 状态机
- `4a10f05` feat(web): login/register UI with token storage — `LoginPanel`（前端校验 + 模式切换 + 服务端错误）+ `authClient`（localStorage）+ `AuthContext`
- `b62d995` feat(web): desktop pet component with state machine — `petReducer`（10 种 PetAction × 5 种 VisualState）+ `DesktopPet` + `PetVisual` + `MoodBar`
- `0aa0545` chore: mark stage 4 as completed

### M2 — 交互

#### 阶段 5：拖拽 + 物理下落
- `e487938` feat(web): drag interaction + physics loop — `useDragInteraction`（pointer capture + 单击/拖拽判定 + 100ms 速度采样）+ `usePhysicsLoop`（rAF + dt 钳到 1/30s）+ `PHYSICS_TICK` action

#### 阶段 6：心情系统接入
- `810cbf3` feat(web): mood system wiring — `useMoodSync`（每秒 tick + bump 立即重算 + `getAlignedNow` 注入）+ 三级 moodLevel 视觉分级 + mood tone CSS

### M3 — 同步

#### 阶段 7：多标签同步
- `2a22147` feat(web): broadcastchannel tab sync protocol — `useTabSync`（hello/state-request/state-response/state-update 四种消息）+ `tabChannel`（BroadcastChannel + localStorage 回退）+ `lastBroadcastTs` 时间戳仲裁 + originTabId 环路抑制

#### 阶段 8：后端状态同步
- `733c881` feat(web): backend state sync with debounce + keepalive fetch — `useBackendSync`（debounced PUT 500ms + 指数退避重试 3 次 + pagehide/visibilitychange fetch keepalive 兜底 + localStorage 启动兜底 + serverTime 对齐）

### M4 — 交付

#### 阶段 9：全局 Review
- 产出 `docs/reviews/REVIEW-9.md`：3 大约束合规性 + 安全审计 + 5 个 P1 + 9 个 P2
- 产出 `docs/reviews/TEST-INVENTORY.md`：14 个 core 测试全部保留

#### 阶段 10：批量修复与收尾

##### P1 修复
- `fba2d4e` fix(build): add noEmit to tsconfig.json + simplify build script — REVIEW-9 P1-1
- `e5153f9` chore(lint): add minimal eslint flat config + lint script — REVIEW-9 P1-4
- `942e980` fix(security): JWT_SECRET fail-fast at module load + boot — REVIEW-9 P1-3
- `5db1b08` fix(useTabSync): close stale-closure bug for state-response handler — REVIEW-9 P1-2

##### P2 选择性修复
- `cff41de` fix: P2 cleanup — comment drift / posX/posY 范围校验 / CORS env

##### 文档
- `a20205e` docs(adr): ADR-0007 fetch keepalive over sendBeacon — 新增第 7 个 ADR
- README.md / DESIGN.md / CHANGELOG.md — 交付三件套

### 测试统计

- **14 个测试文件 / 182 tests**（v0.1.0 末态，含 P1-2 stale-closure 回归 + P2-3 posX/posY 范围）
- 全量回归时长：~30s（现代 Windows 11，Node 22）
- 覆盖层次：纯函数 / reducer / API 集成 / hooks 集成 / UI

### 已知问题（归档 P2，不阻断交付）

详见 REVIEW-9 P2-2 / P2-5 ~ P2-9，最显著的：
- P2-2：`useBackendSync` 把 GET 响应的 `visualState` 硬编码为 `'idle'`，孤立场景下可能与正在 dragging 的标签冲突
- P2-6：`useBackendSync` `saveLocalState` 混用 body + state，潜在不一致
- P2-7：`lastSyncedMoodAtRef` 在 `loadLocalState` 路径未配合 `justHydratedRef`
