### 阶段 5：功能 Slice — 拖拽交互 + 物理下落

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-5.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/stages/stage-5.md`、`docs/plans/2026-08-01-desktop-pet-design.md` 第 4 节约束 3（物理）、第 9 节（边界情况：拖拽出视口/指针离开/卡顿跳帧）、测试命令。

**目标**：实现完整拖拽交互（鼠标+触摸）和自由下落+弹跳缓动（约束 3）。完成后桌宠可拖、会下落、撞地反弹、最终稳定在地面，永不出视口。

**前置依赖**：阶段 4 已完成。

**依赖测试**：
- `tests/core/physics.test.ts`（用 stepPhysics）
- `tests/core/pet-reducer.test.ts`（扩展 reducer）

**任务清单**：

#### 1. 完善 reducer 处理拖拽/物理动作

文件：`src/hooks/usePetReducer.ts`

1. 实现 DRAG_START：
   - `visualState: 'dragging'`
   - 更新 `position`、`velocity: { x: 0, y: 0 }`（停止物理运动）
   - 更新 `lastInteractionAt`
2. 实现 DRAG_MOVE：
   - 仅当 `visualState === 'dragging'` 时生效（否则忽略）
   - 更新 `position`（在 reducer 内 clamp 到视口）
   - 速度由外部 hook 算好后通过 DRAG_END 传，不在 DRAG_MOVE 处理
3. 实现 DRAG_END：
   - 接收 `velocity`
   - 若 `velocity` 接近 0：visualState 回 idle（释放后不下落）
   - 否则：`visualState: 'falling'`，写入 `velocity`
4. 实现 PHYSICS_TICK：
   - 仅当 `visualState === 'falling'` 时生效
   - 调 `stepPhysics(currentState, dt, bounds)` 得到新物理状态 + settled
   - 更新 position / velocity
   - 若 `settled === true` → `visualState: 'idle'`，velocity 清零
5. 实现 BACK_TO_IDLE（如阶段 4 未加）：把 visualState 改 idle

#### 2. 拖拽交互 hook

文件：`src/hooks/useDragInteraction.ts`

6. 实现 `useDragInteraction({ dispatch, viewportSize })`：
   - 返回 `{ onPointerDown, onPointerMove, onPointerUp }` 绑定到 PetVisual
7. onPointerDown：
   - `e.currentTarget.setPointerCapture(e.pointerId)`（关键：锁定指针，移出视口仍能收到事件）
   - 记录起始位置 + 起始时间到 ref（用于后续 sampleDragVelocity）
   - dispatch DRAG_START
8. onPointerMove：
   - 若未在拖拽（无 pointer capture）→ 忽略
   - 计算新 position（相对 viewport，clamp 到 bounds）
   - push 到 `positionHistoryRef`（保留最近 100ms 的 `{ x, y, t }`）
   - **节流**：每 16ms（60fps）才 dispatch DRAG_MOVE 一次，避免 reducer 过载
9. onPointerUp / onPointerCancel：
   - 用 `sampleDragVelocity(positionHistoryRef.current, Date.now())` 算速度
   - dispatch DRAG_END { position, velocity }
   - `e.currentTarget.releasePointerCapture(e.pointerId)`
   - 清空 positionHistoryRef
10. **位置计算**：`pointer event` 给的是 clientX/Y，要减去 PET_SIZE/2 才是宠物左上角位置

#### 3. 物理循环 hook

文件：`src/hooks/usePhysicsLoop.ts`

11. 实现 `usePhysicsLoop({ state, dispatch, viewportSize, enabled })`：
    - `enabled = state.visualState === 'falling'`（仅 falling 时跑）
    - 用 `requestAnimationFrame` 循环
    - 记录上一帧时间 `lastTimeRef`
    - 每帧 dt = (now - lastTime) / 1000，**dt 上限 1/30**（防卡顿大跳）
    - dispatch PHYSICS_TICK { dt, bounds }
    - 更新 lastTimeRef
    - 清理：visualState 不再是 falling 时 cancelAnimationFrame
12. **关键**：state 引用变化时 hook 要重新订阅 rAF，但 dt 计算用 ref 不用 state（避免闭包陈旧）

#### 4. 接入 DesktopPet

文件：`src/components/DesktopPet.tsx`

13. 引入 `useDragInteraction` 和 `usePhysicsLoop`
14. PetVisual 绑定 pointer 事件
15. 用 `usePhysicsLoop({ state, dispatch, viewportSize, enabled: state.visualState === 'falling' })`
16. **resize 处理**：监听 window resize，dispatch 一个 RESIZE action（或在 PHYSICS_TICK 内自动 clamp）—— 简化做法：在 reducer 的 PHYSICS_TICK 中调用 clampPosition，自然处理越界
17. **CSS**：更新 `.pet-falling` 类，可加旋转动画让下落更有趣（可选）

#### 5. 测试

文件：`tests/core/pet-reducer.test.ts`（扩展）

18. 追加测试：
    - DRAG_START → visualState: 'dragging'，velocity 清零
    - DRAG_MOVE 在 idle 状态 → 无变化（忽略）
    - DRAG_MOVE 在 dragging 状态 → position 更新（且 clamp 到 bounds）
    - DRAG_END velocity={x:0,y:0} → 回 idle
    - DRAG_END velocity={x:100,y:0} → falling，velocity 写入
    - PHYSICS_TICK 在 idle 状态 → 无变化（忽略）
    - PHYSICS_TICK 在 falling 状态 → 调用 stepPhysics 后状态更新
    - PHYSICS_TICK settled=true → visualState: 'idle'，velocity 清零

文件：`tests/core/drag-interaction.test.tsx`（新文件）

19. 用 React Testing Library + 模拟 pointer events：
    - pointerDown → DRAG_START 已 dispatch（用 spy dispatch）
    - pointerMove（在 capture 后）→ DRAG_MOVE 已 dispatch，position 已更新
    - pointerUp → DRAG_END 已 dispatch
    - 模拟一系列 move 后 pointerUp → velocity 不为零
    - 静止单击（无 move）→ pointerUp → velocity ≈ 0
    - **注意**：jsdom 可能不支持 setPointerCapture，需 mock：`Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { value: () => {} })`

文件：`tests/core/physics-loop.test.ts`（新文件）

20. 用 fake timers + rAF mock：
    - visualState: 'falling' → rAF 已启动
    - visualState: 'idle' → rAF 已取消
    - 多帧后 → dispatch 多次 PHYSICS_TICK，dt 在合理范围
    - dt 钳制：模拟两帧间隔 100ms（远超 33ms）→ 实际 dt = 1/30

#### 6. 完工自检

21. 术语一致性自检：
    - 新增术语 `pointer capture` / `position history` / `dt clamping` → 确认 CONTEXT.md 已记录（如未在则补入）
22. scratch 三选一：本阶段不产生 scratch
23. git commits：
    - `feat(web): drag interaction (pointer events + capture)`
    - `feat(web): physics loop (rAF + dt integration)`

**验收标准**：
- [ ] 鼠标按下桌宠 → 进入 dragging（cursor 变 grabbing，scale 放大）
- [ ] 拖动时桌宠跟随鼠标，且**永不出视口**
- [ ] 拖动中松手 → 进入 falling → 下落 → 落地反弹 1-2 次 → 稳定到 idle
- [ ] 向上抛（拖到高处快速上移松手）→ 上抛到顶 → 落下 → 反弹 → 稳定
- [ ] 向左/右抛 → 撞墙反弹
- [ ] 静止拖动后松手（无速度）→ 直接回 idle，不下落
- [ ] 长时间不操作（>30s）→ sleeping；sleeping 时按下 → 直接 dragging（不经过 idle）
- [ ] **触摸**事件：手机浏览器/触屏笔记本可拖动（如有测试条件）
- [ ] 拖到视口外（如把鼠标快速移出窗口）→ 仍能收到 pointerMove（pointer capture 生效）
- [ ] 视口 resize 时桌宠不会卡在墙外（reducer 自动 clamp）
- [ ] `npx vitest run tests/core/pet-reducer.test.ts` 通过（含新增 case）
- [ ] `npx vitest run tests/core/drag-interaction.test.tsx` 通过
- [ ] `npx vitest run tests/core/physics-loop.test.ts` 通过
- [ ] `npm run test:core` 全部通过
- [ ] `npm run typecheck` 通过
- [ ] 两个 commit 已创建
- [ ] 5 种视觉状态全部实现
