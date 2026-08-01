/**
 * server/db.ts — better-sqlite3 单例 + schema 初始化
 */
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type { Database as DatabaseType } from 'better-sqlite3'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const dbFile = process.env.DATABASE_FILE || 'dev.db'

export const db: DatabaseType = new Database(dbFile)

const schemaPath = path.resolve(__dirname, 'schema.sql')
const schema = readFileSync(schemaPath, 'utf-8')
db.exec(schema)
