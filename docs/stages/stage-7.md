### 阶段 7：功能 Slice — 多标签同步（BroadcastChannel 协议）

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-7.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/stages/stage-7.md`、`docs/plans/2026-08-01-desktop-pet-design.md` 第 4 节约束 1、第 6 节（多标签同步协议）、第 9 节（边界情况）、测试命令。

**目标**：实现多标签页同步（约束 1）。打开两个标签页 → 一个标签拖动 → 另一个标签的桌宠同步移动；一个标签点击 → 另一个标签心情+2 同步。**完全在前端实现**，本阶段不接后端（持久化留给阶段 8）。

**前置依赖**：阶段 6 已完成。

**依赖测试**：
- `tests/core/pet-reducer.test.ts`（用 TAB_UPDATE action）

**任务清单**：

#### 1. TabChannel 封装

文件：`src/lib/tabChannel.ts`

1. 实现 `createTabChannel(onMessage: (msg: TabMessage) => void): { post: (msg: TabMessage) => void; close: () => void }`：
   - 优先用 `new BroadcastChannel(BROADCAST_CHANNEL_NAME)`
   - 不支持时回退到 localStorage 'storage' 事件（写入特殊 key 触发其他标签）
   - 监听 message 事件调 onMessage 回调
2. 生成 tabId：`crypto.randomUUID()`，在模块加载时生成一次（每个标签独立）
3. **回退实现细节**（localStorage 模式）：
   - post 时：`localStorage.setItem('pet_broadcast', JSON.stringify({ msg, t: Date.now() }))`，再立即 `removeItem`（触发其他标签的 storage 事件但不留数据）
   - storage 事件 callback：解析 event.newValue，过滤自己的 tabId
4. close：移除监听 + close BroadcastChannel

#### 2. shared/types.ts 补全 TabMessage

文件：`shared/types.ts`（已存在，扩展）

5. 确认 TabMessage union 完整：
   ```typescript
   export type TabMessage =
     | { kind: 'hello'; tabId: string }
     | { kind: 'state-request'; tabId: string }
     | { kind: 'state-response'; targetTabId: string; state: PetSnapshotBroadcast }
     | { kind: 'state-update'; state: PetSnapshotBroadcast; originTabId: string }
   ```
6. 定义 `PetSnapshotBroadcast = { position: { x, y }; velocity: { x, y }; visualState: VisualState; moodSnapshot: MoodSnapshot; lastInteractionAt: number; timestamp: number }`（带时间戳用于 last-writer-wins）

#### 3. useTabSync hook

文件：`src/hooks/useTabSync.ts`

7. 实现 `useTabSync({ state, dispatch })`：
   - mount 时：创建 tabChannel，记录本 tab 的 tabId
   - mount 时：广播 `hello` + `state-request`（询问"谁在线，给我最新状态"）
   - 监听 message：
     - `hello`：自己在线（对方新加入），主动广播一个 state-update（让对方拿到我的最新状态）—— 简化：和 state-request 处理一样
     - `state-request`：respond 自己的当前状态（用 `state-response`，targetTabId = 源 tabId）
     - `state-response`：检查 targetTabId 是否是自己，是则比较 timestamp，取较新的覆盖（**PERSISTED_STATE_LOADED action**）
     - `state-update`：比较 timestamp（约束 last-writer-wins），更新本地（**TAB_UPDATE action**）
   - **过滤自身回声**：所有 message 检查 originTabId，是自己则忽略
8. **何时主动广播 state-update**：
   - 拖拽中：节流 50ms 一次（DRAG_MOVE 时通过 useDragInteraction 调用 broadcast）
   - 状态变更：DRAG_END、INTERACTION_BUMP、GO_SLEEP、WAKE_UP → 立即广播
   - 心情**不实时**广播（心情衰减是连续的，每个标签自己算；只在 moodSnapshot 锚点变化时广播，比如互动 bump 后）
9. 暴露一个 `broadcastUpdate(state)` 给其他 hook 调用（useDragInteraction 拖拽时）

#### 4. 接入 DesktopPet

文件：`src/components/DesktopPet.tsx`

10. 引入 `useTabSync`
11. 在 useDragInteraction 内部，DRAG_MOVE 时通过 callback 调用 `broadcastUpdate`（节流 50ms）
12. reducer 处理 PERSISTED_STATE_LOADED / TAB_UPDATE：
    - 检查传入的 state.timestamp（或 moodSnapshot.lastUpdated）是否比自己新
    - 是 → 合并
    - 否 → 忽略（避免旧状态覆盖新状态）

#### 5. reducer 时间戳保护

文件：`src/hooks/usePetReducer.ts`

13. 扩展 PERSISTED_STATE_LOADED / TAB_UPDATE：
    - 比较 `state.moodSnapshot.lastUpdated` vs 当前 `state.moodSnapshot.lastUpdated`
    - 比较 position：用 broadcast timestamp（PetSnapshotBroadcast.timestamp）
    - **last-writer-wins**：只接受 timestamp 更新的覆盖
14. **关键**：reducer 永远不"重广播"（避免环路）—— 这是 useTabSync 的职责，reducer 只改 state

#### 6. 测试

文件：`tests/core/tab-channel.test.ts`（新文件）

15. BroadcastChannel mock（vitest 提供 `vi.stubGlobal`）：
    - 创建两个 tabChannel 实例 → 一个 post，另一个 onMessage 收到
    - close 后不再收到
    - localStorage 回退：mock BroadcastChannel 不存在，验证 storage 事件触发
16. tabId 唯一性：每次调用 createTabChannel 生成不同 UUID（同模块实例化时）

文件：`tests/core/tab-sync.test.tsx`（新文件）

17. 用两个独立的 useReducer + useTabSync 实例（同一 channel）：
    - 实例 A 拖动（dispatch DRAG_MOVE + broadcastUpdate）→ 实例 B 收到 state-update → B 的 position 更新
    - 实例 A INTERACTION → B 的 moodSnapshot 也 bump
    - A 广播旧 timestamp → B 忽略（last-writer-wins）
    - A 广播自身回声（originTabId = A 自己）→ A 不响应（过滤）
18. hello + state-request 流程：
    - A 已存在，B 新加入 → B 发 hello/state-request → A 回 state-response → B 接收并 PERSISTED_STATE_LOADED

文件：`tests/core/pet-reducer.test.ts`（扩展）

19. PERSISTED_STATE_LOADED / TAB_UPDATE 时间戳保护：
    - 当前 moodSnapshot.lastUpdated=1000，传入 500 → 不更新
    - 当前 1000，传入 2000 → 更新

#### 7. 完工自检

20. 术语一致性自检：
    - `TabMessage` / `tabId` / `last-writer-wins` / `state-update` / `state-request` → 确认 CONTEXT.md 已记录
21. scratch 三选一：本阶段不产生 scratch
22. git commit：
    - `feat(web): broadcastchannel tab sync protocol`

**验收标准**：
- [ ] 开两个浏览器标签（同账号，同浏览器），都看到桌宠
- [ ] 标签 A 拖动桌宠 → 标签 B 桌宠位置同步（< 100ms 感知）
- [ ] 标签 A 点击桌宠 → 标签 B 心情 +2 同步
- [ ] 标签 A 让桌宠进入 sleeping → 标签 B 也看到 sleeping
- [ ] 标签 B 关闭只剩 A → A 仍正常工作
- [ ] 开第三个标签 C → C 拿到 A/B 中较新的状态（hello/state-request 流程）
- [ ] 自身回声过滤：A 广播后 A 不会"自我响应"
- [ ] last-writer-wins：模拟 A 网络延迟（手动改 timestamp）→ 旧消息不覆盖新状态
- [ ] 旧浏览器不支持 BroadcastChannel → 回退到 localStorage 模式仍能同步
- [ ] `npx vitest run tests/core/tab-channel.test.ts` 通过
- [ ] `npx vitest run tests/core/tab-sync.test.tsx` 通过
- [ ] `npm run test:core` 全部通过
- [ ] `npm run typecheck` 通过
- [ ] 一个 commit 已创建
- [ ] **约束 1 验证**：整个过程后端零参与（开启后端日志，无 /api/pet/state 请求）
