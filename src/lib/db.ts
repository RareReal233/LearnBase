import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/** SQLite 文件固定落在项目根目录 data/ 下（已 gitignore）。 */
export const DB_PATH = path.join(process.cwd(), 'data', 'learnbase.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS documents (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  filename   TEXT    NOT NULL,
  mime       TEXT    NOT NULL,
  size       INTEGER NOT NULL,
  created_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS raw_passages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  ordinal     INTEGER NOT NULL,
  content     TEXT    NOT NULL,
  location    TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_raw_passages_document
  ON raw_passages (document_id, ordinal);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

type SqliteDb = Database.Database;

// dev 模式下模块会被热重载，用 globalThis 缓存连接，避免重复打开数据库文件。
const globalForDb = globalThis as unknown as { __learnbaseDb?: SqliteDb };

/**
 * 获取数据库连接。首次调用时自动创建 data/ 目录与两张表，
 * 即 `npm run dev` 后第一次访问数据相关页面即可完成初始化。
 */
export function getDb(): SqliteDb {
  if (globalForDb.__learnbaseDb) return globalForDb.__learnbaseDb;

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);

  globalForDb.__learnbaseDb = db;
  return db;
}
