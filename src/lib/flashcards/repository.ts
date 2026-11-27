import { getDb } from '@/lib/db';

export type FlashcardType = 'knowledge' | 'wrong' | 'memory';
export type FlashcardSourceKind = 'knowledge_point' | 'wrong_answer' | 'memory';

export type FlashcardItem = {
  id: number;
  type: FlashcardType;
  sourceKind: FlashcardSourceKind;
  sourceId: number | null;
  front: string;
  back: string;
  note: string | null;
  createdAt: string;
  documentId: number | null;
  filename: string | null;
  groupAlias: string | null;
  sourceTitle: string | null;
};

type FlashcardRow = {
  id: number;
  type: string;
  sourceKind: string;
  sourceId: number | null;
  front: string;
  back: string;
  note: string | null;
  createdAt: string;
  documentId: number | null;
  filename: string | null;
  groupAlias: string | null;
  sourceTitle: string | null;
};

const SELECT_FLASHCARDS = `
  SELECT f.id,
         f.type,
         f.source_kind AS sourceKind,
         f.source_id AS sourceId,
         f.front,
         f.back,
         f.note,
         f.created_at AS createdAt,
         COALESCE(k.document_id, w.document_id) AS documentId,
         d.filename,
         d.group_alias AS groupAlias,
         COALESCE(k.title, q.stem) AS sourceTitle
    FROM flashcards f
    LEFT JOIN knowledge_points k
      ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
    LEFT JOIN wrong_answers w
      ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
    LEFT JOIN questions q
      ON q.id = w.question_id
    LEFT JOIN documents d
      ON d.id = COALESCE(k.document_id, w.document_id)
`;

function toItem(row: FlashcardRow): FlashcardItem {
  return {
    id: row.id,
    type: row.type as FlashcardType,
    sourceKind: row.sourceKind as FlashcardSourceKind,
    sourceId: row.sourceId,
    front: row.front,
    back: row.back,
    note: row.note,
    createdAt: row.createdAt,
    documentId: row.documentId,
    filename: row.filename,
    groupAlias: row.groupAlias,
    sourceTitle: row.sourceTitle,
  };
}

export function listFlashcards(): FlashcardItem[] {
  const rows = getDb()
    .prepare(`${SELECT_FLASHCARDS} WHERE f.deleted_at IS NULL ORDER BY f.type ASC, f.id DESC`)
    .all() as FlashcardRow[];
  return rows.map(toItem);
}

export function getFlashcard(id: number): FlashcardItem | null {
  const row = getDb()
    .prepare(`${SELECT_FLASHCARDS} WHERE f.id = ? AND f.deleted_at IS NULL`)
    .get(id) as FlashcardRow | undefined;
  return row ? toItem(row) : null;
}

export function findFlashcardBySource(
  sourceKind: FlashcardSourceKind,
  sourceId: number,
): FlashcardItem | null {
  const row = getDb()
    .prepare(`${SELECT_FLASHCARDS} WHERE f.source_kind = ? AND f.source_id = ? AND f.deleted_at IS NULL`)
    .get(sourceKind, sourceId) as FlashcardRow | undefined;
  return row ? toItem(row) : null;
}

/** 知识库/错题本按钮用：已生成闪卡的 source id 集合。 */
export function listFlashcardSourceIds(sourceKind: FlashcardSourceKind): number[] {
  const rows = getDb()
    .prepare(
      'SELECT source_id AS sourceId FROM flashcards WHERE source_kind = ? AND source_id IS NOT NULL AND deleted_at IS NULL',
    )
    .all(sourceKind) as Array<{ sourceId: number }>;
  return rows.map((row) => row.sourceId);
}

export function createFlashcard(input: {
  type: FlashcardType;
  sourceKind: FlashcardSourceKind;
  sourceId: number | null;
  front: string;
  back: string;
  note: string | null;
}): number {
  const db = getDb();

  return db.transaction(() => {
    const now = new Date().toISOString();

    // 同来源的闪卡可能在回收站：重新生成时恢复并更新，避免唯一约束冲突。
    if (input.sourceKind !== 'memory' && input.sourceId !== null) {
      const existing = db
        .prepare(
          'SELECT id FROM flashcards WHERE source_kind = ? AND source_id = ?',
        )
        .get(input.sourceKind, input.sourceId) as { id: number } | undefined;
      if (existing) {
        db.prepare(
          `UPDATE flashcards SET front = ?, back = ?, note = ?, deleted_at = NULL WHERE id = ?`,
        ).run(input.front, input.back, input.note, existing.id);
        db.prepare(
          `INSERT INTO review_state (item_type, item_id, due_at)
           VALUES ('flashcard', ?, ?)
           ON CONFLICT(item_type, item_id) DO NOTHING`,
        ).run(existing.id, now);
        return existing.id;
      }
    }

    const info = db
      .prepare(
        `INSERT INTO flashcards (type, source_kind, source_id, front, back, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.type, input.sourceKind, input.sourceId, input.front, input.back, input.note, now);

    const id = Number(info.lastInsertRowid);
    // 新建闪卡即建立复习状态，首日到期（due_at = 当前时间）。
    db.prepare(
      `INSERT INTO review_state (item_type, item_id, due_at)
       VALUES ('flashcard', ?, ?)
       ON CONFLICT(item_type, item_id) DO NOTHING`,
    ).run(id, now);

    return id;
  })();
}

export function updateFlashcard(
  id: number,
  input: { front: string; back: string; note: string | null },
): boolean {
  const info = getDb()
    .prepare('UPDATE flashcards SET front = ?, back = ?, note = ? WHERE id = ? AND deleted_at IS NULL')
    .run(input.front, input.back, input.note, id);
  return info.changes > 0;
}

/** 软删除闪卡（进回收站，复习调度暂停但保留）。 */
export function deleteFlashcard(id: number): boolean {
  const info = getDb()
    .prepare('UPDATE flashcards SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
    .run(new Date().toISOString(), id);
  return info.changes > 0;
}
