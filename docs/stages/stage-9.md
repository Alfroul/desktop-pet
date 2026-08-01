### 阶段 9：全局 Review

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-9.md，对整个项目进行 Code Review，产出 docs/reviews/REVIEW-9.md 和 docs/reviews/TEST-INVENTORY.md，本阶段不动任何代码`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/adr/` 全部 ADR、`plan.md` 全文、所有 `docs/stages/stage-1.md` ~ `stage-8.md`（了解原计划）、本文件、测试命令。

**目标**：对整个项目进行全局审查，产出结构化问题清单交给阶段 10 修复。本阶段**禁止修改任何代码**（git diff 应为空，除新增的 REVIEW 文件外）。

**前置依赖**：阶段 1-8 全部完成。

**任务清单**：

#### 1. 跑完整验证套件

1. `npm install`（确保依赖锁文件完整）
2. `npm run typecheck`（无 TS 错误）
3. `npx vitest run`（全量测试通过，记录通过率）
4. `npm run lint`（如已配 eslint）
5. `npm run build`（生产构建成功）
6. `npm run dev`（手动跑一遍 hello world → 登录 → 拖拽 → 多标签 → 关闭重开）—— 记录所有意外

#### 2. 代码质量审查

7. 模块间耦合度：
    - shared/ 是否真的零业务依赖（只 import 常量和类型，不 import 前端/后端代码）？
    - server/ 是否正确 import shared/？
    - src/ 是否正确 import shared/？
    - 有无循环依赖？
8. 接口一致性：
    - PetState / MoodSnapshot / TabMessage 等类型是否前后端一致使用？
    - API 契约（PetStateRequest / PetStateResponse）前后端是否对齐？
    - reducer action type 是否与 useDragInteraction / usePhysicsLoop 调用方一致？
9. 命名规范：
    - 是否使用 CONTEXT.md 定义的术语？
    - 函数命名一致（如 `computeMood` 不要写成 `calcMood`）？
    - 文件命名风格统一（camelCase vs kebab-case）？
10. 代码风格：
    - TypeScript strict 是否真的有作用（无 any 滥用、无 @ts-ignore）？
    - 错误处理是否一致（throw vs return null）？
    - React hooks 依赖数组是否完整（无遗漏 deps 导致 stale closure）？

#### 3. 架构审查（对照 docs/adr/）

11. 三大约束验证：
    - **约束 1**：grep 后端日志或代码，确认前端**只在显著事件**触发 PUT；多标签同步**只**用 BroadcastChannel（无 SSE/WebSocket）
    - **约束 2**：grep server/，确认无任何"自动衰减"逻辑（computeMood 在 server 端**不**主动调，只在 GET 时返回 snapshot 让前端算；其实 server 端甚至不需要 import computeMood）
    - **约束 3**：grep package.json，确认无 matter.js / planck.js / phaser 等物理引擎；physics.ts 是手写实现
12. 各 ADR Status 是否正确（Accepted / Superseded）？
13. 是否有未在 ADR 中记录但已成既定事实的决策？（如有 → 写新 ADR）
14. 是否有过度设计（YAGNI 违反）？
    - 检查 YAGNI 清单（plan.md 第 13 节）的项目是否真的没做
    - 有无"为了将来扩展"的抽象（应去掉）

#### 5. 安全性审查

15. JWT 是否真的有过期检查（expiresIn: '7d'）？
16. bcrypt rounds 是否合理（10 是底线）？
17. SQL 注入：是否所有查询都用 prepared statements（better-sqlite3 默认安全，但要确认无字符串拼接）？
18. XSS：React 默认转义，但检查是否有 `dangerouslySetInnerHTML` 误用？
19. 敏感信息：JWT_SECRET 是否在 `.env` 而非代码？`.env` 是否在 `.gitignore`？
20. CORS：开发环境允许 localhost:5173，生产环境是否收紧（题不要求生产，但要标注）？
21. 输入校验：username/password 长度、pet state 数值合法性是否在前后端都校验？

#### 6. 完整性检查

22. plan.md 阶段总览：阶段 1-8 全部 `[x]`？
23. 所有验收标准（每个 stage-N.md 末尾）都已满足？
24. CONTEXT.md 术语是否与代码一致（自检历史是否有遗漏）？
25. docs/adr/ 是否覆盖所有重要决策？

#### 7. 测试清单审计（产出 TEST-INVENTORY.md）

26. 扫描 `tests/core/` 所有文件，分类：
    - **应删**：骨架遗留、覆盖率重叠、过期版本兼容
    - **可合并**：同类测试三分（如 mood.test.ts 拆得过细）
    - **保留**：核心长期测试
27. 检查 `tests/scratch/`：应为空（每个 Slice 完工时应已清理）
28. 产出 `docs/reviews/TEST-INVENTORY.md`，按下方格式：

    ```markdown
    # 测试清单审计 — 阶段 9
    
    ## 建议删除
    - `tests/core/xxx.test.ts` — 理由 — 影响评估
    
    ## 建议合并
    - `a.test.ts` + `b.test.ts` → 合并为 `c.test.ts`
    
    ## 保留
    - `tests/core/mood.test.ts` — 心情衰减核心单元测试
    - `tests/core/physics.test.ts` — 物理积分核心单元测试
    - ...
    
    ## scratch 目录残留
    - 检查结果：空 / 有残留（列出）
    ```

#### 8. 产出 REVIEW-9.md

29. 写 `docs/reviews/REVIEW-9.md`，按下方格式：

    ```markdown
    # 全局 Review 报告 — 阶段 9
    
    ## P0（阻断性，必须修才能交付）
    - [问题描述] — `文件路径:行号` — 建议修复方式
    
    ## P1（重要，影响质量）
    - [问题描述] — `文件路径:行号` — 建议修复方式
    
    ## P2（建议，长期改善）
    - [问题描述] — 影响评估
    
    ## 三大约束合规性
    - 约束 1（多标签同步优先浏览器通信）：✅/❌ — 证据
    - 约束 2（心情衰减无后台 Job）：✅/❌ — 证据
    - 约束 3（物理手写无第三方引擎）：✅/❌ — 证据
    
    ## 评估题要求覆盖
    - [要求1]：✅/❌
    - [要求2]：✅/❌
    - ...
    ```

**验收标准**：
- [ ] `docs/reviews/REVIEW-9.md` 已产出，按 P0/P1/P2 三档分级
- [ ] `docs/reviews/TEST-INVENTORY.md` 已产出
- [ ] 本阶段未修改任何代码（`git diff` 应为空，除新增的 REVIEW/INVENTORY 文件外）
- [ ] `npm run typecheck` / `npm run test` / `npm run build` 全通过（如有失败 → 列为 P0）
- [ ] 三大约束合规性已逐条验证
- [ ] 评估题要求覆盖已逐条核对（plan.md 项目简介中的 5 个核心特性）
