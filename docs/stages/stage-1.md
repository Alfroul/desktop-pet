### 阶段 1：架构 Spike

> **独立会话指令**：`阅读 CONTEXT.md（如存在）和 docs/stages/stage-1.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：项目结构（plan.md 的「项目结构」段）、`docs/plans/2026-08-01-desktop-pet-design.md` 第 2-3 节、本文件、测试命令。只需要读阶段 1 的内容。

**目标**：铺设所有层的最小骨架，跑通 hello world，锁定层间接口。**Spike 阶段严禁写业务逻辑**——shared/ 下只写空实现（throw new Error('Not implemented')），业务逻辑留给阶段 2。

**任务清单**：

#### 1. 项目初始化

1. 在仓库根 `git init`（如未初始化），创建 `.gitignore`：
   - `node_modules/`、`dist/`、`dev.db`、`dev.db-journal`、`.env`、`.DS_Store`
2. 创建 `package.json`（root）：
   - `name: "desktop-pet"`、`type: "module"`、`private: true`
   - `scripts`:
     - `dev`: `concurrently "npm:dev:web" "npm:dev:server"`
     - `dev:web`: `vite`
     - `dev:server`: `tsx watch server/index.ts`
     - `build`: `tsc -b && vite build`
     - `test`: `vitest run`
     - `test:core`: `vitest run tests/core`
     - `typecheck`: `tsc --noEmit`
   - `dependencies`: `hono`、`better-sqlite3`、`bcryptjs`、`jsonwebtoken`
   - `devDependencies`: `typescript`、`vite`、`@vitejs/plugin-react`、`react`、`react-dom`、`@types/react`、`@types/react-dom`、`@types/bcryptjs`、`@types/jsonwebtoken`、`@types/better-sqlite3`、`tsx`、`concurrently`、`vitest`、`@testing-library/react`、`@testing-library/jest-dom`、`jsdom`、`eslint`、`@typescript-eslint/eslint-plugin`、`@typescript-eslint/parser`、`eslint-plugin-react-hooks`
3. 创建 `tsconfig.base.json`（共享配置）：
   - `compilerOptions.strict: true`、`target: ES2022`、`module: ESNext`、`moduleResolution: Bundler`、`jsx: react-jsx`
   - `paths`: `@shared/*: ["./shared/*"]`、`@server/*: ["./server/*"]`
4. 创建 `tsconfig.json`（前端）：`extends: ./tsconfig.base.json`，`include: ["src", "shared", "tests"]`
5. 创建 `tsconfig.server.json`（后端）：`extends: ./tsconfig.base.json`，`include: ["server", "shared"]`，`compilerOptions.types: ["node"]`
6. 创建 `vite.config.ts`：
   - `plugins: [react()]`
   - `resolve.alias`: `@shared` → `path.resolve(__dirname, 'shared')`
   - `server.proxy`: `/api` → `http://localhost:3000`
   - `test`: `globals: true`、`environment: 'jsdom'`、`setupFiles: ['./tests/setup.ts']`
7. 创建 `vitest.config.ts`（如 vite.config.ts 已含 test 段则可省）
8. 创建 `index.html`：标准 Vite React 模板，挂载 `<div id="root">`
9. 创建 `.env.example`：`JWT_SECRET=change-me-in-production`、`PORT=3000`、`DATABASE_FILE=dev.db`
10. 创建 `tests/setup.ts`：导入 `@testing-library/jest-dom`
11. 创建 `tests/core/` 和 `tests/scratch/` 目录（各放一个 `.gitkeep`）

#### 2. shared/ 骨架（**严禁业务逻辑**）

12. 创建 `shared/types.ts`：
    - 导出 `MoodSnapshot = { value: number; lastUpdated: number }`
    - 导出 `PetState = { visualState: VisualState; position: { x: number; y: number }; velocity: { x: number; y: number }; moodSnapshot: MoodSnapshot; lastInteractionAt: number }`
    - 导出 `VisualState = 'idle' | 'dragging' | 'falling' | 'sleeping' | 'petted'`
    - 导出 `TabMessage` discriminated union（hello / state-request / state-response / state-update）
    - 导出 API 契约：`PetStateResponse`、`PetStateRequest`
13. 创建 `shared/constants.ts`：
    - 全部常量值定义为 `export const`，但**值可填充**（不是 Spike 重点）
    - `MOOD_DECAY_PER_HOUR = 10`、`MOOD_MIN = 0`、`MOOD_MAX = 100`
    - `GRAVITY = 2000`、`RESTITUTION = 0.5`、`AIR_FRICTION = 0.99`、`SETTLE_THRESHOLD = 50`
    - `DRAG_BROADCAST_INTERVAL_MS = 50`、`BACKEND_WRITE_DEBOUNCE_MS = 500`
    - `PET_SIZE = 80`、`SLEEP_TIMEOUT_MS = 30_000`
    - `BROADCAST_CHANNEL_NAME = 'desktop-pet-sync'`
14. 创建 `shared/mood.ts`：
    - `export function computeMood(snapshot: MoodSnapshot, now: number): number { throw new Error('Not implemented — 阶段 2 实现') }`
    - `export function makeSnapshot(currentValue: number, now: number): MoodSnapshot { throw new Error('Not implemented — 阶段 2 实现') }`
15. 创建 `shared/physics.ts`：
    - 导出 `PhysicsState = { x: number; y: number; vx: number; vy: number }`、`PhysicsBounds = { w: number; h: number; size: number }`
    - `export function stepPhysics(s: PhysicsState, dt: number, bounds: PhysicsBounds): PhysicsState & { settled: boolean } { throw new Error('Not implemented — 阶段 2 实现') }`
    - `export function clampPosition(pos: { x: number; y: number }, bounds: PhysicsBounds): { x: number; y: number } { throw new Error('Not implemented — 阶段 2 实现') }`

#### 3. 后端骨架

16. 创建 `server/index.ts`：
    - 创建 Hono app
    - 添加 CORS 中间件（允许 `http://localhost:5173`）
    - 注册路由（暂为 stub）
    - 启动监听 `process.env.PORT || 3000`
    - 启动时初始化数据库（运行 `schema.sql`）
17. 创建 `server/db.ts`：
    - 用 better-sqlite3 打开 `process.env.DATABASE_FILE || 'dev.db'`
    - 启动时 `exec(schema.sql)`
    - 导出 `db` 实例
18. 创建 `server/schema.sql`：
    - `users` 表（id / username UNIQUE COLLATE NOCASE / password_hash / created_at）
    - `pet_state` 表（user_id PK REFERENCES users / pos_x / pos_y / mood_value / mood_updated_at / updated_at）
    - 都用 `CREATE TABLE IF NOT EXISTS`
19. 创建 `server/auth.ts`：
    - 导出 `hashPassword(plain: string): Promise<string>` → throw new Error('Not implemented — 阶段 3')
    - 导出 `verifyPassword(plain, hash): Promise<boolean>` → throw
    - 导出 `signToken(userId: number, username: string): string` → throw
    - 导出 `verifyToken(token): { userId: number; username: string } | null` → throw
    - 导出 `authMiddleware(c, next)` Hono 中间件骨架（暂不验证，直接 next()）
20. 创建 `server/routes/auth.ts`：
    - 注册路由：`POST /api/register`、`POST /api/login`、`GET /api/me`
    - handler 全部返回 `c.json({ error: 'Not implemented' }, 501)`
21. 创建 `server/routes/pet.ts`：
    - `GET /api/pet/state`、`PUT /api/pet/state`
    - 同上返回 501

#### 4. 前端骨架

22. 创建 `src/main.tsx`：标准 React root，挂载 `<App />`
23. 创建 `src/App.tsx`：
    - 简单的 hello world：`<div>Desktop Pet — 阶段 1 Spike</div>`
    - 加一个 fetch 调用 `/api/me`（验证前后端联通），把 501 响应展示出来
24. 创建 `src/styles/pet.css`：空文件，留作后续

#### 5. 端到端验证 + 骨架测试

25. 编写 `tests/scratch/test-skeleton.scratch.test.ts`：
    - 测试 `npm run dev` 能启动两个 server（用 spawnSync 检查端口）
    - 测试 `GET /api/me` 返回 501（验证路由已注册）
    - 测试 `GET http://localhost:5173/` 返回 200（验证 Vite 起来了）
    - 测试 shared/types.ts 的 type 可被前后端 tsconfig 同时解析（typecheck 通过）
26. **运行**：`npm install && npm run typecheck && npm run dev`，手动打开浏览器验证 hello world

#### 6. 创建 CONTEXT.md

27. 创建根目录 `CONTEXT.md`，按下方模板填写（**至少 15 个术语**）：

    ```markdown
    # 领域词汇表 — Desktop Pet

    ## 当前术语

    | 术语 | 全称/缩写 | 定义 | 首次出现 |
    |---|---|---|---|
    | MoodSnapshot | — | 心情快照 `{value, lastUpdated}`，后端唯一存储格式 | Spike |
    | 显著事件 | Significant Event | 触发后端写入的事件白名单：drag end / interaction / page hide | 阶段 8 |
    | TabMessage | — | 多标签通信的 discriminated union 类型 | Spike |
    | ... | | | |

    ## 术语演进历史

    | 变更日期 | 旧术语 | 新术语 | 原因 | 影响范围 |
    |---|---|---|---|---|
    | （暂无变更）| | | | |
    ```

    必须涵盖：MoodSnapshot、VisualState、PetState、TabMessage、TabId、ServerTime、显著事件、Anchor（锚点）、BroadcastChannel、sendBeacon、PetStateResponse、PetStateRequest、PhysicsState、PhysicsBounds、SETTLE_THRESHOLD、leader election（明确"不采用"）

#### 7. 创建 docs/adr/

28. 创建 `docs/adr/` 目录，写入 6 条 ADR（每条按下方模板）：
    - `0001-技术栈选择.md`
    - `0002-shared-目录为前后端共享纯逻辑内核.md`
    - `0003-多标签同步用-BroadcastChannel-而非-SharedWorker.md`
    - `0004-心情衰减用纯函数快照而非后台-Job.md`
    - `0005-物理实现手写欧拉积分而非第三方引擎.md`
    - `0006-不做-leader-election-采用-last-writer-wins.md`
    
    每条 ADR 格式：
    ```markdown
    # ADR NNNN: 标题
    
    * Status: Accepted
    * Date: 2026-08-01
    
    ## 背景
    
    ## 决策
    
    ## 后果（正面 + 负面）
    
    ## 备选方案
    ```
    
    内容可以引用 `docs/plans/2026-08-01-desktop-pet-design.md` 的对应章节，**不要复制粘贴**，写一两段摘要 + 链接即可。

#### 8. 完工自检 + scratch 三选一

29. 执行术语一致性自检（即使本阶段刚创建 CONTEXT.md）：
    - Grep `shared/`、`server/`、`src/` 检查 CONTEXT.md 列出的术语是否都有出现
    - 任何"死术语"（定义了但代码没用） → 加入「术语演进历史」段并标注 TODO，或从「当前术语」移除
30. 执行 scratch 三选一决策：
    - `tests/scratch/test-skeleton.scratch.test.ts` 是 Spike 骨架验证 → **删**（无长期价值）
    - 删除 `tests/scratch/.gitkeep` 也行，目录保留为空
31. 创建 git commit：`chore: scaffold workspace (vite + hono + tsconfig paths)`
32. 创建 git commit：`docs: add CONTEXT.md and initial ADRs`

**验收标准**：
- [ ] `npm install` 无报错
- [ ] `npm run typecheck` 通过（前后端 TS 均能解析 `@shared/*` 别名）
- [ ] `npm run dev` 启动两个 server，浏览器访问 `http://localhost:5173` 看到 hello world
- [ ] 浏览器开发者工具能看到 `GET /api/me` 返回 501（前后端联通）
- [ ] `CONTEXT.md` 已创建，至少 15 个术语，两段结构完整
- [ ] `docs/adr/` 已创建，6 条 ADR 全部 Status: Accepted
- [ ] `tests/core/` 和 `tests/scratch/` 目录存在
- [ ] `tests/scratch/` 已清理（无骨架验证残留）
- [ ] 第一个 git commit 已创建
