import { getDb } from '../db';
import type { QuestionType } from './types';

export type QaRecordSource = 'practice' | 'quiz';
export type QaRecordKind = 'explain' | 'ask';

export type QaRecord = {
  id: number;
  questionId: number;
  documentId: number;
  documentName: string;
  questionType: QuestionType;
  questionStem: string;
  questionLocation: string;
  kind: QaRecordKind;
  source: QaRecordSource;
  confusion: string;
  answer: string;
  createdAt: string;
};

export type QaRecordDocument = {
  id: number;
  name: string;
  count: number;
};

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;

type QaRecordRow = {
  id: number;
  questionId: number;
  documentId: number;
  documentName: string;
  questionType: string;
  questionStem: string;
  questionLocation: string;
  kind: string;
  source: string;
  confusion: string;
  answer: string;
  createdAt: string;
};

/** AI 问答记录列表（含题目与资料信息），默认最近 100 条、最多 200 条，可按资料过滤。 */
export function listQaRecords(input?: { documentId?: number | null; limit?: number }): QaRecord[] {
  const documentId =
    typeof input?.documentId === 'number' && Number.isInteger(input.documentId) && input.documentId > 0
      ? input.documentId
      : null;
  const rawLimit = input?.limit;
  const limit =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit)
      ? Math.min(Math.max(1, Math.floor(rawLimit)), MAX_LIMIT)
      : DEFAULT_LIMIT;

  const scopeSql = documentId ? ' AND r.document_id = ?' : '';
  const params: Array<number> = documentId ? [documentId, limit] : [limit];

  const rows = getDb()
    .prepare(
      `SELECT r.id,
              r.question_id AS questionId,
              r.document_id AS documentId,
              COALESCE(NULLIF(TRIM(d.group_alias), ''), d.filename) AS documentName,
              q.type AS questionType,
              q.stem AS questionStem,
              q.location AS questionLocation,
              r.kind,
              r.source,
              r.confusion,
              r.answer,
              r.created_at AS createdAt
         FROM ai_qa_records r
         JOIN questions q ON q.id = r.question_id
         JOIN documents d ON d.id = r.document_id
        WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL${scopeSql}
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT ?`,
    )
    .all(...params) as QaRecordRow[];

  return rows.map((row) => ({
    id: row.id,
    questionId: row.questionId,
    documentId: row.documentId,
    documentName: row.documentName,
    questionType: row.questionType as QuestionType,
    questionStem: row.questionStem,
    questionLocation: row.questionLocation,
    kind: row.kind === 'ask' ? 'ask' : 'explain',
    source: row.source === 'quiz' ? 'quiz' : 'practice',
    confusion: row.confusion,
    answer: row.answer,
    createdAt: row.createdAt,
  }));
}

/** 有 AI 问答记录的文档及条数（按文档 id 升序）。 */
export function listQaRecordDocuments(): QaRecordDocument[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id,
              COALESCE(NULLIF(TRIM(d.group_alias), ''), d.filename) AS name,
              COUNT(*) AS count
         FROM ai_qa_records r
         JOIN questions q ON q.id = r.question_id
         JOIN documents d ON d.id = r.document_id
        WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL
        GROUP BY d.id
        ORDER BY d.id ASC`,
    )
    .all() as Array<{ id: number; name: string; count: number }>;
  return rows;
}
