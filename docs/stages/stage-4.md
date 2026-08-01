### 阶段 4：功能 Slice — 前端 auth + 宠物视觉 + 状态机

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-4.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/stages/stage-4.md`、`docs/plans/2026-08-01-desktop-pet-design.md` 第 5 节（状态机）、第 9 节（边界情况）、测试命令。

**目标**：实现登录/注册 UI、桌宠基础视觉与状态机（覆盖 3 个状态：idle/sleeping/petted，dragging 和 falling 留给阶段 5）。用户能完成"注册→登录→看到桌宠→点击互动→长时间不动桌宠睡觉"完整流程。

**前置依赖**：阶段 3 已完成。

**依赖测试**：
- `tests/core/api.auth.test.ts`（本阶段会用 auth API）
- `tests/core/api.pet.test.ts`（本阶段会 GET pet state）

**任务清单**：

#### 1. Auth Context + API client

文件：`src/lib/authClient.ts`

1. 实现 `getToken(): string | null`：从 `localStorage.getItem('pet_token')` 读
2. 实现 `setToken(token: string)`：写 localStorage
3. 实现 `clearToken()`：移除
4. 实现 `register(username, password): Promise<{ token, user }>`：fetch POST `/api/register`，失败抛错
5. 实现 `login(username, password): Promise<{ token, user }>`：fetch POST `/api/login`
6. 实现 `fetchMe(): Promise<{ id, username } | null>`：fetch GET `/api/me` 带 token，401 返回 null

文件：`src/lib/api.ts`

7. 实现 `fetchJson<T>(url, init?): Promise<T>`：自动加 `Authorization` header，401 时清 token + 抛 UnauthorizedError
8. 实现 `UnauthorizedError` class

文件：`src/context/AuthContext.tsx`

9. 创建 `AuthContext = createContext<{ user, login, register, logout, loading }>`
10. 实现 `AuthProvider`：
    - mount 时调 `fetchMe()`，成功则 setUser，失败 clearToken
    - `login(username, password)`：调 authClient.login，setToken，setUser
    - `register`：类似
    - `logout`：clearToken，setUser(null)
11. 实现 `useAuth()` hook：从 context 读，未在 provider 内抛错

#### 2. 登录/注册 UI

文件：`src/components/LoginPanel.tsx`

12. 实现 `LoginPanel` 组件：
    - props: `onSuccess?: (user) => void`
    - 表单：username / password / 模式切换（login ↔ register）
    - 提交时调 `useAuth().login` 或 `register`
    - 错误显示（用户名已存在 / 密码错误 / 网络错误）
    - loading 状态
    - 表单校验（username 1-32 字符，password ≥ 6 字符）

#### 3. App 路由

文件：`src/App.tsx`

13. 重写 `App`：
    - 包 `<AuthProvider>`（最外层）
    - 内部用 `useAuth()`：
      - `loading` → 显示 spinner
      - `user === null` → 显示 `<LoginPanel />`
      - `user !== null` → 显示 `<DesktopPet />`（暂为占位，本阶段不接 backend）
    - 顶部小 header 显示用户名 + 登出按钮

#### 4. 桌宠视觉组件

文件：`src/components/PetVisual.tsx`

14. 实现 `PetVisual` 组件（纯视觉，无状态机逻辑）：
    - props: `{ visualState: VisualState; moodLevel: 'low' | 'mid' | 'high'; position: { x, y } }`
    - 渲染一个 80x80 的 div（用 transform 定位）
    - 根据 `visualState` 加 className：`pet-idle` / `pet-dragging` / `pet-falling` / `pet-sleeping` / `pet-petted`
    - 根据 `moodLevel` 加 className：`mood-low` (蓝) / `mood-mid` (黄) / `mood-high` (橙红)
    - 内部 SVG 或 emoji 占位（如 🐱）
    - 加 `will-change: transform` 提示 GPU 加速
15. 实现 `MoodBar` 组件（显示当前心情值条）：
    - props: `{ value: number }`（0-100）
    - 渲染一个水平 bar，宽度 = `${value}%`

文件：`src/styles/pet.css`

16. 加 CSS 动画（每状态一组）：
    - `.pet-idle`：轻微上下浮动 `@keyframes bob { 0%,100%{translateY(0)} 50%{translateY(-2px)} }` 3s infinite
    - `.pet-dragging`：`transform: scale(1.1)`，cursor: grabbing
    - `.pet-falling`：（暂留，阶段 5 调）
    - `.pet-sleeping`：`opacity: 0.7`，`@keyframes snore { ... }` 慢速呼吸
    - `.pet-petted`：`@keyframes happy { 0%{scale(1)} 50%{scale(1.2)} 100%{scale(1)} }` 1s 一次（执行 1 次后回 idle）
    - 心情色调：`.mood-low { filter: hue-rotate(180deg); }` / `.mood-high { filter: none; }`

#### 5. 状态机 reducer

文件：`src/hooks/usePetReducer.ts`

17. 定义 `PetAction` discriminated union：
    - `{ type: 'DRAG_START'; position }`
    - `{ type: 'DRAG_MOVE'; position; timestamp }`（阶段 5 用，本阶段先定义）
    - `{ type: 'DRAG_END'; position; velocity }`（阶段 5 用）
    - `{ type: 'PHYSICS_TICK'; dt; bounds }`（阶段 5 用）
    - `{ type: 'INTERACTION' }`（点击/抚摸）
    - `{ type: 'GO_SLEEP' }`（30s 无互动）
    - `{ type: 'WAKE_UP' }`（任意互动唤醒）
    - `{ type: 'PERSISTED_STATE_LOADED'; state: Partial<PetState> }`（阶段 8 用）
    - `{ type: 'TAB_UPDATE'; state: Partial<PetState> }`（阶段 7 用）
18. 实现 `petReducer(state: PetState, action: PetAction): PetState`：
    - **本阶段实现**：DRAG_* 和 PHYSICS_TICK 留 throw 或 no-op（阶段 5 实现）；其他都实现
    - INTERACTION：若当前是 sleeping → WAKE_UP；否则 → petted（持续 1s 后回 idle，用 useEffect 处理）
    - GO_SLEEP：visualState 改 sleeping
    - WAKE_UP：visualState 改 idle，更新 lastInteractionAt
    - PERSISTED_STATE_LOADED / TAB_UPDATE：合并状态（用 lastUpdated 取较新的）
19. 实现 `usePetReducer()` hook：
    - 初始化默认状态：`{ visualState: 'idle', position: { x: window.innerWidth - 120, y: window.innerHeight - 120 }, velocity: { x: 0, y: 0 }, moodSnapshot: { value: 100, lastUpdated: Date.now() }, lastInteractionAt: Date.now() }`
    - 用 useReducer 包装
    - **睡眠检测副作用**：useEffect 设置 30s 定时器，超时 dispatch GO_SLEEP；任意 INTERACTION 重置定时器
    - **petted → idle 副作用**：visualState === 'petted' 时设 1s 定时器，超时 dispatch 一个 'BACK_TO_IDLE' action（也要在 reducer 加）

#### 6. DesktopPet 主组件

文件：`src/components/DesktopPet.tsx`

20. 实现 `DesktopPet` 主组件（本阶段简化版）：
    - 内部用 `usePetReducer()`
    - 计算当前 moodLevel：基于 `computeMood(moodSnapshot, Date.now())`（**首次使用 shared/mood.ts 在前端**）
    - 用 setInterval 1s 重渲染（让 mood 实时更新）
    - 渲染 `<PetVisual visualState={...} moodLevel={...} position={...} />`
    - 渲染 `<MoodBar value={currentMood} />`
    - onClick：dispatch INTERACTION（用户点击桌宠）
    - 本阶段不实现 onPointerDown / 拖拽（阶段 5）
21. 显示初始位置（视口右下角，预留 40px 边距）

#### 7. 视口工具

文件：`src/lib/viewport.ts`

22. 实现 `getViewportSize(): { w: number; h: number }`：用 `window.innerWidth` / `innerHeight`
23. 实现 `getPhysicsBounds(): PhysicsBounds`：返回 `{ w, h, size: PET_SIZE }`
24. 实现 `useViewportSize()` hook：监听 resize 事件，返回当前尺寸

#### 8. 测试

文件：`tests/core/pet-reducer.test.ts`

25. Reducer 测试（不渲染组件，直接调 reducer）：
    - INTERACTION（从 idle）→ visualState: 'petted'
    - INTERACTION（从 sleeping）→ visualState: 'idle'（唤醒）
    - GO_SLEEP → visualState: 'sleeping'
    - WAKE_UP → visualState: 'idle'，lastInteractionAt 更新
    - PERSISTED_STATE_LOADED → 合并传入的 partial（取较新的 lastUpdated）
    - TAB_UPDATE → 类似 PERSISTED_STATE_LOADED
    - **本阶段不测 DRAG_* 和 PHYSICS_TICK**（留阶段 5）

文件：`tests/core/auth-context.test.tsx`

26. 用 React Testing Library + MemoryRouter 测试：
    - 未登录 → 渲染 LoginPanel
    - 已登录 → 渲染 DesktopPet
    - login 成功 → 渲染 DesktopPet
    - logout → 渲染 LoginPanel

文件：`tests/core/login-form.test.tsx`

27. LoginPanel 表单测试：
    - 提交空表单 → 显示校验错误
    - 提交合法表单 → 调 register/login（mock fetch）
    - 模式切换按钮文字变化

#### 9. 完工自检

28. 术语一致性自检：
    - `VisualState` / `INTERACTION` / `GO_SLEEP` 是否在 CONTEXT.md？若否补入
29. scratch 三选一：本阶段不产生 scratch 测试
30. git commits：
    - `feat(web): login/register UI with token storage`
    - `feat(web): desktop pet component with state machine`

**验收标准**：
- [ ] 注册 → 登录 → 看到桌宠（在视口右下角，idle 状态有 bob 动画）
- [ ] 点击桌宠 → 切到 petted（1s 后回 idle）
- [ ] 30 秒不操作 → 切到 sleeping
- [ ] sleeping 时点击 → 唤醒到 idle
- [ ] 心情条显示当前 mood（每秒更新）
- [ ] MoodBar 显示心情值随时间缓慢下降（每 6 分钟降 1 点，可手动改 MOOD_DECAY 调试）
- [ ] 登出 → 跳登录页
- [ ] `npx vitest run tests/core/pet-reducer.test.ts` 通过
- [ ] `npx vitest run tests/core/auth-context.test.tsx` 通过
- [ ] `npm run test:core` 全部通过
- [ ] `npm run typecheck` 通过
- [ ] 两个 commit 已创建
- [ ] 5 种视觉状态中的 3 种已实现（idle/sleeping/petted），dragging/falling 在阶段 5 实现
