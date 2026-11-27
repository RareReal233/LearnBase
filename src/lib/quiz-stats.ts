import { getDb } from './db';

export type QuizDocumentStats = {
  id: number;
  filename: string;
  documentStatus: 'parsed' | 'original_only';
  questionCount: number;
  publishedCount: number;
  answeredPublished: number;
  pending: number;
  attemptCount: number;
  correctAttempts: number;
  accuracy: number | null;
};

type StatsRow = {
  id: number;
  filename: string;
  status: string;
  questionCount: number;
  publishedCount: number;
  answeredPublished: number;
  attemptCount: number;
  correctAttempts: number;
};

/** 每份文档的题目概况：题目数、已发布、已答/待刷、正确率。 */
export function listQuizStats(): QuizDocumentStats[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id,
              d.filename,
              d.status,
              (SELECT COUNT(*) FROM questions q WHERE q.document_id = d.id AND q.deleted_at IS NULL) AS questionCount,
              (SELECT COUNT(*) FROM questions q WHERE q.document_id = d.id AND q.status = 'published' AND q.deleted_at IS NULL) AS publishedCount,
              (SELECT COUNT(DISTINCT a.question_id)
                 FROM attempts a
                 JOIN questions q ON q.id = a.question_id
                WHERE a.document_id = d.id AND q.status = 'published' AND q.deleted_at IS NULL) AS answeredPublished,
              (SELECT COUNT(*) FROM attempts a JOIN questions q ON q.id = a.question_id
                WHERE a.document_id = d.id AND q.deleted_at IS NULL) AS attemptCount,
              (SELECT COUNT(*) FROM attempts a JOIN questions q ON q.id = a.question_id
                WHERE a.document_id = d.id AND a.is_correct = 1 AND q.deleted_at IS NULL) AS correctAttempts
         FROM documents d
        WHERE d.deleted_at IS NULL
        ORDER BY d.id DESC`,
    )
    .all() as StatsRow[];

  return rows.map((row) => ({
    id: row.id,
    filename: row.filename,
    documentStatus: row.status === 'original_only' ? 'original_only' : 'parsed',
    questionCount: row.questionCount,
    publishedCount: row.publishedCount,
    answeredPublished: row.answeredPublished,
    pending: Math.max(row.publishedCount - row.answeredPublished, 0),
    attemptCount: row.attemptCount,
    correctAttempts: row.correctAttempts,
    accuracy: row.attemptCount > 0 ? Math.round((row.correctAttempts / row.attemptCount) * 100) : null,
  }));
}
