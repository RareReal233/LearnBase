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
  file_path   TEXT,
  status      TEXT    NOT NULL DEFAULT 'parsed',
  group_alias TEXT,
  created_at  TEXT    NOT NULL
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

CREATE TABLE IF NOT EXISTS knowledge_points (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  ordinal     INTEGER NOT NULL,
  title       TEXT    NOT NULL,
  content     TEXT    NOT NULL,
  location    TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'draft',
  created_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_knowledge_points_document
  ON knowledge_points (document_id, ordinal);

CREATE TABLE IF NOT EXISTS questions (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id         INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  knowledge_point_id  INTEGER REFERENCES knowledge_points(id) ON DELETE SET NULL,
  type                TEXT    NOT NULL,
  stem                TEXT    NOT NULL,
  options             TEXT,
  answer              TEXT    NOT NULL,
  explanation         TEXT,
  location            TEXT    NOT NULL,
  status              TEXT    NOT NULL DEFAULT 'draft',
  favorited           INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_questions_document
  ON questions (document_id, id);

CREATE INDEX IF NOT EXISTS idx_questions_knowledge_point
  ON questions (knowledge_point_id);

CREATE TABLE IF NOT EXISTS flashcards (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT    NOT NULL,
  source_kind TEXT    NOT NULL,
  source_id   INTEGER,
  front       TEXT    NOT NULL,
  back        TEXT    NOT NULL,
  note        TEXT,
  created_at  TEXT    NOT NULL,
  UNIQUE (source_kind, source_id)
);

CREATE INDEX IF NOT EXISTS idx_flashcards_type ON flashcards (type);

CREATE TABLE IF NOT EXISTS attempts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  answer      TEXT    NOT NULL,
  is_correct  INTEGER NOT NULL,
  graded_by   TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_question ON attempts (question_id);
CREATE INDEX IF NOT EXISTS idx_attempts_document ON attempts (document_id);

CREATE TABLE IF NOT EXISTS wrong_answers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id    INTEGER NOT NULL UNIQUE REFERENCES questions(id) ON DELETE CASCADE,
  document_id    INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  wrong_count    INTEGER NOT NULL DEFAULT 1,
  last_answer    TEXT    NOT NULL,
  first_wrong_at TEXT    NOT NULL,
  last_wrong_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wrong_answers_document ON wrong_answers (document_id);

CREATE TABLE IF NOT EXISTS ai_tasks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id   INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  kind          TEXT    NOT NULL,
  total_batches INTEGER NOT NULL,
  next_batch    INTEGER NOT NULL DEFAULT 0,
  status        TEXT    NOT NULL DEFAULT 'running',
  inserted      INTEGER NOT NULL DEFAULT 0,
  skipped       INTEGER NOT NULL DEFAULT 0,
  error         TEXT,
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_tasks_document ON ai_tasks (document_id, kind);

CREATE TABLE IF NOT EXISTS document_assets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  slide       INTEGER NOT NULL,
  name        TEXT    NOT NULL,
  file_path   TEXT    NOT NULL,
  bbox        TEXT,
  created_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_document_assets_document
  ON document_assets (document_id, slide);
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
  migrateDocumentsTable(db);
  migrateDocumentAssetsTable(db);
  migrateQuestionsTable(db);

  globalForDb.__learnbaseDb = db;
  return db;
}

/** 旧库平滑迁移：补 documents.file_path / documents.status 两列。 */
function migrateDocumentsTable(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(documents)').all() as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));

  if (!names.has('file_path')) {
    db.exec('ALTER TABLE documents ADD COLUMN file_path TEXT');
  }
  if (!names.has('status')) {
    db.exec("ALTER TABLE documents ADD COLUMN status TEXT NOT NULL DEFAULT 'parsed'");
  }
  if (!names.has('group_alias')) {
    db.exec('ALTER TABLE documents ADD COLUMN group_alias TEXT');
  }
}

/** questions 旧库缺少 favorited 列时补建（收藏为题目属性）。 */
function migrateQuestionsTable(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(questions)').all() as Array<{ name: string }>;
  if (columns.length === 0) return;
  if (!columns.some((column) => column.name === 'favorited')) {
    db.exec('ALTER TABLE questions ADD COLUMN favorited INTEGER NOT NULL DEFAULT 0');
  }
}

/** document_assets 旧库缺少 bbox 列时补建（新库建表语句已包含）。 */
function migrateDocumentAssetsTable(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(document_assets)').all() as Array<{ name: string }>;
  if (columns.length === 0) return;
  if (!columns.some((column) => column.name === 'bbox')) {
    db.exec('ALTER TABLE document_assets ADD COLUMN bbox TEXT');
  }
}
