import { getDb } from '../db';

/** 任务状态存在 settings 表（key: mineru_job_<documentId>），避免新增表结构。 */

export type MineruJobState = 'pending' | 'running' | 'converting' | 'done' | 'failed';

export type MineruJob = {
  batchId: string;
  state: MineruJobState;
  extracted?: number;
  total?: number;
  error?: string;
  ingested?: boolean;
  pages?: number;
  createdAt: string;
  updatedAt: string;
};

function jobKey(documentId: number): string {
  return `mineru_job_${documentId}`;
}

export function readMineruJob(documentId: number): MineruJob | null {
  const row = getDb()
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(jobKey(documentId)) as { value: string } | undefined;

  if (!row?.value) return null;

  try {
    return JSON.parse(row.value) as MineruJob;
  } catch {
    return null;
  }
}

export function writeMineruJob(documentId: number, job: MineruJob): void {
  getDb()
    .prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(jobKey(documentId), JSON.stringify(job));
}

export function clearMineruJob(documentId: number): void {
  getDb().prepare('DELETE FROM settings WHERE key = ?').run(jobKey(documentId));
}
