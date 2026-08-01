### 阶段 8：功能 Slice — 后端状态同步（debounced PUT + sendBeacon）

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-8.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/stages/stage-8.md`、`docs/plans/2026-08-01-desktop-pet-design.md` 第 4 节约束 1（显著事件白名单）、第 7 节（API）、第 9 节（边界情况：网络异常/JWT 过期/页面隐藏）、测试命令。

**目标**：实现前端与后端的最终持久化同步。严格遵守约束 1——**只在显著事件触发后端写入**，绝不在每次拖拽帧或状态变更时打 API。完成后完整闭环：登录→拉初始状态→互动→后台静默保存→刷新页面→状态延续。

**前置依赖**：阶段 7 已完成。

**依赖测试**：
- `tests/core/api.pet.test.ts`（确认 GET/PUT 工作正常）
- `tests/core/tab-sync.test.tsx`（同步动作不能干扰多标签）

**任务清单**：

#### 1. 显著事件白名单定义

文件：`shared/constants.ts`（已存在，扩展）

1. 添加注释明确：
   ```typescript
   /**
    * 显著事件白名单（约束 1 核心）
    * 仅这些事件触发后端写入：
    *   - DRAG_END（位置变更）
    *   - INTERACTION_BUMP（心情变更）
    *   - VISIBILITY_HIDDEN（页面隐藏，sendBeacon 兜底）
    * 不在白名单的事件（如 DRAG_MOVE、PHYSICS_TICK）→ 永不写后端
    */
   ```
2. `BACKEND_WRITE_DEBOUNCE_MS = 500`（已有，去抖窗口）
3. `BACKEND_RETRY_MAX = 3`

#### 2. API client 完善

文件：`src/lib/api.ts`（已存在，扩展）

4. 实现 `getPetState(): Promise<PetStateResponse>`：fetch GET `/api/pet/state`，401 抛 UnauthorizedError
5. 实现 `putPetState(body: PetStateRequest): Promise<PetStateResponse>`：fetch PUT `/api/pet/state`
6. 实现 `sendPetStateBeacon(body: PetStateRequest): boolean`：用 `navigator.sendBeacon('/api/pet/state', ...)` 兜底——但 sendBeacon 只能 POST，需要后端配合或自定义 header
   - **简化方案**：用 `fetch(url, { keepalive: true, method: 'PUT', ... })` 替代 sendBeacon（同样支持页面卸载时不丢）
   - sendBeacon 限制：只能是 POST、Content-Type 受限、无自定义 header
   - fetch keepalive 是更现代的方案，支持任意方法和 header

#### 3. useBackendSync hook

文件：`src/hooks/useBackendSync.ts`

7. 实现 `useBackendSync({ state, dispatch })`：
   - mount 时：调 `getPetState()` → 拿到锚点 → dispatch PERSISTED_STATE_LOADED
   - 失败处理：401 → 清 token 跳登录；网络错误 → 用 localStorage 兜底（上次成功状态），不阻塞 UI
8. **debounced PUT**：
   - 监听 state 变化（用 useEffect 依赖 [state.moodSnapshot.lastUpdated, state.position.x, state.position.y]）
   - 仅当**显著事件**触发时（state.visualState 从 dragging 变 idle / 心情 bump）才打 PUT
   - 用 debounce 500ms（连续多次显著事件合并成一次写入）
   - 写入时 body: `{ posX, posY, moodValue: computeMood(moodSnapshot, Date.now()) }`
9. **重试逻辑**：
   - PUT 失败 → 指数退避（500ms / 1s / 2s）三次后放弃
   - 重试期间不阻塞新互动
   - 用 ref 跟踪"待写入"状态，下次显著事件再尝试
10. **页面卸载兜底**：
    - 监听 `visibilitychange`：document.hidden 时立即触发一次 PUT（用 keepalive fetch）
    - 监听 `pagehide`：同上（双重保险）
    - 监听 `beforeunload`：同上（部分浏览器仍需要）

#### 4. ServerTime 时钟对齐

文件：`src/hooks/useBackendSync.ts`（续）

11. 拿到 `getPetState()` 响应后：
    - 记录 `serverTimeOffset = response.serverTime - Date.now()`
    - 后续前端"当前时间"用 `Date.now() + serverTimeOffset`（避免客户端时钟漂移）
12. 提供 `getAlignedNow(): number` 函数给其他 hook 用
13. 改造 useMoodSync：用 `getAlignedNow()` 替代 `Date.now()`

#### 5. localStorage 兜底

文件：`src/lib/storage.ts`（新文件）

14. 实现 `saveLocalState(state: PetSnapshotBroadcast)`：localStorage 写入 key `pet_local_state`
15. 实现 `loadLocalState(): PetSnapshotBroadcast | null`：读
16. 在 useBackendSync 失败时：mount 先 loadLocalState → PERSISTED_STATE_LOADED → 再尝试 getPetState
17. 每次显著事件成功 PUT 后 → 同步 saveLocalState（保证下次启动有兜底）

#### 6. 接入 DesktopPet

文件：`src/components/DesktopPet.tsx`

18. 引入 `useBackendSync`
19. **顺序**：mount → loadLocalState（同步）→ getPetState（异步）→ tabSync（异步等 state-request 响应）
20. loading 状态：第一次 getPetState 完成前显示 spinner，避免用默认位置短暂闪烁

#### 7. 测试

文件：`tests/core/api-client.test.ts`（新文件）

21. fetch mock 测试：
    - getPetState 成功 → 返回正确数据
    - getPetState 401 → 抛 UnauthorizedError
    - getPetState 网络错误 → 抛普通错误
    - putPetState 成功 → 返回更新后 snapshot
    - sendPetStateBeacon（keepalive fetch）→ mock 验证 fetch 被调用且 keepalive: true

文件：`tests/core/backend-sync.test.tsx`（新文件）

22. useBackendSync 集成测试（mock api module）：
    - mount → 调 getPetState → dispatch PERSISTED_STATE_LOADED
    - mount 时 getPetState 失败 → 用 localStorage 兜底 → 不抛错
    - 显著事件（moodSnapshot 变化）→ 调 putPetState（debounced 500ms）
    - 连续 3 次显著事件 → 只调一次 putPetState（去抖合并）
    - pagehide 事件 → 触发 keepalive PUT
    - visibilitychange → hidden 触发 keepalive PUT
    - 重试：putPetState 第一次失败 → 第二次重试 → 第三次成功 → 不再重试
    - 重试 3 次仍失败 → 放弃，但下次显著事件会再尝试

文件：`tests/core/pet-reducer.test.ts`（扩展）

23. PERSISTED_STATE_LOADED 接受 serverTime 校正：
    - action 内可选用 serverTime 字段，reducer 据此调整 moodSnapshot.lastUpdated（用 serverTime - clientNow + lastUpdated 平移）
    - **简化方案**：不在 reducer 处理，在 useBackendSync 内 mount 后直接 dispatch 带正确 lastUpdated 的 PERSISTED_STATE_LOADED

#### 8. 完工自检

24. 术语一致性自检：
    - `显著事件` / `keepalive fetch` / `serverTimeOffset` / `lastUpdated Anchor` → 确认 CONTEXT.md 已记录
25. scratch 三选一：本阶段不产生 scratch
26. git commit：
    - `feat(web): backend state sync with debounce + keepalive fetch`

**验收标准**：
- [ ] 登录后 1 秒内桌宠出现在上次保存的位置（GET /api/pet/state 拉取锚点）
- [ ] 拖拽中 Network 面板**无任何 API 请求**（约束 1）
- [ ] 拖拽**结束**500ms 后触发一次 PUT（去抖）
- [ ] 连续 3 次拖拽 + 互动 → 短时间内只有 1-2 次 PUT（合并）
- [ ] 关闭标签页 → Network 面板能看到 keepalive PUT（位置保存）
- [ ] 关闭所有标签 → 重新登录 → 桌宠位置和心情恢复
- [ ] 后端断开（停 dev:server）→ 前端仍能互动（localStorage 兜底）→ 重启后端 → 下次写入成功
- [ ] 后端返回 401 → 自动跳登录页
- [ ] **约束 1 验证**：手动改 BACKEND_WRITE_DEBOUNCE_MS=0，连续拖拽 10 秒 → 后端日志应只看到 ≤ 20 次 PUT（不是几百次）
- [ ] `npx vitest run tests/core/api-client.test.ts` 通过
- [ ] `npx vitest run tests/core/backend-sync.test.tsx` 通过
- [ ] `npm run test:core` 全部通过
- [ ] `npm run typecheck` 通过
- [ ] 一个 commit 已创建
- [ ] 完整闭环：注册 → 登录 → 拖拽 → 心情恢复 → 多标签同步 → 关闭 → 重开 → 状态延续
