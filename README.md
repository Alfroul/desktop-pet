# 网页桌宠（Web Desktop Pet）

> 一个常驻网页右下角的交互式桌宠：可拖拽、会下落弹跳、心情随时间衰减、多标签页实时同步。

Joyy 全栈开发评估题的实现。React 前端 + Hono 后端 + SQLite 持久化，围绕三条硬约束设计：

- **多标签同步**优先使用浏览器同源通信（BroadcastChannel），后端只做最终持久化
- **心情衰减**通过纯函数 + 快照存储实现，永不使用后台 Job
- **物理下落**手写欧拉积分 + 弹性碰撞，禁止第三方物理引擎

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 复制环境变量（必须填 JWT_SECRET，否则服务启动 fail-fast）
cp .env.example .env
# 生成 secret：node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 3. 启动开发服务器（前端 5173 + 后端 3000 同时启动）
npm run dev

# 4. 浏览器访问 http://localhost:5173
# 5. 注册账号 → 看到桌宠 → 拖拽 → 多开标签页验证同步
```

## 测试命令

| 用途 | 命令 |
|---|---|
| 全量回归 | `npm test` 或 `npx vitest run` |
| 仅核心测试 | `npm run test:core` |
| 类型检查 | `npm run typecheck` |
| Lint | `npm run lint` |
| 生产构建 | `npm run build` |

## 多标签同步演示

1. 在浏览器打开 `http://localhost:5173`，注册账号，看到桌宠
2. 把窗口拖到屏幕中间，**拖动**桌宠到不同位置 → 看下落弹跳
3. **复制当前 URL，新开一个标签**（同浏览器同 origin）→ 第二个标签的桌宠位置和心情与第一个**完全一致**
4. 在 A 标签**点击桌宠**（互动提升心情）→ B 标签的心情条**瞬间同步**
5. 关掉 A 标签 → 重新打开（保留 URL，再开一个新标签）→ 状态从后端拉回，与之前一致

预期感知延迟 < 100ms（拖拽时 50ms 节流广播）。

## 技术栈

| 层 | 选型 | 关键理由 |
|---|---|---|
| 语言 | TypeScript 全栈 | 前后端类型契约可共享，杜绝漂移 |
| 前端 | React 18 + Vite | 主流、HMR 快、评估者熟悉 |
| 后端 | Hono on Node.js | 原生 TS、轻量、API 现代 |
| 数据库 | SQLite（better-sqlite3）| 文件型零配置，单用户 demo 足够 |
| 多标签同步 | BroadcastChannel + localStorage 回退 | 浏览器原生、零依赖 |
| 认证 | JWT + bcrypt | 题目要求"登录"但非考察点 |
| 测试 | Vitest + Testing Library | 与 Vite 同构、零配置 |

## 三大约束的实现说明

### 约束 1 — 多标签同步优先浏览器通信，后端只做显著事件写入

- 主通道：`BroadcastChannel('desktop-pet-sync')`；不支持时回退到 `localStorage` 的 `storage` 事件（`src/lib/tabChannel.ts`）
- 协议：4 种消息 `hello` / `state-request` / `state-response` / `state-update`（`shared/types.ts`）；新标签握手后即可拿到在线标签的最新状态
- 后端：仅在**显著事件**触发写入 —— `DRAG_END`、`INTERACTION`、`VISIBILITY_HIDDEN`（`shared/constants.ts` 显著事件白名单）。`PHYSICS_TICK` / `DRAG_MOVE` 等高频事件永不写后端
- 卸载兜底：`fetch keepalive` 替代 `navigator.sendBeacon`（详见 [ADR-0007](docs/adr/0007-fetch-keepalive-替代-sendBeacon.md)）

### 约束 2 — 心情衰减无后台 Job

- 服务端**永不 import** `computeMood`；GET `/api/pet/state` 返回**原始** `MoodSnapshot { value, lastUpdated }` + `serverTime`
- 客户端用同份 `shared/mood.ts:computeMood(snapshot, now)` 纯函数读取时算"当前心情"
- 服务端无 `setInterval` / `setTimeout` / `cron`（grep 验证）
- 时钟漂移通过 `serverTimeOffset` 对齐（每次 GET/PUT 响应都重算）

### 约束 3 — 物理手写欧拉积分，禁止第三方引擎

- `shared/physics.ts:stepPhysics` 半隐式欧拉 + 弹性碰撞 + 边界 clamp，纯函数 71 行
- `package.json` grep `matter|planck|cannon|phaser|rapier` → 0 结果
- rAF 驱动循环，`dt` 钳到 1/30s 防卡顿后能量爆炸（`shared/constants.ts:MAX_DT_SECONDS`）

## 仓库结构

```
desktop-pet/
├── shared/              # 前后端共享纯逻辑内核（mood/physics/types/constants）
├── src/                 # 前端 React 应用
│   ├── components/      # DesktopPet / PetVisual / LoginPanel / MoodBar
│   ├── hooks/           # usePetReducer / useDragInteraction / usePhysicsLoop
│   │                    # useMoodSync / useTabSync / useBackendSync
│   ├── lib/             # api / tabChannel / authClient / viewport / storage
│   ├── context/         # AuthContext
│   └── styles/pet.css
├── server/              # 后端 Hono 应用
│   ├── routes/{auth,pet}.ts
│   ├── auth.ts          # JWT + bcrypt + middleware
│   ├── db.ts            # better-sqlite3
│   ├── schema.sql
│   └── index.ts         # 启动入口
├── tests/core/          # 14 个测试文件 / 182 tests
├── docs/
│   ├── adr/             # 7 个 ADR
│   ├── plans/           # 详细设计（中文）
│   ├── reviews/         # REVIEW-9 + TEST-INVENTORY
│   └── stages/          # 10 个阶段详情
├── plan.md              # 项目宪法
├── CONTEXT.md           # 领域词汇表
├── DESIGN.md            # 1 页提交说明
└── CHANGELOG.md         # 版本变更
```

## 架构图

```
┌─────────────────────────────────────────────────────────────────┐
│                        浏览器（多标签页）                          │
│                                                                 │
│   ┌───────────────────────┐         ┌───────────────────────┐   │
│   │  标签页 A (React App) │         │  标签页 B (React App) │   │
│   │                       │         │                       │   │
│   │  ┌─────────────────┐  │         │  ┌─────────────────┐  │   │
│   │  │  Pet Component  │  │         │  │  Pet Component  │  │   │
│   │  │  (state machine)│  │         │  │  (state machine)│  │   │
│   │  └────────┬────────┘  │         │  └────────┬────────┘  │   │
│   │  ┌────────▼────────┐  │         │  ┌────────▼────────┐  │   │
│   │  │ useTabSync      │◄─┼── BroadcastChannel ──►│ useTabSync     │  │   │
│   │  └────────┬────────┘  │         │  └────────┬────────┘  │   │
│   │  ┌────────▼────────┐  │         │  ┌────────▼────────┐  │   │
│   │  │ useBackendSync  │  │         │  │ useBackendSync  │  │   │
│   │  │ (debounced PUT) │  │         │  │ (debounced PUT) │  │   │
│   │  └────────┬────────┘  │         │  └────────┬────────┘  │   │
│   └───────────┼───────────┘         └───────────┼───────────┘   │
└───────────────┼─────────────────────────────────┼───────────────┘
                │ HTTP (only on significant       │
                │  events: drag end, mood bump,   │
                │  page hide via fetch keepalive) │
                ▼                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│            后端 (Hono on Node.js)                                │
│   POST /api/register  POST /api/login  GET /api/me              │
│   GET /api/pet/state  PUT /api/pet/state                        │
│                                                                 │
│   ┌────────────────────────────────────────────────────────┐    │
│   │  SQLite - users / pet_state                            │    │
│   │  pet_state 只存原始 MoodSnapshot 锚点（约束 2）          │    │
│   └────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────┘
```

## 常见问题 FAQ

**Q1：为什么不用 SharedWorker 做多标签同步？**
A：BroadcastChannel 更简单、调试更容易、覆盖率达 96%+。SharedWorker 在所有标签关闭时销毁，生命周期管理复杂。详见 [ADR-0003](docs/adr/0003-多标签同步用-BroadcastChannel-而非-SharedWorker.md)。

**Q2：心情值怎么不衰减？**
A：检查：(1) `moodSnapshot.lastUpdated` 是否正确写入；(2) 客户端是否用 `serverTime`（对齐后的 `getAlignedNow`）而非裸 `Date.now()` 做基准；(3) `MOOD_DECAY_PER_HOUR` 常量是否被正确 import。

**Q3：拖拽卡顿怎么办？**
A：检查：(1) 是否用了 `transform` 而非 `top/left`；(2) `will-change: transform` 是否加了；(3) BroadcastChannel 是否被节流（拖拽时 50ms 一次而非每帧）。

**Q4：多标签不同步？**
A：检查：(1) BroadcastChannel name 是否一致（`'desktop-pet-sync'`）；(2) origin 是否相同（不同端口不同步）；(3) 是否过滤了自身回声（originTabId）。

**Q5：JWT 过期怎么办？**
A：当前实现：401 → 清 token → 跳登录页。生产环境可加 refresh token，本题不要求。

**Q6：服务启动报"JWT_SECRET required"？**
A：`.env.example` 复制到 `.env` 后必须填 `JWT_SECRET`，server 启动会 fail-fast。生成命令：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`。

## License

MIT
