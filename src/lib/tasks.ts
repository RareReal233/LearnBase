import { getDb } from './db';

/** 抽取 / 习题生成任务的持久化进度，用于断点续跑。 */
export type TaskKind = 'extract' | 'generate_questions';
export type AiTaskStatus = 'running' | 'completed' | 'failed';

export type AiTask = {
  id: number;
  documentId: number;
  kind: TaskKind;
  totalBatches: number;
  nextBatch: number;
  status: AiTaskStatus;
  inserted: number;
  skipped: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

type TaskRow = {
  id: number;
  documentId: number;
  kind: TaskKind;
  totalBatches: number;
  nextBatch: number;
  status: AiTaskStatus;
  inserted: number;
  skipped: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

const SELECT_TASK = `
  SELECT id,
         document_id   AS documentId,
         kind,
         total_batches AS totalBatches,
         next_batch    AS nextBatch,
         status,
         inserted,
         skipped,
         error,
         created_at    AS createdAt,
         updated_at    AS updatedAt
    FROM ai_tasks`;

export function getLatestTask(documentId: number, kind: TaskKind): AiTask | null {
  const row = getDb()
    .prepare(`${SELECT_TASK} WHERE document_id = ? AND kind = ? ORDER BY id DESC LIMIT 1`)
    .get(documentId, kind) as TaskRow | undefined;
  return row ?? null;
}

/** 复用未完成的任务（中断/失败后继续），否则新建一条。 */
export function beginOrResumeTask(
  documentId: number,
  kind: TaskKind,
  totalBatches: number,
): AiTask {
  const db = getDb();
  const now = new Date().toISOString();
  const latest = db
    .prepare(`${SELECT_TASK} WHERE document_id = ? AND kind = ? ORDER BY id DESC LIMIT 1`)
    .get(documentId, kind) as TaskRow | undefined;

  if (latest && latest.status !== 'completed') {
    db.prepare(
      `UPDATE ai_tasks
          SET status = 'running', total_batches = ?, error = NULL, updated_at = ?
        WHERE id = ?`,
    ).run(totalBatches, now, latest.id);

    return { ...latest, status: 'running', totalBatches, error: null, updatedAt: now };
  }

  const info = db
    .prepare(
      `INSERT INTO ai_tasks
         (document_id, kind, total_batches, next_batch, status, inserted, skipped, error, created_at, updated_at)
       VALUES (?, ?, ?, 0, 'running', 0, 0, NULL, ?, ?)`,
    )
    .run(documentId, kind, totalBatches, now, now);

  return {
    id: Number(info.lastInsertRowid),
    documentId,
    kind,
    totalBatches,
    nextBatch: 0,
    status: 'running',
    inserted: 0,
    skipped: 0,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** 成功完成一批：累计条数，推进 next_batch，最后一批完成时标记 completed。 */
export function recordTaskBatch(
  taskId: number,
  batchIndex: number,
  totalBatches: number,
  inserted: number,
  skipped: number,
): void {
  const db = getDb();
  const row = db
    .prepare('SELECT next_batch AS nextBatch, inserted, skipped FROM ai_tasks WHERE id = ?')
    .get(taskId) as { nextBatch: number; inserted: number; skipped: number } | undefined;
  if (!row) return;

  const nextBatch = Math.max(row.nextBatch, batchIndex + 1);
  const status = nextBatch >= totalBatches ? 'completed' : 'running';

  db.prepare(
    `UPDATE ai_tasks
        SET next_batch = ?, status = ?, inserted = ?, skipped = ?, error = NULL, updated_at = ?
      WHERE id = ?`,
  ).run(nextBatch, status, row.inserted + inserted, row.skipped + skipped, new Date().toISOString(), taskId);
}

/** 某批失败：记录错误并保留该批以便重试。 */
export function recordTaskFailure(taskId: number, batchIndex: number, error: string): void {
  getDb()
    .prepare(
      `UPDATE ai_tasks
          SET status = 'failed', next_batch = ?, error = ?, updated_at = ?
        WHERE id = ?`,
    )
    .run(batchIndex, error.slice(0, 500), new Date().toISOString(), taskId);
}
