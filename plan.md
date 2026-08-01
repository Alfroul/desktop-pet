# 网页桌宠（Web Desktop Pet）

> 一个常驻网页右下角的交互式桌宠：可拖拽、会下落弹跳、心情随时间衰减、多标签页实时同步。

## 项目简介

Joyy 全栈开发评估题的实现。交付一个完整的 Web 应用垂直切片（React 前端 + Hono 后端 + SQLite 持久化），重点满足三条硬约束：

- **多标签同步**优先使用浏览器同源通信（BroadcastChannel），后端只做最终持久化
- **心情衰减**通过纯函数 + 快照存储实现，永不使用后台 Job
- **物理下落**手写欧拉积分 + 弹性碰撞，禁止第三方物理引擎

核心特性：
- 鼠标/触摸拖拽 + 自动下落弹跳，永远不出视口
- 5 种视觉状态（idle / dragging / falling / sleeping / petted），CSS 动画驱动
- 心情值随时间衰减，互动可恢复；登录后跨设备/会话持久化
- 多标签页近实时同步（< 100ms 感知），同一账号状态完全一致

> 详细架构设计见 [`docs/plans/2026-08-01-desktop-pet-design.md`](docs/plans/2026-08-01-desktop-pet-design.md)

## 技术选型

| 组件 | 技术方案 | 说明 |
|---|---|---|
| 语言 | **TypeScript 全栈** | 前后端类型契约通过 `shared/` 共享 |
| 前端 | **React 18 + Vite** | 主流、HMR 快 |
| 后端 | **Hono on Node.js** | 原生 TS、轻量、API 现代 |
| 数据库 | **SQLite（better-sqlite3）** | 文件型零配置，单用户 demo 足够 |
| 多标签同步 | **BroadcastChannel + localStorage 回退** | 浏览器原生、零依赖 |
| 认证 | **JWT + bcrypt** | 题目要求登录但非考察点 |
| 测试 | **Vitest** | 与 Vite 同构 |
| 包结构 | **单 package.json + 子目录** | 不引入 workspaces/turborepo |

## 系统架构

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
│   │           │           │         │           │           │   │
│   │  ┌────────▼────────┐  │         │  ┌────────▼────────┐  │   │
│   │  │ useTabSync      │◄─┼── BroadcastChannel ──►│ useTabSync     │  │   │
│   │  │ (Sync Layer)    │  │         │  │ (Sync Layer)    │  │   │
│   │  └────────┬────────┘  │         │  └────────┬────────┘  │   │
│   │           │           │         │           │           │   │
│   │  ┌────────▼────────┐  │         │  ┌────────▼────────┐  │   │
│   │  │ useBackendSync  │  │         │  │ useBackendSync  │  │   │
│   │  │ (debounced PUT) │  │         │  │ (debounced PUT) │  │   │
│   │  └────────┬────────┘  │         │  └────────┬────────┘  │   │
│   └───────────┼───────────┘         └───────────┼───────────┘   │
│               │                                 │               │
└───────────────┼─────────────────────────────────┼───────────────┘
                │ HTTP (only on significant       │
                │  events: drag end, mood change, │
                │  page hide via sendBeacon)      │
                ▼                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│                   后端 (Hono on Node.js)                         │
│                                                                 │
│   POST /api/register    POST /api/login    GET /api/me          │
│   GET /api/pet/state    PUT /api/pet/state                       │
│                                                                 │
│   ┌────────────────────────────────────────────────────────┐    │
│   │  Mood snapshot storage ({ value, lastUpdated })        │    │
│   │  衰减由 shared/mood.ts 的 computeMood() 读取时算        │    │
│   └────────────────────────┬───────────────────────────────┘    │
│                            │                                    │
│                            ▼                                    │
│   ┌────────────────────────────────────────────────────────┐    │
│   │  SQLite (better-sqlite3)                                │    │
│   │  - users(id, username, password_hash, created_at)       │    │
│   │  - pet_state(user_id PK, pos_x, pos_y, mood_value,      │    │
│   │              mood_updated_at, updated_at)                │    │
│   └────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────┘
```

## 项目结构

```
desktop-pet/
├── package.json                # 单一根 package
├── tsconfig.base.json          # 共享 TS 配置
├── tsconfig.json               # 前端引用（含 src/ + shared/）
├── tsconfig.server.json        # 后端引用（含 server/ + shared/）
├── vite.config.ts              # 前端构建 + /api 代理到 localhost:3000
├── vitest.config.ts            # 测试配置
├── index.html                  # Vite 入口
├── README.md                   # 提交时由阶段 10 完善
├── DESIGN.md                   # 1 页提交说明（阶段 10 生成）
├── CHANGELOG.md                # 阶段 10 生成
├── CONTEXT.md                  # 领域词汇表（阶段 1 Spike 产出）
├── plan.md                     # 本文件，项目宪法
├── .gitignore
│
├── shared/                     # 【前后端共享纯逻辑内核】
│   ├── mood.ts                 # computeMood / makeSnapshot 纯函数
│   ├── physics.ts              # stepPhysics 纯函数（重力+弹性+摩擦）
│   ├── constants.ts            # MOOD_DECAY_PER_HOUR / GRAVITY / RESTITUTION 等
│   └── types.ts                # PetState / MoodSnapshot / TabMessage / API 契约
│
├── src/                        # 前端 React 应用
│   ├── main.tsx                # React root
│   ├── App.tsx                 # 路由（登录页 vs 主页）
│   ├── components/
│   │   ├── DesktopPet.tsx      # 主组件，状态机拥有者
│   │   ├── PetVisual.tsx       # 纯视觉（接受 state + mood）
│   │   ├── LoginPanel.tsx      # 登录/注册表单
│   │   └── MoodBar.tsx         # 心情值显示条
│   ├── hooks/
│   │   ├── usePetReducer.ts    # 状态机 reducer
│   │   ├── useDragInteraction.ts # pointer events + 速度采样
│   │   ├── usePhysicsLoop.ts   # rAF + dt + stepPhysics
│   │   ├── useMoodSync.ts      # 心情显示 + 互动恢复
│   │   ├── useTabSync.ts       # BroadcastChannel 协议
│   │   └── useBackendSync.ts   # API client + debounced PUT + sendBeacon
│   ├── lib/
│   │   ├── api.ts              # fetch 封装
│   │   ├── tabChannel.ts       # BroadcastChannel 封装 + storage 回退
│   │   ├── authClient.ts       # JWT 存取
│   │   └── viewport.ts         # 视口尺寸 + clamp 工具
│   ├── context/
│   │   └── AuthContext.tsx     # 全局认证状态
│   └── styles/
│       └── pet.css             # 状态动画 + 心情色调
│
├── server/                     # 后端 Hono 应用
│   ├── index.ts                # 启动入口
│   ├── routes/
│   │   ├── auth.ts             # register / login / me
│   │   └── pet.ts              # pet state GET / PUT
│   ├── db.ts                   # better-sqlite3 封装
│   ├── auth.ts                 # JWT + bcrypt
│   └── schema.sql              # 表结构
│
├── tests/
│   ├── core/                   # 长期保留的核心测试
│   │   ├── mood.test.ts        # 心情衰减单元测试
│   │   ├── physics.test.ts     # 物理积分单元测试
│   │   ├── api.auth.test.ts    # 后端 auth 集成测试
│   │   ├── api.pet.test.ts     # 后端 pet state 集成测试
│   │   ├── pet-reducer.test.ts # 状态机测试
│   │   └── tab-sync.test.ts    # 多标签协议测试（mock BroadcastChannel）
│   └── scratch/                # 临时测试（Spike 骨架验证等）
│
└── docs/
    ├── plans/
    │   └── 2026-08-01-desktop-pet-design.md  # 详细架构设计（已存在）
    ├── adr/                    # 架构决策记录（阶段 1 Spike 产出）
    │   └── 0001-技术栈选择.md
    ├── stages/                 # 阶段详情（10 个文件）
    │   ├── stage-1.md ~ stage-10.md
    ├── reviews/                # Review 阶段产出
    │   ├── REVIEW-9.md
    │   └── TEST-INVENTORY.md
    └── handoff-stage-N-checkpoint.md  # 如触发 Checkpoint
```

## 领域词汇表（CONTEXT.md）

> 由阶段 1 Spike 产出，含「当前术语」和「术语演进历史」两段。每个 Slice 会话开工前必读。
>
> 核心术语预览（完整版见 `CONTEXT.md`）：

| 术语 | 定义 | 首次出现 |
|---|---|---|
| MoodSnapshot | 心情快照，`{ value: number, lastUpdated: number }`，后端只存这个 | Spike |
| 显著事件（Significant Event）| 触发后端写入的事件白名单（拖拽结束、互动、pagehide）| 阶段 8 |
| Tab Protocol | 多标签通信协议（hello / state-request / state-response / state-update 四种消息）| 阶段 7 |
| ServerTime | 后端返回的 `Date.now()`，客户端用作衰减基准避免时钟漂移 | 阶段 3 |
| 视觉状态（VisualState）| 枚举：idle / dragging / falling / sleeping / petted | 阶段 4 |
| lastUpdated Anchor | 后端只存锚点，前端读取时算当前值的模式 | Spike |

## 架构决策记录（docs/adr/）

> 由阶段 1 Spike 创建初始 ADR。后续阶段新增决策时追加。
>
> 编号规则：`NNNN-简短标题.md`

预录 ADR 清单（阶段 1 Spike 全部创建）：
- `0001-技术栈选择.md` — TypeScript 全栈 + React + Hono + SQLite
- `0002-shared-目录为前后端共享纯逻辑内核.md`
- `0003-多标签同步用-BroadcastChannel-而非-SharedWorker.md`
- `0004-心情衰减用纯函数快照而非后台-Job.md`
- `0005-物理实现手写欧拉积分而非第三方引擎.md`
- `0006-不做-leader-election-采用-last-writer-wins.md`
- `0007-fetch-keepalive-替代-sendBeacon.md` — 阶段 10 补：keepalive flush 兜底卸载写入的决策

---

## 开发阶段计划

> **执行方式**：每个阶段在独立的 Claude Code 对话框中完成。完成后在下方「阶段总览」表中将本阶段标记为 `[x]`（**唯一勾选点**），然后开启下一个阶段的对话框。
>
> **阶段详情**：每个阶段的完整任务清单、验收标准存放在 `docs/stages/stage-N.md`。
>
> **每个会话的强制规则**（无需额外文档，本段即为完整执行手册）：

### 开工前必做

1. **一次性读完所有依赖文档，再开始任何工具调用**（关键）：
   - 读 `CONTEXT.md`（领域词汇表）— 确保使用项目统一术语
   - 读 `docs/stages/stage-N.md`（当前阶段的完整任务清单）
   - 如存在 `docs/handoff-stage-N-checkpoint.md`，必须先读 Checkpoint，从中断点继续
   - 读 `docs/plans/2026-08-01-desktop-pet-design.md` 相关章节（如有需要）
   - **理由**：1M 上下文存在 mid-context 注意力衰减，文档必须占据上下文最前段
2. 确认 `plan.md` 中前置依赖阶段已 `[x]`，未完成则拒绝开始
3. 回归验证（分档）：
   - **全量回归 summary**：`npx vitest run --reporter=dot`（只看 pass/fail 数字）
   - **依赖测试详情**：`stage-N.md` 顶部「依赖测试」字段声明的测试（看完整输出）
   - **前一阶段新增测试详情**：验证前一阶段质量
4. 如前置阶段有遗留问题或测试失败 → 先修复，不带着坏基础继续

### 执行中

5. 一会话一个完整单元（阶段或子阶段），完成后立即停止，绝不允许自动继续下一阶段
6. 上下文快满时 → 触发 Checkpoint 机制（见 `docs/stages/stage-N.md` 引用），禁止硬撑
7. 需要回溯修改前序阶段时，按以下阈值判断：
   - 小修（修 typo、加参数、修 bug）：在当前阶段内直接修复
   - 大改（改接口、改数据结构、删文件）：停止当前阶段，插入「阶段 N.x 回溯修复」任务，硬停止并指示用户开新修复会话

### 完工后必做

8. 在 `plan.md` 阶段总览中将本阶段标记为 `[x]`（**唯一勾选点**）
9. 如有新增领域术语 → 更新 `CONTEXT.md` 的「当前术语」段；如有术语变更 → 同时更新「术语演进历史」段并 propagate 到代码（影响 >5 文件时插入"批量重命名"回溯修复子阶段）
10. 如有新增架构决策 → 追加到 `docs/adr/`（格式：`NNNN-简短标题.md`）；**新决策若推翻旧决策**，必须把旧 ADR 的 Status 改为 `Superseded by ADR-NNNN`
11. **执行术语一致性自检**（即使本阶段未改 CONTEXT.md/ADR 也要执行）— 漂移严重的禁止勾 `[x]`，需插入回溯修复子阶段
12. **执行 scratch 测试三选一决策**（详见下方「测试组织与命令」段）— 删除临时的、promote 有价值的、保留的必须在 Checkpoint 显式列出
13. 删除本阶段的 Checkpoint 文件（如存在）
14. 输出「阶段完成报告 + 下一阶段启动指令包」。**指令包是硬性产出，未输出视为阶段未完成**
15. 立即硬停止，等待用户复制指令包到新对话

**绝不允许**：跨阶段推进、跳过前置依赖检查、忽略 Checkpoint、上下文不足时硬撑、在同一会话中做下一阶段

---

### 阶段总览

> ⚠️ **唯一进度追踪点**：阶段完成状态只在此表标记 `[x]`，`docs/stages/stage-N.md` 中不设勾选框。

| 阶段 | 类型 | 目标 | 主修改区域 | 状态 |
|---|---|---|---|---|
| **M1 — MVP** | | | | |
| 阶段 1 | Spike | 架构骨架 + CONTEXT.md + ADR | 全仓库骨架文件 | ✅ 已完成 |
| 阶段 2 | Slice | shared/ 纯逻辑（心情衰减+物理积分） | `shared/`、`tests/core/` | ✅ 已完成 |
| 阶段 3 | Slice | 后端完整（DB+auth+pet state） | `server/`、`tests/core/` | ✅ 已完成 |
| 阶段 4 | Slice | 前端 auth+宠物视觉+状态机（idle/sleeping/petted） | `src/components/`、`src/context/`、`src/hooks/usePetReducer.ts` | ✅ 已完成 |
| **M2 — 交互** | | | | |
| 阶段 5 | Slice | 拖拽交互 + 物理下落（rAF+stepPhysics） | `src/hooks/useDragInteraction.ts`、`src/hooks/usePhysicsLoop.ts`、`src/components/DesktopPet.tsx` | ✅ 已完成 |
| 阶段 6 | Slice | 心情系统接入（显示+互动恢复+视觉色调） | `src/hooks/useMoodSync.ts`、`src/components/MoodBar.tsx`、`src/styles/pet.css` | ✅ 已完成 |
| **M3 — 同步** | | | | |
| 阶段 7 | Slice | 多标签同步（BroadcastChannel 协议） | `src/hooks/useTabSync.ts`、`src/lib/tabChannel.ts`、`shared/types.ts` | ✅ 已完成 |
| 阶段 8 | Slice | 后端状态同步（debounced PUT+sendBeacon） | `src/hooks/useBackendSync.ts`、`src/lib/api.ts` | ✅ 已完成 |
| **M4 — 交付** | | | | |
| 阶段 9 | Review | 全局审查（产出 `docs/reviews/REVIEW-9.md`） | — | ✅ 已完成 |
| 阶段 10 | 批量修复与收尾交付 | 修 P0/P1 + README + DESIGN.md + CHANGELOG + tag | 全仓库散点修改 | ⬜ 未开始 |

---

## 测试组织与命令

### 测试目录分级（强制）

按 Node/TS 映射：

- **`tests/core/*.test.ts`** — 长期保留的核心测试（功能 Slice 产出、关键单元测试、API 集成）
- **`tests/scratch/*.scratch.test.ts`** — 临时测试（Spike 骨架验证、debug 草稿）

### 命令

| 用途 | 命令 |
|---|---|
| 核心回归（开工时跑） | `npx vitest run tests/core` |
| 全量回归（仅 Review/交付阶段跑） | `npx vitest run` |
| 类型检查 | `npx tsc --noEmit` |
| Lint | `npx eslint . --ext .ts,.tsx` |
| 启动开发服务器（前端 5173 + 后端 3000） | `npm run dev` |
| 构建 | `npm run build` |

### scratch 测试三选一决策（每个 Slice 完工时执行）

| 决策 | 适用场景 | 动作 |
|---|---|---|
| **删** | 明确是 debug 草稿、Spike 骨架验证、被新测试替代 | 直接删除文件 |
| **promote 到 core** | 发现有长期回归价值 | `mv tests/scratch/X tests/core/X`，在完工报告中说明升格理由 |
| **保留 scratch** | 调试未完、下个 Slice 还要用 | **必须在 Checkpoint 文件中显式列出保留的 scratch 测试及理由** |

### 启动验证

```bash
# 1. 安装依赖
npm install

# 2. 复制环境变量
cp .env.example .env

# 3. 启动开发服务器（同时启动前端和后端）
npm run dev

# 4. 浏览器访问 http://localhost:5173
# 5. 注册账号 → 看到桌宠 → 拖拽 → 多开标签页验证同步
```

---

## 快速开始

```bash
# 克隆
git clone <repo-url>
cd desktop-pet

# 安装依赖
npm install

# 配置环境变量（生成 JWT secret）
cp .env.example .env
# 编辑 .env 填入 JWT_SECRET（开发环境可用随机字符串）

# 启动
npm run dev
# → 前端 http://localhost:5173
# → 后端 http://localhost:3000

# 跑测试
npm test
```

## 常见问题 FAQ

**Q1：为什么不用 SharedWorker 做多标签同步？**
A：BroadcastChannel 更简单、调试更容易、覆盖率达 96%+。SharedWorker 在所有标签关闭时销毁，生命周期管理复杂。详见 `docs/adr/0003`。

**Q2：心情值怎么不衰减？**
A：检查：(1) `moodSnapshot.lastUpdated` 是否正确写入；(2) 客户端是否用 `serverTime` 而非 `Date.now()` 做基准；(3) `MOOD_DECAY_PER_HOUR` 常量是否被正确 import。

**Q3：拖拽卡顿怎么办？**
A：检查：(1) 是否用了 `transform` 而非 `top/left`；(2) `will-change: transform` 是否加了；(3) BroadcastChannel 是否被节流（拖拽时 50ms 一次而非每帧）。

**Q4：多标签不同步？**
A：检查：(1) BroadcastChannel name 是否一致（`'desktop-pet-sync'`）；(2) origin 是否相同（不同端口不同步）；(3) 是否过滤了自身回声（originTabId）。

**Q5：JWT 过期怎么办？**
A：当前实现：401 → 清 token → 跳登录页。生产环境可加 refresh token，本题不要求。

## License

MIT
