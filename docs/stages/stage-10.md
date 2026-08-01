### 阶段 10：批量修复与收尾交付

> **独立会话指令**：`阅读 CONTEXT.md、docs/stages/stage-10.md、docs/reviews/REVIEW-9.md、docs/reviews/TEST-INVENTORY.md，修复所有 P0/P1 问题并完成项目交付`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/reviews/REVIEW-9.md`、`docs/reviews/TEST-INVENTORY.md`、`docs/stages/stage-10.md`、`plan.md`（验收章节）。

**目标**：消费 Review 报告修复阻断性问题，完成项目最终交付物。本阶段不再开发新功能。

**前置依赖**：阶段 9（Review）已完成。

**任务清单**：

#### 1. 修复 P0 问题

1. 逐项修复 `docs/reviews/REVIEW-9.md` 中标记为 P0 的问题
2. 每项修复后跑相关测试：`npx vitest run tests/core/<相关文件>`
3. P0 修复完毕后跑全量回归：`npx vitest run`

#### 2. 修复 P1 问题

4. 逐项修复 P1
5. 同上每项后跑测试

#### 3. 执行测试清单清理

6. 按 `docs/reviews/TEST-INVENTORY.md` 执行：
    - 删除建议删除的测试文件
    - 合并建议合并的测试
    - 清理 `tests/scratch/` 残留（如有）
7. 每批删除后跑核心回归：`npx vitest run tests/core`
8. 确认删除未引入回归

#### 4. 全量回归

9. `npm install`（确保依赖锁完整）
10. `npm run typecheck`
11. `npx vitest run`（全量，无回归）
12. `npm run build`（生产构建）
13. `npm run dev` + 手动验证完整流程：注册→登录→拖拽→心情变化→多标签→关闭重开→状态延续

#### 5. 归档 P2 问题

14. 创建 `docs/tech-debt.md`，把 REVIEW-9.md 的 P2 列为后续改进项
15. P2 不阻塞交付

#### 6. 完善项目交付物

16. **README.md**（根目录）：
    - 项目简介（一段话）
    - 三大约束的解法（一段话每条）
    - 技术栈表格
    - 架构图（直接用 plan.md 的 ASCII 图）
    - 快速开始（克隆→安装→启动）
    - 测试命令
    - 多标签同步演示步骤（开两个标签验证）
    - FAQ（用 plan.md 已有的）
    - License
17. **DESIGN.md**（根目录，1 页提交说明）：
    - 题目要求一句话总结
    - 三大约束**逐条**说明：选择 / 放弃的备选 / 权衡（用 `docs/plans/2026-08-01-desktop-pet-design.md` 第 4 节的内容压缩到 1 页）
    - 主要工具：Claude Code + 技术栈
    - 仓库结构概览
    - **关键**：≤ 1 页 A4（评估题原文要求），可以中文，可以用 markdown 但不能超长
18. **CHANGELOG.md**：
    - 按 milestone 列：M1 MVP / M2 交互 / M3 同步 / M4 交付
    - 每个 milestone 下按 commit 列主要变更
19. **CONTRIBUTING.md**（可选）：如时间允许，简述 commit 规范、测试规范

#### 7. 最终清理

20. 删除 `docs/plans/` 下的中间文档（如 `2026-08-01-desktop-pet-design.md` 已被 DESIGN.md 取代 → 保留作为详细设计，README 引用即可，不删）
21. 检查 `.gitignore` 完整：`node_modules/` `dist/` `dev.db` `.env` 等
22. 检查 git 历史清晰：`git log --oneline` 应能看到合理的 commit 序列（约 15-20 个）
23. 检查无大文件误提交：`git ls-files | xargs du -sh | sort -rh | head -10`，确认无 dist/ 或 *.db 文件

#### 8. 打 tag

24. `git tag v1.0.0`（或 `git tag -a v1.0.0 -m "评估题提交版本"`）
25. **注意**：不要 push，等用户确认提交邮箱前不主动 push

#### 9. 启动验证

26. 按 `plan.md`「快速开始」章节的命令完整跑一遍：
    ```bash
    git clone <本地路径> /tmp/desktop-pet-test
    cd /tmp/desktop-pet-test
    npm install
    cp .env.example .env
    npm run dev
    ```
27. 确认新人能照着跑通（README 步骤自洽）

**验收标准**：
- [ ] 所有 P0 问题已修复（在 REVIEW-9.md 中标记为 `[已修复]`）
- [ ] 所有 P1 问题已修复（同上）
- [ ] 测试清单清理已完成（在 TEST-INVENTORY.md 中标记为 `[已处理]`）
- [ ] P2 已归档到 `docs/tech-debt.md`
- [ ] 全量测试通过，无回归
- [ ] README.md 完整可读，新人能照着跑通
- [ ] DESIGN.md ≤ 1 页，三条约束逐条说明
- [ ] CHANGELOG.md 按 milestone 列出主要变更
- [ ] `npm run build` 成功
- [ ] `npm run dev` 完整流程跑通
- [ ] git tag v1.0.0 已打
- [ ] git log 历史清晰（约 15-20 个 commit，无 squash）
- [ ] 启动验证通过（克隆到新目录能跑通）

**最终交付物清单**（输出在阶段完成报告中）：
- 完整代码仓库（git tag v1.0.0）
- README.md / DESIGN.md / CHANGELOG.md
- 测试覆盖率：`npx vitest run --coverage` 报告
- `docs/tech-debt.md`（P2 改进项）
- 1 页 DESIGN.md（提交邮箱时附在邮件正文或附件）
