/**
 * server/db.ts — better-sqlite3 数据访问层
 *
 * 设计要点：
 * - **纯工厂函数，无模块级副作用**：本文件不在 import 时创建文件 DB。
 *   `server/index.ts` 在启动时构造运行时单例（`new Database(dev.db)`），
 *   测试代码通过 `new Database(':memory:')` + `createStore(db)` 自行注入。
 *   这样 `tests/core/api.*.test.ts` 不会污染 dev.db。
 * - **schema.sql 由 initSchema(db) 应用**，幂等（CREATE TABLE IF NOT EXISTS）。
 * - **better-sqlite3 用同步 API**：不包装成 Promise。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type { Database as DatabaseType } from 'better-sqlite3'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export interface UserRow {
  id: number
  username: string
  password_hash: string
  created_at: number
}

export interface PublicUserRow {
  id: number
  username: string
}

export interface PetStateRow {
  user_id: number
  pos_x: number
  pos_y: number
  mood_value: number
  mood_updated_at: number
  visual_state: string
  last_interaction_at: number
  updated_at: number
}

export interface DbStore {
  findUserByUsername(username: string): UserRow | undefined
  insertUser(username: string, passwordHash: string, createdAt: number): number
  findUserById(id: number): PublicUserRow | undefined
  getPetState(userId: number): PetStateRow | undefined
  initPetState(userId: number, moodUpdatedAt: number, updatedAt: number): void
  upsertPetState(
    userId: number,
    posX: number,
    posY: number,
    moodValue: number,
    moodUpdatedAt: number,
    visualState: string,
    lastInteractionAt: number,
    updatedAt: number,
  ): void
  /**
   * 在单个事务中执行 fn。任一语句失败则整体回滚。
   * 用于 register 流程（INSERT users + INSERT pet_state 必须原子化）。
   */
  withTransaction<T>(fn: () => T): T
}

/**
 * 检查表中是否已存在指定列。SQLite 没有 ADD COLUMN IF NOT EXISTS，需手动 PRAGMA 检查。
 * 用于 dev.db 已存在（schema 旧版本）时的幂等 migration。
 */
function hasColumn(db: DatabaseType, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  return rows.some((r) => r.name === column)
}

export function initSchema(db: DatabaseType): void {
  const schemaPath = path.resolve(__dirname, 'schema.sql')
  db.exec(readFileSync(schemaPath, 'utf-8'))
  // Migration：旧 dev.db 没有 visual_state / last_interaction_at，幂等补上
  if (!hasColumn(db, 'pet_state', 'visual_state')) {
    db.exec(`ALTER TABLE pet_state ADD COLUMN visual_state TEXT NOT NULL DEFAULT 'idle'`)
  }
  if (!hasColumn(db, 'pet_state', 'last_interaction_at')) {
    db.exec(
      `ALTER TABLE pet_state ADD COLUMN last_interaction_at INTEGER NOT NULL DEFAULT 0`,
    )
  }
}

export function createStore(db: DatabaseType): DbStore {
  const stmtFindUserByUsername = db.prepare(
    'SELECT id, username, password_hash, created_at FROM users WHERE username = ? COLLATE NOCASE LIMIT 1',
  )
  const stmtInsertUser = db.prepare(
    'INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)',
  )
  const stmtFindUserById = db.prepare('SELECT id, username FROM users WHERE id = ? LIMIT 1')
  const stmtGetPetState = db.prepare(
    'SELECT user_id, pos_x, pos_y, mood_value, mood_updated_at, visual_state, last_interaction_at, updated_at FROM pet_state WHERE user_id = ? LIMIT 1',
  )
  const stmtInitPetState = db.prepare(
    `INSERT INTO pet_state (user_id, pos_x, pos_y, mood_value, mood_updated_at, visual_state, last_interaction_at, updated_at)
     VALUES (?, 0, 0, 100, ?, 'idle', 0, ?)`,
  )
  // routes 层已 SELECT existing 并把未传字段 fallback 到旧值，stmt 只负责写入
  const stmtUpsertPetState = db.prepare(
    `INSERT INTO pet_state (user_id, pos_x, pos_y, mood_value, mood_updated_at, visual_state, last_interaction_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       pos_x = excluded.pos_x,
       pos_y = excluded.pos_y,
       mood_value = excluded.mood_value,
       mood_updated_at = excluded.mood_updated_at,
       visual_state = excluded.visual_state,
       last_interaction_at = excluded.last_interaction_at,
       updated_at = excluded.updated_at`,
  )

  return {
    findUserByUsername: (username) =>
      stmtFindUserByUsername.get(username) as UserRow | undefined,
    insertUser: (username, passwordHash, createdAt) => {
      const result = stmtInsertUser.run(username, passwordHash, createdAt)
      return Number(result.lastInsertRowid)
    },
    findUserById: (id) => stmtFindUserById.get(id) as PublicUserRow | undefined,
    getPetState: (userId) => stmtGetPetState.get(userId) as PetStateRow | undefined,
    initPetState: (userId, moodUpdatedAt, updatedAt) => {
      stmtInitPetState.run(userId, moodUpdatedAt, updatedAt)
    },
    upsertPetState: (userId, posX, posY, moodValue, moodUpdatedAt, visualState, lastInteractionAt, updatedAt) => {
      stmtUpsertPetState.run(
        userId,
        posX,
        posY,
        moodValue,
        moodUpdatedAt,
        visualState,
        lastInteractionAt,
        updatedAt,
      )
    },
    withTransaction: (fn) => db.transaction(fn)(),
  }
}
