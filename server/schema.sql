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
  -- 持久化最近的视觉状态 + 互动时间，让重载后能恢复 sleeping 计时上下文。
  -- 详见 ADR-0001 §扩展（阶段 11 优化）：之前 useBackendSync 写死 'idle'，
  -- 导致用户卸载时是 sleeping/petted 状态，重载后丢失上下文。
  visual_state TEXT NOT NULL DEFAULT 'idle',
  last_interaction_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
