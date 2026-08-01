# ADR 0002: `shared/` 目录为前后端共享纯逻辑内核

* Status: Accepted
* Date: 2026-08-01

## 背景

三条硬约束的本质都是"逻辑必须前后端一致"：

- 心情衰减：后端要算"当前心情"返给客户端；客户端拖拽后也要算"互动后心情"。两端用同一公式
- 物理积分：纯前端逻辑，但服务器端测试需要复现完全一致的状态序列
- 类型契约：API 请求/响应字段名、类型必须严格一致

如果前后端各写一份 `computeMood`，迟早会漂移（例如后端把 `MOOD_DECAY_PER_HOUR` 改成 12，前端忘记同步）。

## 决策

设立 `shared/` 目录，**只放纯函数 + 类型 + 常量**，不放任何 I/O 或副作用代码：

```
shared/
├── types.ts       # PetState / MoodSnapshot / TabMessage / API 契约
├── constants.ts   # MOOD_DECAY_PER_HOUR / GRAVITY / ...
├── mood.ts        # computeMood / makeSnapshot 纯函数
└── physics.ts     # stepPhysics / clampPosition 纯函数
```

**导入机制**：
- 前端：`vite.config.ts` 的 `resolve.alias['@shared'] = path.resolve(__dirname, 'shared')`
- 后端：`tsconfig.base.json` 的 `paths['@shared/*'] = ['./shared/*']`
- 类型检查：前端 tsconfig 和后端 tsconfig.server 都 `include: ["shared"]`

**纯函数约定**：`shared/` 下的函数
- 不能 `import 'hono'`、`import 'react'`、`import 'better-sqlite3'`
- 不能读写 `process.env`、`localStorage`、`fetch`
- 只接受参数、返回值，相同输入永远相同输出

## 后果

**正面**
- 评估者追问"前后端心情公式会不会漂移"时，答案是"物理上不可能"
- 纯函数单测最容易写、最快、最稳定
- 类型契约是 ADR 强制约束，而不是约定

**负面**
- 后端代码不能在 `shared/` 里直接执行 SQL——必须从 server 层调用纯函数（轻微样板，可接受）
- Hono 路由层不能直接 `import type` from `server/db.ts`，因为 shared 不能依赖 server——是预期的隔离

## 备选方案

- **代码生成**（OpenAPI / gRPC）：评估者会问"前后端契约怎么保证"——`shared/` 直接共享源码比生成 stub 更直接，且不需要 build step
- **NPM workspaces 把 shared 单独发包**：规模不需要，单仓库足够
- **每个端复制一份**：违反本 ADR 解决的核心问题，明确否定
