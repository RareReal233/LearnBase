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
  deleted_at  TEXT,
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
  deleted_at  TEXT,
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
  deleted_at          TEXT,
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
  deleted_at  TEXT,
  created_at  TEXT    NOT NULL,
  UNIQUE (source_kind, source_id)
);

CREATE INDEX IF NOT EXISTS idx_flashcards_type ON flashcards (type);

-- 认知标签：记忆 / 理解 / 应用（常量可扩展）。
CREATE TABLE IF NOT EXISTS item_tags (
  item_type TEXT NOT NULL,
  item_id   INTEGER NOT NULL,
  tag       TEXT NOT NULL,
  PRIMARY KEY (item_type, item_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_item_tags_item ON item_tags (item_type, item_id);

CREATE TABLE IF NOT EXISTS attempts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id     INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  document_id     INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  answer          TEXT    NOT NULL,
  is_correct      INTEGER NOT NULL,
  graded_by       TEXT    NOT NULL,
  idempotency_key TEXT,
  hint_count      INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT    NOT NULL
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

CREATE TABLE IF NOT EXISTS review_state (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  item_type        TEXT    NOT NULL,
  item_id          INTEGER NOT NULL,
  ease             REAL    NOT NULL DEFAULT 2.5,
  interval_days    REAL    NOT NULL DEFAULT 0,
  reps             INTEGER NOT NULL DEFAULT 0,
  lapses           INTEGER NOT NULL DEFAULT 0,
  due_at           TEXT    NOT NULL,
  last_reviewed_at TEXT,
  last_grade_key   TEXT,
  UNIQUE (item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_review_state_due ON review_state (due_at);
CREATE INDEX IF NOT EXISTS idx_review_state_reviewed ON review_state (last_reviewed_at);

-- 逐次评分流水：为后续 FSRS 参数评估保留完整复习日志。
CREATE TABLE IF NOT EXISTS review_logs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  item_type       TEXT    NOT NULL,
  item_id         INTEGER NOT NULL,
  grade           INTEGER NOT NULL,
  was_new         INTEGER NOT NULL DEFAULT 0,
  ease_before     REAL    NOT NULL,
  interval_before REAL    NOT NULL,
  reps_before     INTEGER NOT NULL,
  lapses_before   INTEGER NOT NULL,
  ease_after      REAL    NOT NULL,
  interval_after  REAL    NOT NULL,
  reps_after      INTEGER NOT NULL,
  lapses_after    INTEGER NOT NULL,
  due_after       TEXT    NOT NULL,
  reviewed_at     TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_logs_item
  ON review_logs (item_type, item_id, reviewed_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_reviewed
  ON review_logs (reviewed_at);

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

-- 学习地图：一份资料一张地图，节点为章/节/小节三段树。
CREATE TABLE IF NOT EXISTS maps (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
  subject     TEXT    NOT NULL,
  edition     TEXT,
  has_catalog INTEGER NOT NULL DEFAULT 0,
  out_of_scope TEXT,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS map_nodes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  map_id            INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  parent_id         INTEGER REFERENCES map_nodes(id) ON DELETE CASCADE,
  level             TEXT    NOT NULL,
  ordinal           INTEGER NOT NULL,
  title             TEXT    NOT NULL,
  difficulty        INTEGER,
  difficulty_source TEXT,
  document_id       INTEGER,
  location          TEXT,
  done_by_user      INTEGER NOT NULL DEFAULT 0,
  pos_x             REAL,
  pos_y             REAL,
  deleted_at        TEXT,
  created_at        TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_map_nodes_tree
  ON map_nodes (map_id, parent_id, ordinal);

-- 地图节点与知识点/题目/闪卡的绑定（Stage 4.2 使用，本轮仅建表）。
CREATE TABLE IF NOT EXISTS map_node_bindings (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id   INTEGER NOT NULL REFERENCES map_nodes(id) ON DELETE CASCADE,
  item_type TEXT    NOT NULL,
  item_id   INTEGER NOT NULL,
  UNIQUE (node_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_map_node_bindings_node
  ON map_node_bindings (node_id);

-- 地图节点的外部资源（AI 检索或手动添加）。
CREATE TABLE IF NOT EXISTS node_resources (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id    INTEGER NOT NULL REFERENCES map_nodes(id) ON DELETE CASCADE,
  title      TEXT    NOT NULL,
  url        TEXT    NOT NULL,
  kind       TEXT    NOT NULL,
  source     TEXT    NOT NULL DEFAULT 'search',
  note       TEXT    NOT NULL DEFAULT '',
  broken     INTEGER NOT NULL DEFAULT 0,
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_node_resources_node
  ON node_resources (node_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_node_resources_unique
  ON node_resources (node_id, url)
  WHERE url <> '';

-- 考试（Stage 6.0）：组卷后独立存档，作答不写 attempts、不进错题本、不动 review_state。
CREATE TABLE IF NOT EXISTS exams (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  title             TEXT    NOT NULL,
  scope_document_id INTEGER,
  status            TEXT    NOT NULL DEFAULT 'draft',
  duration_seconds  INTEGER,
  started_at        TEXT,
  submitted_at      TEXT,
  auto_score        REAL,
  final_score       REAL,
  created_at        TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id      INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  question_id  INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ordinal      INTEGER NOT NULL,
  user_answer  TEXT,
  auto_result  TEXT    NOT NULL DEFAULT 'pending',
  ai_score     REAL,
  ai_reason    TEXT,
  final_result TEXT,
  final_score  REAL
);

CREATE INDEX IF NOT EXISTS idx_exam_items_exam
  ON exam_items (exam_id, ordinal);

-- 思维导图画布备注：node_id 为空表示空白处便签；非空表示挂在节点上的备注（随节点移动）。
CREATE TABLE IF NOT EXISTS map_notes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  map_id     INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  node_id    INTEGER REFERENCES map_nodes(id) ON DELETE CASCADE,
  x          REAL    NOT NULL,
  y          REAL    NOT NULL,
  text       TEXT    NOT NULL,
  created_at TEXT    NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_map_notes_map
  ON map_notes (map_id, deleted_at);

-- 阅读器笔记（Stage 6.1）：每页可有多条文字便签、划选高亮与手写记录。
CREATE TABLE IF NOT EXISTS reader_notes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page        INTEGER NOT NULL,
  kind        TEXT    NOT NULL,
  payload     TEXT    NOT NULL,
  created_at  TEXT    NOT NULL,
  deleted_at  TEXT
);

CREATE INDEX IF NOT EXISTS idx_reader_notes_document
  ON reader_notes (document_id, page, deleted_at);

-- 待办（Stage 6.2）：标题 + 可选备注 + 可选截止日期；done/completed_at 记录完成状态。
-- focus_seconds 记录关联番茄钟累计专注时长（Stage 6.5）。
CREATE TABLE IF NOT EXISTS todos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT    NOT NULL,
  note         TEXT    NOT NULL DEFAULT '',
  due_date     TEXT,
  done         INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT    NOT NULL,
  completed_at TEXT,
  focus_seconds INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_todos_done_due
  ON todos (done, due_date);

-- 番茄钟专注记录（Stage 6.5）：每段专注结束时写入；todo_id 可空，待办删除时置空。
CREATE TABLE IF NOT EXISTS pomodoro_sessions (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at       TEXT    NOT NULL,
  duration_seconds INTEGER NOT NULL,
  todo_id          INTEGER REFERENCES todos(id) ON DELETE SET NULL,
  ended_at         TEXT    NOT NULL,
  created_at       TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pomodoro_sessions_started
  ON pomodoro_sessions (started_at);

-- 答错后的 AI 详细讲解缓存（Stage 6.4）：同一题生成一次后复用。
CREATE TABLE IF NOT EXISTS ai_explanations (
  question_id INTEGER PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  content     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

-- 主观题 AI 判分缓存：同一题同一作答文本只判定一次。
CREATE TABLE IF NOT EXISTS ai_subjective_grades (
  question_id  INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  answer_hash  TEXT    NOT NULL,
  answer_text  TEXT    NOT NULL,
  verdict      TEXT    NOT NULL,
  gaps         TEXT    NOT NULL DEFAULT '',
  correction   TEXT    NOT NULL DEFAULT '',
  created_at   TEXT    NOT NULL,
  PRIMARY KEY (question_id, answer_hash)
);

-- 两级渐进提示缓存：按题存两条提示，避免直接泄露答案。
CREATE TABLE IF NOT EXISTS ai_question_hints (
  question_id INTEGER PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  hint_one    TEXT    NOT NULL,
  hint_two    TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);

-- 题目 AI 问答记录：explain（答错讲解）与 ask（看懂答案后仍有疑问的追问）。
CREATE TABLE IF NOT EXISTS ai_qa_records (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL,
  source      TEXT    NOT NULL,
  confusion   TEXT    NOT NULL DEFAULT '',
  answer      TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_qa_records_document ON ai_qa_records (document_id, created_at);

-- 提问式复习简答题 AI 判分的改判快照：记录判分前的复习与错题状态，支持改判回滚重算。
CREATE TABLE IF NOT EXISTS quiz_review_decisions (
  attempt_id         INTEGER PRIMARY KEY,
  question_id        INTEGER NOT NULL,
  before_review_json TEXT,
  before_wrong_json  TEXT,
  review_log_id      INTEGER,
  initial_grade      INTEGER NOT NULL,
  final_grade        INTEGER NOT NULL,
  created_at         TEXT    NOT NULL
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
  migrateDocumentsTable(db);
  migrateDocumentAssetsTable(db);
  migrateQuestionsTable(db);
  migrateAttemptsTable(db);
  migrateReviewStateTable(db);
  migrateSoftDeleteColumns(db);
  migrateMapTables(db);
  migrateNodeResourceColumns(db);
  migrateTodosTable(db);
  cleanupNotePlaceholders(db);
  backfillReviewStates(db);

  globalForDb.__learnbaseDb = db;
  return db;
}

/** todos 旧库缺少 focus_seconds 列时补建（番茄钟累计专注时长）。 */
function migrateTodosTable(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(todos)').all() as Array<{ name: string }>;
  if (columns.length === 0) return;
  if (!columns.some((column) => column.name === 'focus_seconds')) {
    db.exec('ALTER TABLE todos ADD COLUMN focus_seconds INTEGER NOT NULL DEFAULT 0');
  }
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

/** attempts 旧库补 idempotency_key / hint_count，并建立同题同键唯一索引。 */
function migrateAttemptsTable(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(attempts)').all() as Array<{ name: string }>;
  if (columns.length === 0) return;
  if (!columns.some((column) => column.name === 'idempotency_key')) {
    db.exec('ALTER TABLE attempts ADD COLUMN idempotency_key TEXT');
  }
  if (!columns.some((column) => column.name === 'hint_count')) {
    db.exec('ALTER TABLE attempts ADD COLUMN hint_count INTEGER NOT NULL DEFAULT 0');
  }
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_attempts_idempotency
       ON attempts (question_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL`,
  );
}

/**
 * review_state 迁移：
 * - 补 last_grade_key（评分幂等）；
 * - 题目复习项从 wrong_question（错题本 id）统一为 question（题目 id），
 *   使「移出错题本」不再影响复习调度。
 */
function migrateReviewStateTable(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(review_state)').all() as Array<{ name: string }>;
  if (columns.length === 0) return;
  if (!columns.some((column) => column.name === 'last_grade_key')) {
    db.exec('ALTER TABLE review_state ADD COLUMN last_grade_key TEXT');
  }

  const legacyRows = db
    .prepare(
      `SELECT r.id AS reviewId, w.question_id AS questionId
         FROM review_state r
         JOIN wrong_answers w ON w.id = r.item_id
        WHERE r.item_type = 'wrong_question'`,
    )
    .all() as Array<{ reviewId: number; questionId: number }>;
  const findQuestionState = db.prepare(
    "SELECT id FROM review_state WHERE item_type = 'question' AND item_id = ?",
  );
  const updateState = db.prepare(
    "UPDATE review_state SET item_type = 'question', item_id = ? WHERE id = ?",
  );
  const deleteState = db.prepare('DELETE FROM review_state WHERE id = ?');

  for (const row of legacyRows) {
    if (findQuestionState.get(row.questionId)) {
      deleteState.run(row.reviewId);
    } else {
      updateState.run(row.questionId, row.reviewId);
    }
  }

  // 无错题记录可映射的旧状态直接清理，避免遗留 wrong_question。
  db.exec("DELETE FROM review_state WHERE item_type = 'wrong_question'");
}

/** 软删除列：旧库补齐 deleted_at（NULL 表示未删除）。 */
function migrateSoftDeleteColumns(db: SqliteDb): void {
  for (const table of ['documents', 'knowledge_points', 'questions', 'flashcards']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (columns.length === 0) continue;
    if (!columns.some((column) => column.name === 'deleted_at')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN deleted_at TEXT`);
    }
  }
}

/** 地图画布：旧库补 map_nodes.pos_x / pos_y（NULL = 自动布局）。 */
function migrateMapTables(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(map_nodes)').all() as Array<{ name: string }>;
  if (columns.length === 0) return;
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('pos_x')) {
    db.exec('ALTER TABLE map_nodes ADD COLUMN pos_x REAL');
  }
  if (!names.has('pos_y')) {
    db.exec('ALTER TABLE map_nodes ADD COLUMN pos_y REAL');
  }
}

/** 便签占位符修复：旧版本把提示文案直接落库，统一清空为空便签（幂等）。 */
function cleanupNotePlaceholders(db: SqliteDb): void {
  db.prepare("UPDATE map_notes SET text = '' WHERE text = ?").run('双击便签编辑内容…');
}

/** 外部资源：旧库补 source / note / broken（旧数据来源回填为 search）。 */
function migrateNodeResourceColumns(db: SqliteDb): void {
  const columns = db.prepare('PRAGMA table_info(node_resources)').all() as Array<{ name: string }>;
  if (columns.length === 0) return;
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('source')) {
    db.exec("ALTER TABLE node_resources ADD COLUMN source TEXT NOT NULL DEFAULT 'search'");
  }
  if (!names.has('note')) {
    db.exec("ALTER TABLE node_resources ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  }
  if (!names.has('broken')) {
    db.exec('ALTER TABLE node_resources ADD COLUMN broken INTEGER NOT NULL DEFAULT 0');
  }
  if (!names.has('pinned')) {
    db.exec('ALTER TABLE node_resources ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
  }
  // AI 推荐可能没有 URL：空 URL 不参与唯一去重，非空 URL 仍按 (node_id, url) 唯一。
  db.exec('DROP INDEX IF EXISTS idx_node_resources_unique');
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_node_resources_unique
       ON node_resources (node_id, url)
       WHERE url <> ''`,
  );
}

/**
 * review_state 回填与清理：
 * - 旧库中已存在的闪卡补建复习状态；
 * - 错题本中的题目补建 question 状态（兼容旧数据）；
 * - 删除闪卡/题目后遗留的孤立状态一并清理。
 */
function backfillReviewStates(db: SqliteDb): void {
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO review_state (item_type, item_id, due_at)
     SELECT 'flashcard', f.id, ?
       FROM flashcards f
      WHERE f.deleted_at IS NULL
        AND NOT EXISTS (
        SELECT 1 FROM review_state r
         WHERE r.item_type = 'flashcard' AND r.item_id = f.id
      )`,
  ).run(now);

  db.prepare(
    `INSERT INTO review_state (item_type, item_id, due_at)
     SELECT 'question', w.question_id, ?
       FROM wrong_answers w
       JOIN questions q ON q.id = w.question_id
      WHERE q.deleted_at IS NULL
        AND NOT EXISTS (
        SELECT 1 FROM review_state r
         WHERE r.item_type = 'question' AND r.item_id = w.question_id
      )`,
  ).run(now);

  db.exec(
    `DELETE FROM review_state
      WHERE item_type = 'flashcard'
        AND item_id NOT IN (SELECT id FROM flashcards)`,
  );
  db.exec(
    `DELETE FROM review_state
      WHERE item_type = 'question'
        AND item_id NOT IN (SELECT id FROM questions)`,
  );
  db.exec("DELETE FROM review_state WHERE item_type = 'wrong_question'");
}
