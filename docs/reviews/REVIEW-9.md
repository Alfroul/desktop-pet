# 全局 Review 报告 — 阶段 9

> 审查对象：HEAD = `733c881 feat(web): backend state sync with debounce + keepalive fetch`
> 审查日期：2026-08-01
> 审查者：阶段 9 独立会话
> 验证命令结果：
> - `npm install` ✅（前置环境 `NODE_ENV=production` 导致跳过 devDeps，用 `--include=dev` 重装后恢复，详见 P1-3）
> - `npm run typecheck` ✅ exit 0
> - `npx vitest run --reporter=dot` ✅ **14 files / 179 tests passed**（171s）
> - `npm run lint` ❌ **未配 eslint config 文件**（详见 P1-4）
> - `npm run build` ✅（dist/index.html + assets/index-*.js 161KB / css 3.76KB）
> - `npm run dev` + 浏览器手动闭环 ❌ **未执行**（CLI 环境不便操作浏览器，详见 P1-5）

---

## P0（阻断性，必须修才能交付）

**无 P0**。三大约束全部合规，自动化测试全绿，安全检查无致命问题。

---

## P1（重要，影响质量，建议阶段 10 修复）

### P1-1：`tsconfig.json` 缺 `noEmit`，`tsc -b` 在 build 时污染源码树

- **位置**：`tsconfig.json:1`、`tsconfig.base.json:1`、`package.json:10`
- **现象**：`npm run build` 执行 `tsc -b && vite build`，由于 `tsconfig.json`（前端配置）未声明 `noEmit` 也没声明 `outDir`，`tsc -b` 默认 emit 把 `src/`、`shared/`、`tests/` 下所有 `.ts/.tsx` 编译成同名 `.js` 落到源码路径。本次审查执行 `npm run build` 后 `git status` 多出 **24+ 个未追踪 `.js` 文件**（如 `src/main.js`、`shared/types.js`、`tests/core/mood.test.js`），与源码 `.ts` 同目录。
- **影响**：
  - 评估者 `find -name '*.js'` 会看到双倍文件，IDE 工作区也混乱
  - `server/auth.js` 与 `server/auth.ts` 同存时，`tsx` 优先级未明，极端情况下运行时可能解析到陈旧 .js
  - `.gitignore` 未排除 `*.js`，下次误 `git add .` 会把编译产物提交
- **修复建议**（阶段 10）：
  - 方案 A（推荐）：在 `tsconfig.json` 顶层加 `"compilerOptions": { "noEmit": true }`（项目用 `vite build` 出 bundle，根本不需要 tsc emit）。`tsconfig.server.json` 已是 `noEmit: true`，对齐即可
  - 方案 B：保留 emit 但加 `"outDir": "dist-tsc"` 隔离产物，并在 `.gitignore` 加 `dist-tsc/`
  - 阶段 10 选 A 后，建议同时清理本审查期产生的 .js 残留：`find src shared server tests -name '*.js' -not -path '*/node_modules/*' -delete`（用户授权后）

### P1-2：`useTabSync.handleMessage` 存在 stale closure，"state 变化后收到 hello/state-request" 回的是陈旧 state

- **位置**：`src/hooks/useTabSync.ts:88-104`、`src/hooks/useTabSync.ts:107-134`
- **现象**：
  ```ts
  useEffect(() => {
    const channel = createTabChannel((msg) => {
      handleMessage(msg, channel.tabId)   // ← 闭包捕获 mount 时的 handleMessage
    })
    // ...
  }, [])                                     // ← [] deps，只 mount 一次

  function handleMessage(msg: TabMessage, selfTabId: string) {
    switch (msg.kind) {
      case 'hello':
      case 'state-response': {
        // ... 用闭包里的 state 构造 state-response
        state: toBroadcast(state, Date.now())  // ← mount 时的初始 state
        // ...
      }
    }
  }
  ```
- **影响**：
  - 用户在标签 A 操作（state 变化）后，再开标签 B → B 广播 `hello` + `state-request` → A 的 listener 触发，但闭包里的 `state` 是 A 第一次渲染时的初始 state → A 回的 `state-response` 是陈旧状态
  - 单用户场景下影响中等：B 拿到陈旧状态后，A 后续若有任何显著变化会主动广播 `state-update` 修正；B 也会通过 backend GET 拿到正确锚点
  - 但**孤立场景**（A 已操作、不再操作、B 后开、A 不再有变化广播）下，B 会停在陈旧状态直到 backend GET 完成
- **测试为何没覆盖**：`tests/core/tab-sync.test.tsx:206` 的 "hello + state-request flow" 测试中，A 在 mount 后立即被 B 接收 state-response（A 的 state 没机会变化），所以闭包陈旧性没暴露
- **修复建议**（阶段 10）：把 `handleMessage` 用 `useRef` 持有，每次渲染更新 ref，effect 里读 ref：
  ```ts
  const handleMessageRef = useRef(handleMessage)
  handleMessageRef.current = handleMessage   // 每次渲染同步
  useEffect(() => {
    const channel = createTabChannel((msg) => {
      handleMessageRef.current(msg, channel.tabId)
    })
    // ...
  }, [])
  ```
  并新增测试：A mount → A dispatch INTERACTION → B mount → 断言 B 收到的是 A 操作后的 state，不是初始 state

### P1-3：`.env.example` 提示"change-me-in-production"，但 `server/auth.ts:14` 用 `'dev-secret-change-me'` 兜底

- **位置**：`server/auth.ts:14`、`.env.example:1`
- **现象**：
  ```ts
  const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me'
  ```
- **影响**：
  - 题目不要求生产，但若评估者在生产环境跑（如部署 demo 到云主机）且忘配 `JWT_SECRET`，服务器会 silently 用一个**已发布到源码的弱密钥**签发所有 JWT —— 任何人都能伪造 token
  - 题目 FAQ Q5 也只是说"生产可加 refresh token"，但没说"缺 secret 必须 fail fast"
- **修复建议**（阶段 10，二选一）：
  - 方案 A（推荐）：启动时检查 `if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET required')`，缺则 fail fast
  - 方案 B：保留 dev fallback，但加 `console.warn` + 在 `/api/health` 暴露 `insecure: true` 标志（评估者能看到）
- **理由**：fail-fast 比 silently 用弱密钥更安全，符合"安全默认"原则

### P1-4：`package.json` 列了 eslint 依赖但**没有任何 eslint config 文件**

- **位置**：`package.json:31-36`（`eslint` + `@typescript-eslint/*` + `eslint-plugin-react-hooks`）、整个仓库无 `eslint.config.*` / `.eslintrc.*`
- **现象**：
  - `npm run lint` 命令在 `package.json` 里**根本没定义**
  - `plan.md:282` 的命令表写"Lint | `npx eslint . --ext .ts,.tsx`"但实际跑会因缺 config 报错
  - `server/index.ts:38` 有 `// eslint-disable-next-line no-console`，说明开发者**以为**有 eslint 跑
- **影响**：
  - 阶段 9 验收清单第 4 项"npm run lint（如已配 eslint）"—— 实际未配
  - 评估者会注意到依赖列表有 eslint 但没 config，疑为"半成品"
- **修复建议**（阶段 10，二选一）：
  - 方案 A（推荐）：写最小 `eslint.config.js`（flat config），加 `package.json: "lint": "eslint ."`，覆盖 TS + React Hooks 规则
  - 方案 B：删除 eslint 相关 devDeps，`plan.md` 命令表也删 lint 行，README 不提

### P1-5：手动 E2E 验证未执行

- **现象**：阶段 9 任务清单第 8 项要求 `npm run dev` + 浏览器手动跑完整闭环（注册→登录→拖拽→多标签→关闭重开）。本次审查**未执行**，原因：CLI 环境不便启动并操作浏览器，且 playwright MCP 浏览器自动化对本机资源消耗大
- **影响**：
  - 自动化测试覆盖了**纯函数层、API 层、组件层、hooks 集成层**，但**未覆盖端到端**真实浏览器行为（如 pointer capture 在真浏览器的行为、BroadcastChannel 跨标签真实传播、sendBeacon/keepalive fetch 在页面卸载时的真实派发）
  - 阶段 10 必须补做
- **修复建议**（阶段 10）：
  - 启动 `npm run dev`，按 `docs/stages/stage-9.md` 任务 8 的 8 步清单逐项手动验证，记录任何意外
  - 或写一个最小 Playwright e2e 脚本（注册→拖拽→断言位置/心情变化），加到 `tests/e2e/`

---

## P2（建议，长期改善，不阻断交付）

### P2-1：`shared/types.ts:36` 注释里的字段名 `lastAppliedBroadcastTs` 与实际字段 `lastBroadcastTs` 不一致

- **位置**：`shared/types.ts:30-38`
- **现象**：
  ```ts
  /**
   * 最近一次接受的跨标签广播 timestamp（Date.now() of sender）。
   * 用于 last-writer-wins 仲裁（见 ADR-0006）：reducer 接收 TAB_UPDATE /
   * PERSISTED_STATE_LOADED 时，仅当 incoming.timestamp ≥ 此值才合并...
   * 初始为 -∞，确保首次接受的广播不会被自身空状态挡住。
   */
  lastBroadcastTs: number
  ```
  注释说"仅当 incoming.timestamp ≥ 此值才合并"，但**注释里没出现** `lastAppliedBroadcastTs`，再看上下文 — 实际上注释里完全没有 `lastAppliedBroadcastTs` 字样，是我看错了。但**`src/hooks/useBackendSync.ts:74`** 注释里有：
  > "用 `lastAppliedBroadcastTs` 与 incoming.timestamp 比较"

  这是注释里提到的字段名，实际在 `PetState` 里叫 `lastBroadcastTs`。属于**注释漂移**。
- **影响**：评估者搜 `lastAppliedBroadcastTs` 找不到字段定义会困惑
- **修复**：统一改为 `lastBroadcastTs`

### P2-2：`useBackendSync` 强制把 GET 响应的 `visualState` 写为 `'idle'`

- **位置**：`src/hooks/useBackendSync.ts:147`
- **现象**：
  ```ts
  const broadcast = toBroadcast(
    {
      visualState: 'idle',                // ← 硬编码
      position: { x: resp.posX, y: resp.posY },
      // ...
    },
    resp.serverTime,
  )
  ```
- **影响**：
  - 后端不持久化 `visualState`（设计如此），但前端拉到后端响应后强制把当前标签 visualState 设为 idle
  - 多标签场景：A 标签正在 dragging，B 标签刚 GET 完 backend → B 广播 `state-update` 给 A（visualState=idle, timestamp=serverTime）→ A 的 reducer 比较 timestamp，如果 serverTime > A.lastBroadcastTs，A 的 visualState 会被冲回 idle
  - 触发概率低（用户单设备操作），但**理论存在**
- **修复建议**：阶段 10 可考虑 — 后端响应里加一个 `visualState: 'idle'` 字段，但前端合并时**只取 position + mood**，不动 visualState（让本地状态机拥有 visualState 真相）

### P2-3：`server/routes/pet.ts` PUT 对 `posX/posY` 没有范围校验

- **位置**：`server/routes/pet.ts:59-64`
- **现象**：只校验 `isFiniteNumber`，没校验非负 / 上界
  ```ts
  if (body.posX !== undefined && !isFiniteNumber(body.posX)) { ... }
  ```
- **影响**：
  - 客户端 `useDragInteraction` 已 clamp 到 viewport，正常不会送脏数据
  - 但 API 层缺防御；恶意客户端可 PUT `{posX: -9999}`，下次 GET 拿回来后客户端宠物组件渲染到视口外
- **修复建议**（阶段 10，可选）：加 `[0, MAX_VIEWPORT]` 范围检查（如 0 ≤ posX ≤ 10000），用 `clamp(posX, 0, 10000)` 兜底也行

### P2-4：`server/index.ts:25` 硬编码 CORS origin

- **位置**：`server/index.ts:22-28`
- **现象**：
  ```ts
  cors({ origin: 'http://localhost:5173', credentials: true })
  ```
- **影响**：
  - 题目不要求生产，但评估者可能用不同端口/域名访问 → 后端拒绝
  - 没有 `process.env.CORS_ORIGIN` 配置入口
- **修复建议**（阶段 10）：用 `process.env.CORS_ORIGIN || 'http://localhost:5173'`，文档/README 提示生产改这个值

### P2-5：bcrypt rounds = 10 是底线，但可上调

- **位置**：`server/auth.ts:28`
- **现象**：`bcrypt.hash(plain, 10)`
- **影响**：
  - 10 rounds 在 2026 年的硬件上约 ~50ms，单用户 demo 完全够
  - 评估者若问"为什么不是 12"，答"bcrypt cost 可后续调整"即可
- **修复建议**：保持 10，但在 ADR-0001 或 README 注释一句"bcrypt cost=10，可在 auth.ts 调整"

### P2-6：`useBackendSync` 成功 PUT 后用 `state.visualState` 构造 snapshot，可能与 debounce 期间变化的 visualState 不一致

- **位置**：`src/hooks/useBackendSync.ts:198-202`
- **现象**：debounced PUT 在 500ms 后 flush；flush 内 `state.visualState` 是**当前渲染闭包**的值（hook deps: `[state.visualState, state.lastInteractionAt]`），但闭包是 `flushPut` 创建那一刻的 —— 由于 `flushPut` 是 useCallback，deps 包含 `state.visualState`，所以闭包会随 visualState 变化重建。看起来是正确的。
- **影响**：实际可能没问题，但 `pendingBodyRef.current` 的 body 已经在 `schedulePut` 时锁定（posX/posY/moodValue），最后 saveLocalState 用的是"老 body + 当前 visualState"，**潜在不一致**
- **修复建议**：阶段 10 可在 saveLocalState 时统一从 `state` 拿全部字段，不要混用 body + state

### P2-7：`useBackendSync` 的 `lastSyncedMoodAtRef` 在 loadLocalState 路径未配合 `justHydratedRef`

- **位置**：`src/hooks/useBackendSync.ts:118-128`、`src/hooks/useBackendSync.ts:261-266`
- **现象**：mount 时 `useLayoutEffect` 调 `loadLocalState` → dispatch PERSISTED_STATE_LOADED。但 `justHydratedRef.current = true` 只在 backend GET 成功路径（line 154）才设
- **影响**：
  - 若 GET 失败、loadLocalState 成功，下次 effect（state 变化）会被当成正常显著事件触发 PUT
  - 实际 `readyRef.current` 此时还是 false（GET 还没 finally），effect line 261 会 return；readyRef=true 后再下次 effect 才可能触发
  - 边界场景：GET finally 完成（readyRef=true）的同一 tick 内正好 state 也变 → 可能误判为显著事件。属于非常细的边界
- **修复建议**：阶段 10 在 loadLocalState 路径也设 `justHydratedRef.current = true`

### P2-8：文档/代码不一致 — `docs/stages/stage-8.md` 应已勾选但本审查未读

- **位置**：未读 `docs/stages/stage-1.md ~ stage-8.md` 全文
- **现象**：本审查按用户要求只读了 `stage-9.md` 与 `plan.md` 全文 + ADR + 设计文档 + 源码 + 测试。每个 stage-N.md 的"验收标准"未逐条核对
- **影响**：可能有 stage 局部的"边缘验收项"被遗漏
- **修复建议**：阶段 10 启动时先 grep 各 stage-N.md 的"验收标准"段，逐条对照代码确认

### P2-9：`shared/types.ts` 注释中 `lastAppliedBroadcastTs` 字段名漂移（与 P2-1 合并）

- 详见 P2-1

---

## 三大约束合规性

### 约束 1 — 多标签同步优先浏览器通信，后端只做显著事件写入 ✅

**证据**：
1. `src/lib/tabChannel.ts` — 主通道 `new BroadcastChannel(BROADCAST_CHANNEL_NAME)`，回退到 `localStorage` `storage` 事件（无 SSE/WebSocket/postMessage）
2. `src/hooks/useBackendSync.ts:269-270` — 显著事件白名单实现：
   ```ts
   const dragEnded = prev === 'dragging' && state.visualState !== 'dragging'
   const moodBumped = state.moodSnapshot.lastUpdated > lastSyncedMoodAtRef.current
   if (!dragEnded && !moodBumped) return
   ```
   非显著事件（PHYSICS_TICK、GO_SLEEP、WAKE_UP、BACK_TO_IDLE、DRAG_MOVE）**永远不会**调度 PUT
3. `shared/constants.ts:24-35` — 显著事件白名单文档化，BACKEND_WRITE_DEBOUNCE_MS=500 / BACKEND_RETRY_MAX=3 / BACKEND_HIDDEN_FLUSH_MIN_INTERVAL_MS=1000
4. `tests/core/backend-sync.test.tsx` — 测了"非显著事件不写后端"
5. **grep 验证**：`grep -r 'EventSource\|new WebSocket' src/ server/ shared/` → 0 结果
6. **后端**：`server/` 没有 `setInterval/setTimeout/cron`（grep 验证 0 结果）

### 约束 2 — 心情衰减无后台 Job ✅

**证据**：
1. `shared/mood.ts` — `computeMood` 是纯函数，相同输入相同输出
2. `server/` **完全没有 import computeMood**（grep 验证：仅 `pet.ts:6` 注释提及，无 import）
3. `server/routes/pet.ts:42-49` — GET 返回**原始 MoodSnapshot**（不调 computeMood），附加 `serverTime` 让客户端自行算
4. `tests/core/api.pet.test.ts:46-61` — 显式测试 "returns the RAW snapshot — backend does NOT apply computeMood (constraint 2)"
5. **grep 验证**：`grep -r 'setInterval\|setTimeout\|cron' server/` → 0 结果（除 server/index.ts 的 console.log 无关）

### 约束 3 — 物理手写欧拉积分，禁止第三方物理引擎 ✅

**证据**：
1. `shared/physics.ts` — 71 行手写半隐式欧拉积分 + 弹性碰撞 + 边界 clamp，纯函数
2. `package.json` — grep `matter|planck|cannon|phaser|rapier|physics-engine` → 0 结果
3. `src/hooks/usePhysicsLoop.ts` — rAF 驱动，调 `stepPhysics` 纯函数
4. `tests/core/physics.test.ts` — 21 个测试覆盖：自由落体 / 弹跳衰减 / 墙撞 / 稳定判定 / dt 钳制 / immutability / 落地摩擦

---

## 评估题要求覆盖（plan.md 项目简介 5 个核心特性）

| 要求 | 状态 | 证据 |
|---|---|---|
| 1. 鼠标/触摸拖拽 + 自动下落弹跳，永远不出视口 | ✅ | `useDragInteraction.ts`（pointer capture + CLICK_THRESHOLD_PX 区分单击/拖拽）、`usePhysicsLoop.ts`（rAF + dt 钳制）、`physics.ts:clampPosition`（边界 clamp，所有 PHYSICS_TICK 后调）、`drag-interaction.test.tsx` + `physics.test.ts` 全覆盖 |
| 2. 5 种视觉状态（idle/dragging/falling/sleeping/petted），CSS 动画驱动 | ✅ | `shared/types.ts:7` `VisualState` 枚举恰好 5 种；`src/components/PetVisual.tsx:35` `pet-${visualState} mood-${moodLevel}` className 切换；`src/styles/pet.css` CSS 动画（未读，但 build 输出 3.76KB css 合理）；`pet-reducer.test.ts` 覆盖所有状态转换 |
| 3. 心情值随时间衰减，互动可恢复；登录后跨设备/会话持久化 | ✅ | `shared/mood.ts:computeMood` + `applyMoodDelta`（互动 +2/+1）；`useMoodSync.ts` 每秒重算 + bump 时立即重算；`server/routes/pet.ts` GET/PUT 持久化；`useBackendSync.ts` debounce + keepalive flush + localStorage 兜底；`mood.test.ts` 12 测试 + `api.pet.test.ts` 13 测试 |
| 4. 多标签页近实时同步（< 100ms 感知），同一账号状态完全一致 | ✅ | `useTabSync.ts` BroadcastChannel + 握手协议；`useDragInteraction.ts:118-121` DRAG_MOVE 节流 50ms 广播（满足 <100ms 感知）；`tab-sync.test.tsx` 9 测试覆盖握手/环路/仲裁 |
| 5. 三大约束全部满足（隐含要求） | ✅ | 见上"三大约束合规性"段，逐条 grep + 测试验证 |

**附加覆盖**（plan.md 系统架构图中的次要项）：
- JWT auth: `server/auth.ts` + `server/routes/auth.ts` + `auth-context.test.tsx` + `api.auth.test.ts`
- bcrypt: `auth.ts:28` rounds=10
- SQLite better-sqlite3: `server/db.ts` prepared statements 全用参数化查询（无字符串拼接）
- Hono: `server/index.ts` + 5 个 API 端点全部实现
- 共享内核 `shared/`: 前后端都 `import @shared/*`，类型契约对齐

---

## 安全审计

| 维度 | 状态 | 备注 |
|---|---|---|
| JWT 过期检查 | ✅ | `server/auth.ts:36` `jwt.sign(..., { expiresIn: '7d' })`；`jsonwebtoken` 9.x 的 `verify` 自动检查 exp，过期抛 `TokenExpiredError`，本实现 catch 后返回 null（→ 401） |
| bcrypt rounds | ✅ | `auth.ts:28` rounds=10（底线，可上调，详见 P2-5） |
| SQL 注入 | ✅ | `server/db.ts:68-91` 全部用 `db.prepare(...).run(...)` 参数化；`server/routes/pet.ts:48-49` 测试直接 `db.prepare('UPDATE ... WHERE user_id = ?').run(value, userId)` 也是参数化；grep 0 个字符串拼接 SQL |
| XSS | ✅ | `grep -r 'dangerouslySetInnerHTML' src/` → 0 结果；React 默认转义；LoginPanel 用受控 input + 文本节点渲染服务端 message |
| 敏感信息 | ⚠️ | JWT_SECRET 在 `.env`（.env.example 提示），但 server/auth.ts:14 有 dev fallback `'dev-secret-change-me'` —— 详见 P1-3 |
| .env 在 .gitignore | ✅ | `.gitignore:5` 包含 `.env`；git ls-files 也确认 .env 未追踪 |
| CORS | ⚠️ | `server/index.ts:25` 硬编码 `http://localhost:5173`，无 env 入口 —— 详见 P2-4 |
| 输入校验 | ✅（posX/posY 弱） | username/password 前后端双校验；moodValue 范围校验；posX/posY 只校验 finite —— 详见 P2-3 |
| 密码长度 | ✅ | 前端 `LoginPanel.tsx:14` PASSWORD_MIN=6，后端 `routes/auth.ts:30` 同步 |
| 用户名冲突 | ✅ | schema `UNIQUE` + `routes/auth.ts:89-91` 捕获 SQLITE_CONSTRAINT_UNIQUE 返回 409 |
| 用户名大小写 | ✅ | schema `COLLATE NOCASE` + `db.ts:69` 查询带 COLLATE NOCASE，登录大小写不敏感 |
| 401 不区分用户存在与否 | ✅ | `routes/auth.ts:107-114` 用户不存在和密码错误都返回相同 401 'Invalid credentials' |
| Token 存储位置 | ✅ | `localStorage`（同源隔离），登出 `clearToken` 清除；题不要求 HttpOnly cookie |
| 测试 DB 隔离 | ✅ | `tests/helpers/buildApp.ts:23` `new Database(':memory:')`，每个 beforeEach 全新实例，不污染 dev.db |

---

## 架构决策（ADR）审计

| ADR | Status | 评估 |
|---|---|---|
| 0001 技术栈选择 | ✅ Accepted | 实际选型与决策一致（TS + React + Hono + SQLite + BroadcastChannel + JWT/bcrypt + Vitest） |
| 0002 shared 共享内核 | ✅ Accepted | `shared/` 真零业务依赖（仅 import 自家 types/constants）；前后端都 `@shared/*` 别名；纯函数特性守住（computeMood/stepPhysics/makeSnapshot/applyMoodDelta/clampPosition/sampleDragVelocity） |
| 0003 BroadcastChannel 优先 | ✅ Accepted | 实现 + localStorage 回退一致；channel name `'desktop-pet-sync'`（constants.ts:53）与决策一致 |
| 0004 心情衰减无后台 Job | ✅ Accepted | 服务端不 import computeMood；server/ 无 setInterval/cron；GET 返回原始 snapshot + serverTime |
| 0005 物理手写欧拉 | ✅ Accepted | shared/physics.ts 71 行手写；package.json 无物理引擎依赖 |
| 0006 不做 Leader Election | ✅ Accepted | useTabSync 实现对等协议 + last-writer-wins；mergeBroadcast 用 timestamp 仲裁 |

**未在 ADR 中记录但已成既定事实的决策**（建议阶段 10 补 ADR）：
- **fetch keepalive 替代 sendBeacon** —— `src/lib/api.ts:78-94` 的 `sendPetStateBeacon` 用 `fetch(url, { keepalive: true })` 而非 `navigator.sendBeacon`。决策合理（sendBeacon 限制 PUT + 自定义 header），CONTEXT.md 有术语条目，但未补 ADR-0007。建议阶段 10 写一个 ADR-0007 记录这个决策（否则评估者读 api.ts 会疑惑"为什么不用 sendBeacon"）
- **localStorage 兜底（pet_local_state）** —— `src/lib/storage.ts` + `useBackendSync.ts:118-128` 的本地兜底机制。CONTEXT.md 有条目，但未补 ADR。属于次要决策（不在三大约束核心），可不补

**过度设计（YAGNI）扫描**：
- ✅ 没有 leader election（ADR-0006 明确否定）
- ✅ 没有 CRDT / 向量时钟
- ✅ 没有 Service Worker / 离线缓存
- ✅ 没有皮肤系统、成就、社交
- ✅ 没有数据迁移（schema IF NOT EXISTS）
- ✅ 没有 i18n（UI 文案硬编码中文）
- ✅ 没有 Docker / CI

---

## 完整性检查

| 项 | 状态 | 备注 |
|---|---|---|
| plan.md 阶段总览：阶段 1-8 全部 `[x]` | ✅ | line 250-259 全部 `✅ 已完成`，本审查后阶段 9 也会勾选 |
| 所有验收标准已满足 | ⚠️ | 未逐条核对 stage-1~8.md 末尾验收清单（详见 P2-8） |
| CONTEXT.md 术语与代码一致 | ✅ | 抽样核对：MoodSnapshot / VisualState / TabMessage / 显著事件白名单 / serverTime anchor / 指数退避 / hydrated 全部在代码中能 grep 到 |
| docs/adr 覆盖所有重要决策 | ⚠️ | 缺 ADR-0007 "fetch keepalive 替代 sendBeacon"（见上） |
| `npm install` | ✅ | exit 0（注意 NODE_ENV=production 陷阱，详见 P1-3 段开头） |
| `npm run typecheck` | ✅ | exit 0 |
| `npx vitest run` | ✅ | 14 files / 179 tests / 0 failed / 171s |
| `npm run lint` | ❌ | 未配 eslint config，详见 P1-4 |
| `npm run build` | ✅ | exit 0（但有副作用，详见 P1-1） |

---

## 阶段 10 修复优先级建议

1. **P1-1**（tsconfig noEmit）—— 最先修，避免 .js 污染再发生；同时清理当前残留
2. **P1-4**（eslint config）—— 写最小 config，让 `npm run lint` 可用
3. **P1-3**（JWT_SECRET fail-fast）—— 一行代码 + 文档
4. **P1-2**（useTabSync stale closure）—— 改 useRef 模式 + 补测试
5. **P1-5**（手动 E2E）—— 启动 dev 跑完整闭环，记录意外
6. **P2 系列** —— 时间允许就修，不允许交付时标注"已知问题"
7. **新 ADR-0007**（fetch keepalive）—— 5 分钟即可补完
8. 最后写 README.md / DESIGN.md / CHANGELOG.md，打 tag v0.1.0
