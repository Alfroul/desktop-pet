# ADR 0007: 用 fetch keepalive 替代 navigator.sendBeacon 做页面卸载兜底

* Status: Accepted
* Date: 2026-08-01

## 背景

阶段 8（后端状态同步）需要：在 `visibilitychange:hidden` / `pagehide` / `beforeunload`
触发时，把当前宠物状态（位置 + 心情）"fire-and-forget"地写入后端，保证用户关闭/切走标签时
不丢显著事件。

浏览器侧有两个候选 API：

1. **`navigator.sendBeacon(url, body)`** —— 浏览器为卸载场景设计的"信标"API，
   页面关闭后请求仍能发出
2. **`fetch(url, { keepalive: true, ... })`** —— fetch 的 keepalive 选项，行为类似
   sendBeacon 但保留 fetch 的全部能力（方法、header、body 类型自由）

## 决策

**用 `fetch keepalive`**，封装在 `src/lib/api.ts:sendPetStateBeacon`。

## 理由

我们的后端 API 契约要求：
- 方法：**PUT**（`PUT /api/pet/state`）
- Header：`Authorization: Bearer <jwt>`、`Content-Type: application/json`
- Body：JSON

`navigator.sendBeacon` 在以上三点的限制：

| 限制 | 影响 |
|---|---|
| 只能 POST（spec 未要求 method 选项）| 我们必须改成 `POST /api/pet/state/beacon` 之类的额外端点，且服务端要为 beacon 单独放宽鉴权或接受 token in body |
| `Content-Type` 只允许少量类型（`application/x-www-form-urlencoded`、`multipart/form-data`、`text/plain`），不允许 `application/json` | 必须序列化成 form 或 text，再让服务端反序列化 — 增加双格式分支 |
| 不支持自定义 header | 无法附 `Authorization`；要么放弃鉴权（不可接受），要么把 token 塞进 URL/body（暴露在日志里） |

`fetch keepalive` 全部都能做：
- 任意方法（PUT ✅）
- 任意 `Content-Type`（`application/json` ✅）
- 任意 header（`Authorization` ✅）
- 浏览器保证页面卸载后请求仍能发出（与 sendBeacon 同语义）

## 后果

**正面**
- 复用现有 `PUT /api/pet/state` 端点，无需新增"beacon 端点"
- 服务端无需为 beacon 单独处理鉴权
- 客户端代码与常规 PUT 共享同一份 body schema，无需双格式分支

**负面**
- `keepalive: true` 的 body 大小限制是 **64 KB**（Chrome / Firefox 一致）。我们的 body
  是 `{ posX, posY, moodValue }` 共约 60 字节，远低于上限 — 不影响
- 老浏览器（IE、Safari < 15.4）不支持 keepalive — 但本项目的 BroadcastChannel / rAF
  等已要求现代浏览器，覆盖率一致
- keepalive 请求的响应通常无法读到（页面已卸载）— 我们的 `sendPetStateBeacon` 已
  swallow 错误返回 boolean，不依赖响应

## 备选方案

- **navigator.sendBeacon**：见上表，限制太多
- **pagehide 里同步 XHR**：deprecated、被浏览器逐步禁止（`pagehide` 中同步 XHR 在
  Chrome 已被警告）、阻塞卸载
- **不做卸载兜底，依赖下次显著事件重试**：用户切走/关闭后，本次拖拽或互动的状态丢失；
  下次开页面会从后端拿到旧锚点，影响单用户连续操作的连贯性
