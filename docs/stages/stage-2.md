### 阶段 2：功能 Slice — shared/ 纯逻辑（心情衰减 + 物理积分）

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-2.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：`CONTEXT.md`（领域词汇）、`docs/stages/stage-2.md`（本阶段任务）、`docs/plans/2026-08-01-desktop-pet-design.md` 第 4 节（约束 2 和 3 的解法）、测试命令。不需要读其他阶段。

**目标**：实现 `shared/` 目录下所有纯函数，包括心情衰减（约束 2 核心）和物理积分（约束 3 核心）。这两个函数会被前端和后端共同使用，是整个项目的"逻辑内核"。

**前置依赖**：阶段 1 已完成。

**依赖测试**（开工时跑这些测试的详情，验证前置阶段质量）：
- 无（阶段 1 是 Spike，无核心测试；只需跑 `npm run typecheck` 验证骨架可编译）

**任务清单**：

#### 1. 实现 shared/mood.ts（约束 2）

文件：`shared/mood.ts`

1. 实现 `computeMood(snapshot: MoodSnapshot, now: number): number`：
   - `elapsedHours = (now - snapshot.lastUpdated) / 3_600_000`
   - `decayed = snapshot.value - elapsedHours * MOOD_DECAY_PER_HOUR`
   - 返回 `Math.max(MOOD_MIN, decayed)`（注意：不 clamp 到 MOOD_MAX，因为快照值本身已被 clamp）
2. 实现 `makeSnapshot(currentValue: number, now: number): MoodSnapshot`：
   - clamp 到 `[MOOD_MIN, MOOD_MAX]`
   - 返回 `{ value: clamped, lastUpdated: now }`
3. 实现 `applyMoodDelta(snapshot: MoodSnapshot, delta: number, now: number): MoodSnapshot`：
   - 先 computeMood 得到当前值，再加 delta，再 clamp，再 makeSnapshot
   - 这是互动提升心情的工具函数（点击 +2 等）
4. 所有常量从 `@shared/constants` import

#### 2. 实现 shared/physics.ts（约束 3）

文件：`shared/physics.ts`

5. 实现 `stepPhysics(s: PhysicsState, dt: number, bounds: PhysicsBounds): PhysicsState & { settled: boolean }`：
   - **dt 上限钳制**：`dt = Math.min(dt, 1/30)`（防卡顿后能量爆炸）
   - 重力：`vy += GRAVITY * dt`
   - 空气阻力（帧率无关）：`vx *= Math.pow(AIR_FRICTION, dt)`
   - 位置积分：`x += vx * dt; y += vy * dt`
   - 地面碰撞（y 方向）：`floorY = bounds.h - bounds.size`
     - 若 `y >= floorY`：`y = floorY`
       - 若 `|vy| < SETTLE_THRESHOLD`：`vy = 0; settled = (|vx| < SETTLE_THRESHOLD)`
       - 否则：`vy = -vy * RESTITUTION`
   - 左墙：`x <= 0 → x = 0; vx = -vx * RESTITUTION`
   - 右墙：`x >= bounds.w - bounds.size → x = bounds.w - bounds.size; vx = -vx * RESTITUTION`
   - 顶部：`y < 0 → y = 0; vy = 0`
   - 返回新状态（不 mutate 入参）
6. 实现 `clampPosition(pos: { x: number; y: number }, bounds: PhysicsBounds): { x: number; y: number }`：
   - `x = clamp(pos.x, 0, bounds.w - bounds.size)`
   - `y = clamp(pos.y, 0, bounds.h - bounds.size)`
7. 实现 `sampleDragVelocity(positions: { x: number; y: number; t: number }[], now: number): { vx: number; vy: number }`：
   - 从最近 100ms 的位置样本计算平均速度
   - 无样本返回 `{ vx: 0, vy: 0 }`
   - 用于拖拽释放时计算初速度

#### 3. 编写核心单元测试

文件：`tests/core/mood.test.ts`

8. `computeMood` 测试：
   - 初始心情 100，1 小时后应为 90
   - 初始心情 50，10 小时后应为 0（clamp）
   - 初始心情 80，0 小时后应为 80（边界）
   - 初始心情 100，negative elapsed（时钟回退）→ 返回 100（按公式仍是 100 - 负数，但 max 不影响），同时验证不抛错
9. `makeSnapshot` 测试：
   - 输入 200 → clamp 到 100
   - 输入 -50 → clamp 到 0
   - 输入 50 → 50，`lastUpdated === now`
10. `applyMoodDelta` 测试：
    - 当前 80，delta +20 → 新 snapshot value = 100（clamp）
    - 当前 30，delta +100 → clamp 100
    - 当前 50，delta -100 → clamp 0

文件：`tests/core/physics.test.ts`

11. `stepPhysics` 测试（dt = 1/60s，bounds = `{ w: 1000, h: 800, size: 80 }`）：
    - **自由落体**：初始 `{ x: 500, y: 0, vx: 0, vy: 0 }`，60 帧后 y > 0 且 vy > 0
    - **地面弹跳**：初始 `{ x: 500, y: 720, vx: 0, vy: 100 }`（接近地面、有下落速度）→ 一帧后 y = 720（被 clamp 到 floorY），vy < 0（反弹向上）
    - **稳定判定**：初始 `{ x: 500, y: 720, vx: 0, vy: 30 }` → 一帧后 settled = true，vy = 0
    - **左墙撞**：初始 `{ x: 0, y: 0, vx: -100, vy: 0 }` → 一帧后 x = 0，vx > 0（反弹）
    - **右墙撞**：类似
    - **dt 钳制**：传入 dt = 1（远超 1/30）→ 实际按 1/30 积分（验证位置变化符合 1/30 而非 1）
12. `clampPosition` 测试：
    - `{ x: -50, y: -50 }` → `{ x: 0, y: 0 }`
    - `{ x: 1000, y: 800 }` → `{ x: 920, y: 720 }`（bounds - size）
    - `{ x: 500, y: 400 }` → 不变
13. `sampleDragVelocity` 测试：
    - 空数组 → `{ vx: 0, vy: 0 }`
    - 单点 → `{ vx: 0, vy: 0 }`
    - 100ms 内 5 个点，平均 dx=10, dy=0 → vx ≈ 100, vy ≈ 0
    - 旧于 100ms 的点应被忽略

#### 4. 完工自检

14. 执行术语一致性自检：
    - Grep `shared/` `tests/core/` 检查 CONTEXT.md 术语命中
    - 死术语处理：`sampleDragVelocity` 若未在 CONTEXT.md 中 → 补入「当前术语」段
15. 执行 scratch 三选一决策：本阶段不产生 scratch 测试（所有测试进 core/）
16. 创建 git commit：`feat(shared): add mood decay model and types`（mood.ts + mood.test.ts）
17. 创建 git commit：`feat(shared): add physics integration`（physics.ts + physics.test.ts）

**验收标准**：
- [ ] `shared/mood.ts` 实现完成，`computeMood` / `makeSnapshot` / `applyMoodDelta` 不再抛 Not implemented
- [ ] `shared/physics.ts` 实现完成，`stepPhysics` / `clampPosition` / `sampleDragVelocity` 不再抛 Not implemented
- [ ] `npx vitest run tests/core/mood.test.ts` 全部通过
- [ ] `npx vitest run tests/core/physics.test.ts` 全部通过
- [ ] `npm run typecheck` 通过
- [ ] `npm run test:core` 全部通过
- [ ] 两个 commit 已创建，粒度合理
- [ ] CONTEXT.md 术语与代码一致（无漂移）
