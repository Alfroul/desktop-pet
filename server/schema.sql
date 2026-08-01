-- server/schema.sql
-- 由 server/db.ts 在启动时通过 db.exec() 执行。

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pet_state (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  pos_x REAL NOT NULL DEFAULT 0,
  pos_y REAL NOT NULL DEFAULT 0,
  mood_value REAL NOT NULL DEFAULT 100,
  mood_updated_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
