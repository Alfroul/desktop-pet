### 阶段 6：功能 Slice — 心情系统接入

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-6.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/stages/stage-6.md`、`docs/plans/2026-08-01-desktop-pet-design.md` 第 4 节约束 2、测试命令。

**目标**：把心情系统从前端到后端完全打通——互动（点击/拖拽）能恢复心情，心情影响视觉（颜色/动作），心情值实时计算并显示。本阶段不涉及多标签同步和后端持久化（留给阶段 7-8），但前端单标签内的心情系统完整闭环。

**前置依赖**：阶段 5 已完成。

**依赖测试**：
- `tests/core/mood.test.ts`（用 computeMood / applyMoodDelta）
- `tests/core/pet-reducer.test.ts`（扩展 mood 相关 action）

**任务清单**：

#### 1. Reducer 加心情动作

文件：`src/hooks/usePetReducer.ts`

1. 新增 action：
   - `{ type: 'INTERACTION_BUMP'; delta: number; now: number }`
2. 在 INTERACTION 处理中（已有的）一并调 mood bump（+2）：
   - `moodSnapshot = applyMoodDelta(state.moodSnapshot, +2, Date.now())`
3. 在 DRAG_END 时（已有的）一并 bump 心情（+1，单次拖拽小幅恢复）：
   - `moodSnapshot = applyMoodDelta(state.moodSnapshot, +1, Date.now())`
4. 心情**永不**在后台衰减（约束 2），只通过 `computeMood` 读取时算——这点 reducer 不主动写 moodSnapshot（除非互动 bump），只读时算

#### 2. 心情 hook

文件：`src/hooks/useMoodSync.ts`

5. 实现 `useMoodSync(moodSnapshot: MoodSnapshot): { currentMood: number; moodLevel: 'low' | 'mid' | 'high' }`：
   - 用 `useState` + `useEffect` + `setInterval(1000)` 每秒重算
   - `currentMood = computeMood(moodSnapshot, Date.now())`
   - `moodLevel`：`< 30 'low'`、`30-70 'mid'`、`> 70 'high'`
   - moodSnapshot 变化时立即重算（不只等下一个 tick）
6. 清理 interval（unmount 时）

#### 3. MoodBar 组件完善

文件：`src/components/MoodBar.tsx`

7. 完善 MoodBar：
   - 顶部固定区域显示（不挡桌宠）
   - 数字显示：`心情：87/100`
   - bar 宽度根据 value（0-100%）
   - 颜色根据 moodLevel 变化（low=蓝灰 / mid=黄 / high=橙红）
   - 加上"心跳"动画（呼吸感）

#### 4. 心情色调联动

文件：`src/components/PetVisual.tsx`

8. 确认阶段 4 已有的 moodLevel className 正确生效：
   - `.mood-low { filter: hue-rotate(180deg) brightness(0.8); }`
   - `.mood-mid { filter: hue-rotate(0deg); }`
   - `.mood-high { filter: hue-rotate(-15deg) saturate(1.3); }`
9. 加 idle 状态下根据 moodLevel 切换动画：
   - mood-low：缓慢 bob，象征"低落"
   - mood-high：轻快 bob，象征"开心"

#### 5. DesktopPet 接入

文件：`src/components/DesktopPet.tsx`

10. 改用 `useMoodSync(state.moodSnapshot)` 取当前心情 + level
11. 传给 PetVisual 和 MoodBar
12. 删除阶段 4 的临时 setInterval（已被 useMoodSync 取代）

#### 6. 测试

文件：`tests/core/pet-reducer.test.ts`（扩展）

13. 追加：
    - INTERACTION → moodSnapshot.value 增加 2（基于当前 computeMood 结果）
    - DRAG_END → moodSnapshot.value 增加 1
    - 连续 INTERACTION 多次 → mood 不超过 100（clamp）
    - mood 为 0 时 INTERACTION → 变成 2（不是 100 - decay + 2）

文件：`tests/core/mood-sync.test.tsx`（新文件）

14. 用 fake timers 测试 useMoodSync：
    - 初始 mood=100、lastUpdated=now → currentMood=100
    - 推进时间 1 小时 → currentMood=90
    - 推进时间 10 小时 → currentMood=0（clamp）
    - moodSnapshot 变化 → 立即重算（不等 tick）
    - moodLevel 阈值：30 → 'low'/'mid' 切换，70 → 'mid'/'high' 切换

#### 7. 完工自检

15. 术语一致性自检：
    - `currentMood`（计算值）vs `moodSnapshot.value`（锚点）vs `moodLevel`（分级）→ 确认 CONTEXT.md 已区分
16. scratch 三选一：本阶段不产生 scratch
17. git commit：
    - `feat(web): mood system wiring (display + interaction bump + visual tone)`

**验收标准**：
- [ ] MoodBar 实时显示当前心情值（每秒更新，缓慢下降）
- [ ] 点击桌宠 → 心情 +2（MoodBar 立即跳变）
- [ ] 拖拽并松手 → 心情 +1
- [ ] 心情低于 30 → 桌宠颜色变蓝灰、动作变慢
- [ ] 心情高于 70 → 桌宠颜色变橙红、动作轻快
- [ ] 长时间不互动（手动改 moodSnapshot.lastUpdated 调试）→ 心情归 0
- [ ] 心情永不**在 reducer 中自动衰减**（只能在 computeMood 调用时算）
- [ ] `npx vitest run tests/core/mood-sync.test.tsx` 通过
- [ ] `npm run test:core` 全部通过
- [ ] `npm run typecheck` 通过
- [ ] 一个 commit 已创建
