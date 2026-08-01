# 网页桌宠 — 架构设计

> 全栈开发评估题 · 完整设计方案 · 2026-08-01

---

## 1. 目标与非目标

### 目标
- 桌宠的完整垂直切片：前端交互 + 后端持久化 + 多标签同步
- 满足三条硬约束（同步 / 衰减 / 物理）
- 架构清晰、代码经得起追问

### 非目标（YAGNI，明确不做）
- 多宠物 / 多角色 / 皮肤系统
- 生产级运维（Docker / CI / 监控）
- 精细化美术资源
- 权限分级、社交、排行榜等业务扩展
- 国际化、数据迁移

---

## 2. 技术栈

| 层 | 选型 | 关键理由 |
|---|---|---|
| 语言 | **TypeScript 全栈** | 前后端类型契约可共享，杜绝漂移 |
| 前端 | **React 18 + Vite** | 主流、HMR 快、评估者熟悉 |
| 后端 | **Hono on Node.js** | 原生 TS、轻量、API 设计现代 |
| 数据库 | **SQLite（better-sqlite3）** | 文件型零配置，单用户 demo 足够 |
| 多标签同步 | **BroadcastChannel API** | 浏览器原生、零依赖、同源 |
| 认证 | **JWT + bcrypt** | 题目要求"登录"但非考察点，够用即可 |
| 测试 | **Vitest + Testing Library** | 与 Vite 同构、零配置 |
| 包结构 | **单 package.json + 子目录** | 不引入 workspaces/turborepo，规模不需要 |

---

## 3. 仓库结构

```
desktop-pet/
├── package.json                # 单一根 package
├── tsconfig.base.json
├── tsconfig.json               # frontend 引用
├── tsconfig.server.json        # backend 引用
├── vite.config.ts              # 前端构建 + /api 代理
├── vitest.config.ts
├── index.html
├── README.md
├── DESIGN.md                   # 1 页提交说明（压缩版）
├── shared/                     # 前后端共享纯逻辑（核心）
│   ├── mood.ts                 # 心情衰减纯函数
│   ├── physics.ts              # 物理积分纯函数
│   ├── constants.ts            # 衰减率/重力/弹性等
│   └── types.ts                # PetState / MoodSnapshot / TabMessage
├── src/                        # 前端
│   ├── main.tsx
│   ├── App.tsx
│   ├── components/
│   │   ├── DesktopPet.tsx      # 主组件，状态机拥有者
│   │   ├── PetVisual.tsx       # 纯视觉（接受 state + mood）
│   │   └── LoginPanel.tsx
│   ├── hooks/
│   │   ├── usePetReducer.ts    # 状态机
│   │   ├── useDragInteraction.ts
│   │   ├── usePhysicsLoop.ts   # rAF + dt
│   │   ├── useMoodSync.ts      # 衰减计算 + 后端写
│   │   └── useTabSync.ts       # BroadcastChannel 协议
│   ├── lib/
│   │   ├── api.ts              # fetch 封装
│   │   ├── tabChannel.ts       # BroadcastChannel 封装
│   │   ├── authClient.ts       # token 存取
│   │   └── viewport.ts         # 视口尺寸 + clamp
│   └── styles/pet.css
├── server/                     # 后端
│   ├── index.ts                # Hono 启动入口
│   ├── routes/
│   │   ├── auth.ts
│   │   └── pet.ts
│   ├── db.ts                   # better-sqlite3 封装
│   ├── auth.ts                 # JWT 签发/校验 + bcrypt
│   └── schema.sql
└── tests/
    ├── mood.test.ts
    ├── physics.test.ts
    └── api.test.ts
```

**关键设计：`shared/` 是单仓库可被前端（vite alias）和后端（tsconfig paths）共同导入的"共享内核"**——心情衰减、物理积分这些**纯函数**只在这里写一次，前后端用同一份代码，从根本上消除"前端算一套、后端算一套"的漂移风险。这是评估者会重点追问的点。

---

## 4. 三条硬约束的解法

### 约束 1 — 多标签同步优先用浏览器同源通信

**选择：BroadcastChannel + localStorage 回退**

| 事件类型 | 通道 | 频率 |
|---|---|---|
| 拖拽位置帧（高频） | BroadcastChannel | 节流到 ~50ms（20fps）|
| 持久快照（低频） | localStorage.setItem | 显著事件时 |
| 后端写入 | fetch / sendBeacon | 仅显著事件 |

**显著事件**白名单（只有这些会触发后端写入）：
- 拖拽结束（位置变更）
- 用户互动提升心情（点击/抚摸）
- 页面隐藏（`visibilitychange → hidden`）—— 用 `sendBeacon` 兜底

**放弃的备选**：
- ❌ **SharedWorker**：单点状态更优雅，但生命周期管理（所有标签关闭即销毁）、调试复杂度高，对当前规模属于过度设计
- ❌ **SSE / WebSocket**：违反约束精神（后端只做持久化，不做实时中转）
- ❌ **PostMessage**：需要 window.opener 关系，不适用于独立标签

**权衡**：
- BroadcastChannel 在旧浏览器（IE / 老 Safari）不支持——退化为 localStorage `storage` 事件，现代浏览器覆盖率 >96%，符合题目场景
- 跨浏览器（Chrome ↔ Firefox）不同步——但题目限定"同一浏览器多个标签页"，符合需求

---

### 约束 2 — 心情衰减不允许后台 Job

**选择：纯函数 + 快照存储**

```typescript
// shared/mood.ts —— 前后端共享同一份代码
export const MOOD_DECAY_PER_HOUR = 10
export const MOOD_MIN = 0
export const MOOD_MAX = 100

export type MoodSnapshot = { value: number; lastUpdated: number }

export function computeMood(snapshot: MoodSnapshot, now: number): number {
  const elapsedHours = (now - snapshot.lastUpdated) / 3_600_000
  return Math.max(MOOD_MIN, snapshot.value - elapsedHours * MOOD_DECAY_PER_HOUR)
}

export function makeSnapshot(currentValue: number, now: number): MoodSnapshot {
  return {
    value: Math.min(MOOD_MAX, Math.max(MOOD_MIN, currentValue)),
    lastUpdated: now,
  }
}
```

- **后端只存快照**（`{ value, lastUpdated }`），永不主动计算衰减
- **读取时**：后端返回快照 + `serverTime`；前端用 serverTime 作为基准（避免客户端时钟漂移）
- **写入时**：后端用自身时钟覆盖 `lastUpdated`，客户端时钟不可信

**放弃的备选**：
- ❌ 后台 Cron Job 扫表更新：直接违反约束
- ❌ Redis TTL 模拟：仍是后台行为，且引入新组件
- ❌ 客户端定时器写回：违反"不允许每次状态变化请求后端"

**权衡**：
- 衰减函数是纯函数 → 可单测、可复用、可推算任意时刻的心情值
- 时钟漂移影响通过 `serverTime` 字段对齐——所有 API 响应都带 serverTime

---

### 约束 3 — 物理实现不允许第三方引擎

**选择：手写欧拉积分 + 弹性碰撞**

```typescript
// shared/physics.ts —— 纯函数，可单测
export function stepPhysics(
  s: { x: number; y: number; vx: number; vy: number },
  dt: number,
  bounds: { w: number; h: number; size: number },
): { x: number; y: number; vx: number; vy: number; settled: boolean } {
  let { x, y, vx, vy } = s

  vy += GRAVITY * dt                              // 重力
  vx *= Math.pow(AIR_FRICTION, dt)                // 空气阻力（帧率无关）

  x += vx * dt
  y += vy * dt

  const floorY = bounds.h - bounds.size
  let settled = false
  if (y >= floorY) {
    y = floorY
    if (Math.abs(vy) < SETTLE_THRESHOLD) {
      vy = 0
      settled = Math.abs(vx) < SETTLE_THRESHOLD
    } else {
      vy = -vy * RESTITUTION                      // 弹性反弹
    }
  }
  if (x <= 0)              { x = 0;              vx = -vx * RESTITUTION }
  if (x >= bounds.w - bounds.size) {
    x = bounds.w - bounds.size
    vx = -vx * RESTITUTION
  }
  if (y < 0) { y = 0; vy = 0 }

  return { x, y, vx, vy, settled }
}
```

- **rAF 驱动循环**，dt 用上一帧时间戳计算，**对 dt 上限钳制为 1/30s**（防卡顿后大跳导致能量爆炸）
- 拖拽释放时，从最近 100ms 的指针位置采样估算释放速度
- 落地后 `|vy| < SETTLE_THRESHOLD` 即归零，状态切回 `idle`
- 边界全部 clamp，确保不会拖出可视区域

**放弃的备选**：
- ❌ matter.js / planck.js：直接违反约束
- ❌ CSS transition 模拟下落：无法处理多次弹跳与速度继承
- ❌ Web Animations API：控制粒度不够

**权衡**：
- 欧拉积分在大 dt 下能量不守恒——通过对 dt 钳制 + SETTLE 阈值兜底
- 参数（GRAVITY=2000, RESTITUTION=0.5, AIR_FRICTION=0.99）是经验值，集中在 `constants.ts` 可调

---

## 5. 状态机

```
                  ┌──────────┐
        ┌────────>│  idle    │<─────────┐
        │         └────┬─────┘          │
        │              │ pointerdown    │ 30s no interaction
        │              v                │
        │         ┌──────────┐          │
        │         │ dragging │          │
        │         └────┬─────┘          │
        │              │ pointerup      │
        │              v                │
        │         ┌──────────┐   ┌──────┴─────┐
        │         │ falling  │-->| sleeping   │
        │         └────┬─────┘   └────────────┘
        │              │ settled             ^
        │              │                     │ any interaction
        └──────────────┘                     │
                                  any interaction
                                       v
                                  ┌──────────┐
                                  | petted   | (1s 短暂状态，心情 +2)
                                  └──────────┘
```

视觉状态枚举：`idle / dragging / falling / sleeping / petted`——共 5 种，超过题目要求的 4 种。

心情衍生视觉：`idle` 状态下根据心情区间显示不同色调（高心情=暖色 / 低心情=冷色），但状态机层面仍是 `idle`，避免状态爆炸。

---

## 6. 多标签同步协议

```typescript
// shared/types.ts
type TabMessage =
  | { kind: 'hello'; tabId: string }                          // 新标签上线
  | { kind: 'state-request'; tabId: string }                  // 新标签请求当前状态
  | { kind: 'state-response'; targetTabId: string; state: PetSnapshot }
  | { kind: 'state-update'; state: PetSnapshot; originTabId: string }
```

**新标签上线流程**：
1. 从后端 GET /api/pet/state 获取持久化快照
2. 用快照初始化本地状态
3. BroadcastChannel 发 `hello` + `state-request`
4. 其他在线标签回 `state-response`
5. 取响应中 `lastUpdated` 最大的覆盖本地（必然比后端快照更新）
6. 进入 idle 状态

**状态变更广播**：
- 显著变更（拖拽结束、互动、心情刷新）→ 发 `state-update`
- 其他标签收到后只更新本地状态，**不再转发**（避免环路）
- 用 originTabId 字段过滤自身回声

**冲突处理**：单用户场景下不存在真正并发（同一时刻只能在一个标签里操作），用 `lastUpdated` 时间戳 last-writer-wins 即可，无需向量时钟或 CRDT。

---

## 7. 后端 API

| 方法 | 路径 | 描述 | 鉴权 |
|---|---|---|---|
| POST | /api/register | 注册 → JWT | 否 |
| POST | /api/login | 登录 → JWT | 否 |
| GET  | /api/me | 当前用户信息 | 是 |
| GET  | /api/pet/state | 获取快照 + serverTime | 是 |
| PUT  | /api/pet/state | 写入新快照 | 是 |

请求/响应示例：

```http
GET /api/pet/state
Authorization: Bearer <jwt>

200 OK
{
  "posX": 1320.5,
  "posY": 728.0,
  "mood": { "value": 87.3, "lastUpdated": 1722500000000 },
  "serverTime": 1722500035000
}
```

```http
PUT /api/pet/state
Authorization: Bearer <jwt>
Content-Type: application/json

{ "posX": 1340.0, "posY": 728.0, "moodValue": 89.0 }

200 OK
{
  "mood": { "value": 89.0, "lastUpdated": 1722500036000 },
  "serverTime": 1722500036000
}
```

**关键设计**：PUT 的 `moodValue` 是客户端算出的当前心情；服务端写入时用**自身时钟**覆盖 `lastUpdated`——避免客户端时钟漂移污染衰减基准。响应回写最终落库的快照，让客户端有"真相来源"。

---

## 8. 数据模型

```sql
-- server/schema.sql
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pet_state (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  pos_x REAL NOT NULL DEFAULT 0,
  pos_y REAL NOT NULL DEFAULT 0,
  mood_value REAL NOT NULL DEFAULT 100,
  mood_updated_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

每个用户至多一行 pet_state（`user_id` 即主键），UPSERT 写入。

---

## 9. 边界情况与错误处理

| 场景 | 处理 |
|---|---|
| 长时间未登录 | 心情衰减至 0，位置保持最后值；登录后 GET 自动算出当前心情 |
| 网络异常（PUT 失败） | 本地状态保留；失败请求入队，下次显著事件重试；**不阻塞交互** |
| 并发写入（多标签同时 PUT） | 单用户不会真并发；服务端 last-writer-wins，无锁 |
| JWT 过期 | 401 → 前端清 token 并跳登录页 |
| BroadcastChannel 不支持 | 退化为 localStorage `storage` 事件；仍不向后端轮询 |
| 页面隐藏 / 关闭 | `visibilitychange:hidden` + `pagehide` 触发 sendBeacon 兜底写入 |
| 视口 resize | 实时 clamp 宠物位置到新边界 |
| 客户端时钟漂移 | 所有 API 返回 serverTime；客户端用 serverTime 做基准计算衰减 |
| 物理大 dt（卡顿后跳帧） | dt 上限钳制为 1/30s，避免能量爆炸 |
| 拖拽时指针离开视口 | `setPointerCapture` 锁定指针，仍能收到 move 事件 |
| 拖拽出边界 | 实时 clamp 到 `viewport - petSize` |

---

## 10. 测试策略

**纯函数单测（最高 ROI）**
- `computeMood` —— 衰减正确性、clamp 到 0、零衰减、超大 elapsed
- `stepPhysics` —— 自由落体、弹跳衰减、墙撞、稳定判定、dt 钳制
- `clampPosition` —— 边界值

**API 集成测试**
- 注册 → 登录 → GET → PUT → GET（注入假时钟验证衰减）

**组件测试**
- DesktopPet 在不同 visualState 下的 className 切换
- Login 表单校验

**手动验证清单**（写入 README）：
- 开两个浏览器窗口，拖一个看另一个同步（<100ms 感知）
- 关闭一个标签，再开一个，验证状态从先开的标签同步过来
- 长时间不操作，验证 sleeping 状态触发
- 拖到边界外松手，验证不会出视口

---

## 11. 提交粒度计划（git log）

```
1.  chore: scaffold workspace (vite + hono + tsconfig paths)
2.  feat(shared): add mood decay model and types
3.  feat(shared): add physics integration
4.  feat(server): sqlite schema and connection
5.  feat(server): register/login with bcrypt + jwt
6.  feat(server): pet state GET/PUT with mood snapshot
7.  feat(web): login/register UI with token storage
8.  feat(web): desktop pet component with state machine
9.  feat(web): drag interaction (pointer events + capture)
10. feat(web): physics loop (rAF + dt integration)
11. feat(web): broadcastchannel tab sync protocol
12. feat(web): backend state sync with debounce + sendBeacon
13. test: unit tests for mood/physics + api integration
14. docs: README + 1-page DESIGN.md
15. polish: edge cases (resize, clock skew, pagehide)
```

每步独立可运行、独立 commit，评估者可按 git log 看到清晰演进——这是评分项"提交历史是否有意义"的关键。

---

## 12. YAGNI 明确清单

为防止过度设计，明确列出**不做**的事情：

- 多宠物 / 多角色 / 皮肤系统
- 成就 / 任务 / 经验值 / 等级
- 好友 / 社交 / 排行榜
- 部署 / Docker / CI / 监控
- i18n（中英文 UI 文案硬编码）
- 数据迁移（schema 用 IF NOT EXISTS，不考虑改字段）
- 配置中心 / 灰度 / 特性开关
- 自定义物理参数 UI（参数集中在 constants.ts 即可）
- Service Worker 离线缓存（题目不需要离线）

---

## 13. 提交文档（DESIGN.md · 1 页）

仓库根目录的 `DESIGN.md` 是本设计的 1 页压缩版，按三条约束逐条说明：选择 / 放弃 / 权衡。本文档作为内部详细设计，DESIGN.md 是给评估者快速读完的版本。
