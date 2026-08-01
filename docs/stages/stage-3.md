### 阶段 3：功能 Slice — 后端完整（DB + auth + pet state API）

> **独立会话指令**：`阅读 CONTEXT.md 和 docs/stages/stage-3.md，完成所有任务后确认完成`
>
> **开工前只需阅读**：`CONTEXT.md`、`docs/stages/stage-3.md`、`docs/plans/2026-08-01-desktop-pet-design.md` 第 7-8 节（API 设计和数据模型）、测试命令。

**目标**：实现完整的后端——用户注册/登录（JWT+bcrypt）、宠物状态读写 API，并在 GET 时利用 `shared/mood.ts` 的 `computeMood` 算出当前心情（约束 2 的服务端体现）。

**前置依赖**：阶段 2 已完成。

**依赖测试**（开工时跑详情）：
- `tests/core/mood.test.ts`（本阶段会用 computeMood，确认它正常）
- 跑 `npx vitest run --reporter=dot` 看 summary

**任务清单**：

#### 1. 实现 server/auth.ts

文件：`server/auth.ts`

1. 实现 `hashPassword(plain: string): Promise<string>`：用 `bcryptjs.hash(plain, 10)`
2. 实现 `verifyPassword(plain: string, hash: string): Promise<boolean>`：用 `bcryptjs.compare`
3. 实现 `signToken(userId: number, username: string): string`：
   - 用 `jsonwebtoken.sign({ userId, username }, process.env.JWT_SECRET!, { expiresIn: '7d' })`
4. 实现 `verifyToken(token: string): { userId: number; username: string } | null`：
   - try/catch，失败返回 null
5. 实现 `authMiddleware(c: Context, next: () => Promise<void>)`：
   - 从 `c.req.header('Authorization')` 解析 `Bearer <token>`
   - 无 token 或 token 无效 → `c.json({ error: 'Unauthorized' }, 401)`
   - 有效 → `c.set('user', { userId, username })`，await next()

#### 2. 实现 server/routes/auth.ts

文件：`server/routes/auth.ts`

6. 实现 `POST /api/register`：
   - body 校验：`username` (1-32 字符) / `password` (≥ 6 字符)
   - 不合法 → 400
   - 用户名已存在（捕获 sqlite UNIQUE 错误）→ 409
   - 流程：hashPassword → INSERT users → 签 token → 同时 INSERT pet_state 默认值（pos 0,0 / mood_value=100 / mood_updated_at=now / updated_at=now）→ 返回 `{ token, user: { id, username } }`
7. 实现 `POST /api/login`：
   - body 校验同上
   - 查 username（不区分大小写，schema 已 COLLATE NOCASE）
   - verifyPassword 失败 → 401
   - 成功 → 签 token → 返回 `{ token, user: { id, username } }`
8. 实现 `GET /api/me`：
   - 加 `authMiddleware`
   - 返回 `{ id: c.get('user').userId, username: c.get('user').username }`

#### 3. 实现 server/routes/pet.ts

文件：`server/routes/pet.ts`

9. 实现 `GET /api/pet/state`（约束 2 服务端体现）：
   - 加 `authMiddleware`
   - 查 `pet_state` by user_id
   - 不存在 → 404（理论不会发生，注册时已创建）
   - 存在 → 构造 `MoodSnapshot = { value: mood_value, lastUpdated: mood_updated_at }`
   - 用 `computeMood(snapshot, Date.now())` 算当前心情（虽然主要给客户端算，但服务端也用同份代码，可对比）
   - 返回 `{ posX, posY, mood: snapshot, serverTime: Date.now() }`
   - **关键**：返回的是 snapshot（原始锚点），不是计算后的值；客户端用 serverTime 自己算
10. 实现 `PUT /api/pet/state`：
    - 加 `authMiddleware`
    - body：`{ posX?: number, posY?: number, moodValue?: number }`（全部可选，partial update）
    - 校验数值合法性（NaN / Infinity 拒绝）
    - 服务端用 `Date.now()` 作为 `mood_updated_at`（**不信任客户端时钟**）
    - UPSERT 到 pet_state（INSERT OR REPLACE 或 UPDATE）
    - 返回 `{ mood: { value: moodValue, lastUpdated: serverNow }, serverTime: serverNow }`

#### 4. 数据访问层

文件：`server/db.ts`

11. 添加 prepared statements：
    - `findUserByUsername(username): { id, username, password_hash } | undefined`
    - `insertUser(username, passwordHash, createdAt): RunResult`
    - `findUserById(id): { id, username } | undefined`
    - `getPetState(userId): PetStateRow | undefined`
    - `initPetState(userId, moodUpdatedAt, updatedAt): RunResult`（注册时调）
    - `upsertPetState(userId, posX, posY, moodValue, moodUpdatedAt, updatedAt): RunResult`

#### 5. 集成测试

文件：`tests/core/api.auth.test.ts`

12. `POST /api/register` 测试：
    - 正常注册 → 201 + 返回 token（用 hono test client）
    - 用户名重复 → 409
    - 缺字段 → 400
    - 短密码 → 400
13. `POST /api/login` 测试：
    - 正确密码 → 200 + token
    - 错误密码 → 401
    - 不存在的用户 → 401（**不暴露用户存在与否**，统一 401）
    - 大小写不敏感的用户名 → 200
14. `GET /api/me` 测试：
    - 无 token → 401
    - 无效 token → 401
    - 有效 token → 200 + user info

文件：`tests/core/api.pet.test.ts`

15. `GET /api/pet/state` 测试（约束 2 集成验证）：
    - 注册新用户 → mood_value=100，mood_updated_at=注册时间
    - 立即 GET → mood.value=100，serverTime 是当前时间
    - **关键测试**：手动 UPDATE pet_state 把 mood_updated_at 设为 2 小时前 → GET 时 mood.value 应仍是 100（返回的是 snapshot 原始值，不是计算后的）→ 这正是约束 2 的精髓
    - 无 token → 401
16. `PUT /api/pet/state` 测试：
    - PUT `{ posX: 100, posY: 200 }` → 200，再 GET 验证位置已更新
    - PUT `{ moodValue: 50 }` → 200，再 GET 验证 mood.value=50 且 mood_updated_at ≈ 当前时间
    - PUT `{ moodValue: NaN }` → 400
    - 服务端时间覆盖：客户端传 mood_updated_at（即使有）应被忽略，服务端用自己时间
17. 衰减端到端：
    - 注册 → 等待（用测试 helper 直接 UPDATE 数据库时间）→ GET → 返回的 mood.value 不变（snapshot 原值），但客户端用 computeMood(snapshot, serverTime) 算出的"当前心情"应已衰减
    - **此测试验证约束 2**：后端永不主动算衰减，前端用同份代码算

文件：`tests/scratch/test-db-cleanup.scratch.test.ts`（临时，验证每个测试后清表）

18. 每个 API 测试用独立的 in-memory DB（`new Database(':memory:')`），避免文件污染。`tests/setup.ts` 或每个测试文件自行 setup。

#### 6. 完工自检

19. 术语一致性自检：
    - 新增术语 `serverTime` / `Anchor`（锚点）→ 确认 CONTEXT.md「当前术语」段已记录
20. scratch 三选一：
    - `test-db-cleanup.scratch.test.ts` → **删**（验证用，无长期价值）
21. git commits（按粒度拆）：
    - `feat(server): sqlite schema and connection`
    - `feat(server): register/login with bcrypt + jwt`
    - `feat(server): pet state GET/PUT with mood snapshot`

**验收标准**：
- [ ] `POST /api/register` / `POST /api/login` / `GET /api/me` 全部实现并通过测试
- [ ] `GET /api/pet/state` / `PUT /api/pet/state` 全部实现并通过测试
- [ ] **约束 2 验证**：GET 返回原始 snapshot（不计算衰减），衰减由 shared/mood.ts 在客户端算
- [ ] `PUT` 时 `mood_updated_at` 用服务端时钟覆盖客户端时钟
- [ ] `npx vitest run tests/core/api.auth.test.ts` 全部通过
- [ ] `npx vitest run tests/core/api.pet.test.ts` 全部通过
- [ ] `npm run test:core` 全部通过
- [ ] `npm run typecheck` 通过
- [ ] 三个 commit 已创建
