import { getDb } from '../db';
import { softDeleteItem } from '../trash/repository';
import type { QuestionAnswer, QuestionDraft, QuestionView } from './types';

type QuestionDbRow = {
  id: number;
  knowledgePointId: number | null;
  type: string;
  stem: string;
  options: string | null;
  answer: string;
  explanation: string | null;
  location: string;
  status: string;
  favorited?: number;
  createdAt: string;
  kpTitle: string | null;
};

function safeParseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export type QuestionListItem = QuestionView & {
  documentId: number;
  filename: string;
  favorited: boolean;
  documentDeleted: boolean;
};

/** 习题页：全库习题（带文档名），按文档分组展示。 */
export function listAllQuestions(): QuestionListItem[] {
  const rows = getDb()
    .prepare(
      `SELECT q.id,
              q.document_id AS documentId,
              d.filename,
              q.knowledge_point_id AS knowledgePointId,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              q.location,
              q.status,
              q.favorited,
              q.created_at AS createdAt,
              k.title AS kpTitle,
              d.deleted_at AS documentDeleted
         FROM questions q
         JOIN documents d ON d.id = q.document_id
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
        WHERE q.deleted_at IS NULL
        ORDER BY q.document_id DESC, q.id ASC`,
    )
    .all() as Array<
    QuestionDbRow & { documentId: number; filename: string; documentDeleted: string | null }
  >;

  return rows.map((row) => ({
    id: row.id,
    documentId: row.documentId,
    filename: row.filename,
    documentDeleted: Boolean(row.documentDeleted),
    knowledgePointId: row.knowledgePointId ?? 0,
    type: row.type as QuestionView['type'],
    stem: row.stem,
    options: safeParseJson(row.options) as string[] | null,
    answer: safeParseJson(row.answer) as QuestionAnswer,
    explanation: row.explanation,
    location: row.location,
    status: row.status,
    favorited: Boolean(row.favorited),
    createdAt: row.createdAt,
    kpTitle: row.kpTitle ?? '（知识点已删除）',
  }));
}

export function listQuestions(documentId: number): QuestionView[] {
  const rows = getDb()
    .prepare(
      `SELECT q.id,
              q.knowledge_point_id AS knowledgePointId,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              q.location,
              q.status,
              q.created_at AS createdAt,
              k.title AS kpTitle
         FROM questions q
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
        WHERE q.document_id = ? AND q.deleted_at IS NULL
        ORDER BY q.id ASC`,
    )
    .all(documentId) as QuestionDbRow[];

  return rows.map((row) => ({
    id: row.id,
    knowledgePointId: row.knowledgePointId ?? 0,
    type: row.type as QuestionView['type'],
    stem: row.stem,
    options: safeParseJson(row.options) as string[] | null,
    answer: safeParseJson(row.answer) as QuestionAnswer,
    explanation: row.explanation,
    location: row.location,
    status: row.status,
    createdAt: row.createdAt,
    kpTitle: row.kpTitle ?? '（知识点已删除）',
  }));
}

/** 写入习题（status 固定 draft）；同文档 + 同知识点 + 同题干视为重复。 */
export function insertQuestions(
  documentId: number,
  items: QuestionDraft[],
): { inserted: number; skippedDuplicates: number } {
  const db = getDb();

  const exists = db.prepare(
    'SELECT 1 FROM questions WHERE document_id = ? AND knowledge_point_id = ? AND stem = ? AND deleted_at IS NULL LIMIT 1',
  );
  const insert = db.prepare(
    `INSERT INTO questions
       (document_id, knowledge_point_id, type, stem, options, answer, explanation, location, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
  );

  let inserted = 0;
  let skippedDuplicates = 0;

  const run = db.transaction(() => {
    const createdAt = new Date().toISOString();
    for (const item of items) {
      if (exists.get(documentId, item.knowledgePointId, item.stem)) {
        skippedDuplicates += 1;
        continue;
      }

      insert.run(
        documentId,
        item.knowledgePointId,
        item.type,
        item.stem,
        item.options ? JSON.stringify(item.options) : null,
        JSON.stringify(item.answer),
        item.explanation,
        item.location,
        createdAt,
      );
      inserted += 1;
    }
  });

  run();
  return { inserted, skippedDuplicates };
}

export function setQuestionStatus(id: number, status: 'draft' | 'published'): boolean {
  const info = getDb()
    .prepare('UPDATE questions SET status = ? WHERE id = ? AND deleted_at IS NULL')
    .run(status, id);
  return info.changes > 0;
}

/** 收藏是题目属性，题库与错题本共享同一标记。 */
export function setQuestionFavorited(id: number, favorited: boolean): boolean {
  const info = getDb()
    .prepare('UPDATE questions SET favorited = ? WHERE id = ? AND deleted_at IS NULL')
    .run(favorited ? 1 : 0, id);
  return info.changes > 0;
}

/** 软删除题目（进回收站，错题闪卡同步暂停）。 */
export function deleteQuestion(id: number): boolean {
  return softDeleteItem('question', id).ok;
}

/** 批量发布 / 退回。 */
export function setQuestionsStatus(ids: number[], status: 'draft' | 'published'): number {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(', ');
  const info = getDb()
    .prepare(`UPDATE questions SET status = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`)
    .run(status, ...ids);
  return info.changes;
}

/** 批量软删除。 */
export function deleteQuestions(ids: number[]): number {
  let deleted = 0;
  for (const id of ids) {
    if (softDeleteItem('question', id).ok) deleted += 1;
  }
  return deleted;
}
