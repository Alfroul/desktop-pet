# 测试清单审计 — 阶段 9

> 审查对象：HEAD = `733c881`
> 审查日期：2026-08-01
> 测试统计：14 个 core 测试文件 / 179 个测试用例 / 3274 行 / 全部 passed（171s）

---

## 建议删除

**无**。

本次审查未发现：
- 骨架遗留（Spike 阶段的临时验证已在各 Slice 完工时清理）
- 覆盖率重叠（每个测试文件对应一个独立模块或特性，无两个文件测同一组代码）
- 过期版本兼容测试（项目无版本演进）
- 注释掉的死测试代码

---

## 建议合并

**无**。

每个测试文件都有清晰单一的职责：

| 文件 | 行数 | 测试数 | 测试对象 |
|---|---|---|---|
| `mood.test.ts` | 74 | 12 | `shared/mood.ts` 纯函数（computeMood/makeSnapshot/applyMoodDelta） |
| `physics.test.ts` | 196 | 21 | `shared/physics.ts` 纯函数（stepPhysics/clampPosition/sampleDragVelocity） |
| `pet-reducer.test.ts` | 500 | 33 | `petReducer` 状态机（10 种 action × 多种初始状态） |
| `tab-channel.test.ts` | 255 | 11 | `src/lib/tabChannel.ts` BroadcastChannel 封装 + storage 回退 |
| `tab-sync.test.tsx` | 299 | 9 | `useTabSync` 跨标签协议（握手 + 仲裁 + 环路抑制） |
| `backend-sync.test.tsx` | 614 | 17 | `useBackendSync` 后端同步（debounce + keepalive + 重试 + 兜底） |
| `api.auth.test.ts` | 192 | 17 | `POST /api/register` + `POST /api/login` + `GET /api/me` |
| `api.pet.test.ts` | 231 | 13 | `GET/PUT /api/pet/state`，含约束 2 验证 |
| `api-client.test.ts` | 198 | 11 | `src/lib/api.ts` fetch 封装（getPetState/putPetState/sendPetStateBeacon/UnauthorizedError） |
| `auth-context.test.tsx` | 122 | 5 | `AuthProvider` 全局认证状态 |
| `drag-interaction.test.tsx` | 200 | 9 | `useDragInteraction` 拖拽 hook（pointer events + 速度采样 + 单击/拖拽判定） |
| `physics-loop.test.tsx` | 146 | 8 | `usePhysicsLoop` rAF 循环（dt 钳制 + enabled 切换） |
| `mood-sync.test.tsx` | 133 | 9 | `useMoodSync` 心情显示（每秒 tick + bump 立即重算 + getAlignedNow 注入） |
| `login-form.test.tsx` | 114 | 4 | `LoginPanel` 表单校验 + 模式切换 + 服务端错误显示 |

**为什么不合并**：
- `mood.test.ts` 与 `physics.test.ts` 都是纯函数测试，但分属不同模块（mood.ts / physics.ts），独立维护更清晰
- `tab-channel.test.ts` 与 `tab-sync.test.tsx` 测的层次不同：前者是底层 BroadcastChannel 封装，后者是上层协议；分开便于定位回归
- `api.auth.test.ts` 与 `api.pet.test.ts` 各测一组路由，符合 API 测试按 resource 分组的惯例
- `*-sync.test.tsx` 三个文件（mood/tab/backend）测的是三个独立 hook，职责分明

---

## 保留

**全部 14 个 core 测试文件保留**。理由：

### 纯函数层（最高 ROI，永不过期）
- `tests/core/mood.test.ts` — 心情衰减核心，约束 2 的回归保障
- `tests/core/physics.test.ts` — 物理积分核心，约束 3 的回归保障

### Reducer 层（状态机正确性）
- `tests/core/pet-reducer.test.ts` — 33 个测试覆盖 10 种 PetAction × 多种初始状态，是状态机的"行为契约"

### API 集成层（约束 2 服务端体现）
- `tests/core/api.auth.test.ts` — auth 端点完整覆盖（注册/登录/me + 错误路径）
- `tests/core/api.pet.test.ts` — pet 端点 + 显式约束 2 验证（"backend does NOT apply computeMood"）
- `tests/core/api-client.test.ts` — 前端 fetch 封装（含 401 自动清 token + keepalive）

### Hooks 集成层（React 行为）
- `tests/core/auth-context.test.tsx` — AuthProvider mount 流程 + 401 流
- `tests/core/drag-interaction.test.tsx` — 拖拽节流 + 速度采样 + 单击/拖拽判定
- `tests/core/physics-loop.test.tsx` — rAF 循环 + dt 钳制
- `tests/core/mood-sync.test.tsx` — 每秒 tick + bump 立即重算 + getAlignedNow 注入
- `tests/core/tab-sync.test.tsx` — 跨标签协议（握手/仲裁/环路抑制）
- `tests/core/tab-channel.test.ts` — BroadcastChannel 封装 + localStorage 回退
- `tests/core/backend-sync.test.tsx` — 后端同步全流程（debounce/keepalive/重试/兜底）

### UI 层
- `tests/core/login-form.test.tsx` — 表单校验 + 模式切换 + 错误显示

---

## scratch 目录残留

**检查结果：空** ✅

```
$ ls tests/scratch/
（无输出）
```

每个 Slice 完工时已正确执行"scratch 三选一决策"（删/promote/保留）—— 阶段 1 Spike 的骨架验证测试已删除，阶段 2-8 的 Slice 直接在 `tests/core/` 写长期测试，无 scratch 残留。

---

## 测试覆盖空白（建议阶段 10 补充，但不阻断交付）

> 这些不是"测试清单问题"，而是"覆盖率空白"，列出供阶段 10 参考。

1. **E2E 浏览器测试**：当前所有测试都在 jsdom 或 node 环境跑，没有真实浏览器的 pointer capture / BroadcastChannel / sendBeacon 行为验证。详见 `REVIEW-9.md` P1-5
2. **`useTabSync.handleMessage` stale closure 测试**：现有测试（`tab-sync.test.tsx:206`）只测 mount 后立即 hello 的场景，没测"state 变化后收到 hello"。详见 `REVIEW-9.md` P1-2
3. **`server/index.ts` 启动流程**：`buildApp.ts` helper 跳过了 `index.ts` 的 `serve()` 启动逻辑，未测试 SIGINT/SIGTERM 处理（影响极小，单用户 demo）
4. **`src/lib/storage.ts` 与 `src/lib/authClient.ts`**：纯 localStorage 封装，未单独单测；当前由 `backend-sync.test.tsx` / `auth-context.test.tsx` 间接覆盖
5. **`src/lib/viewport.ts` 的 `useViewportSize` hook**：未单测（resize 行为）；`getPhysicsBounds` / `getViewportSize` 由 `physics-loop.test.tsx` 间接覆盖

---

## 阶段 10 测试侧建议

1. **不删任何现有测试** —— 当前 14 个文件全部有价值
2. 补 P1-2 stale closure 测试（修 bug 时一并加）
3. 考虑加一个 `tests/e2e/hello-world.test.ts`（Playwright），覆盖：注册 → 登录 → 拖拽 → 多标签 → 关闭重开
4. 若阶段 10 修了 P1-1（tsconfig noEmit），需要 `find tests -name '*.js' -delete` 清理本次审查期产生的 .js 残留（注意 `tests/helpers/buildApp.js` 等也是残留）
