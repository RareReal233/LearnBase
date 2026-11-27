import { getDb } from '../db';
import { softDeleteItem } from '../trash/repository';
import type { PassageForExtraction, ValidKnowledgePoint } from './types';

export type KnowledgePointRow = {
  id: number;
  ordinal: number;
  title: string;
  content: string;
  location: string;
  status: string;
  createdAt: string;
};

export function getExtractionSource(
  documentId: number,
): { filename: string; passages: PassageForExtraction[] } | null {
  const db = getDb();
  const document = db
    .prepare('SELECT filename FROM documents WHERE id = ? AND deleted_at IS NULL')
    .get(documentId) as { filename: string } | undefined;

  if (!document) return null;

  const passages = db
    .prepare(
      `SELECT ordinal, content, location
         FROM raw_passages
        WHERE document_id = ?
        ORDER BY ordinal ASC`,
    )
    .all(documentId) as PassageForExtraction[];

  return { filename: document.filename, passages };
}

export function listKnowledgePoints(documentId: number): KnowledgePointRow[] {
  return getDb()
    .prepare(
      `SELECT id, ordinal, title, content, location, status, created_at AS createdAt
         FROM knowledge_points
        WHERE document_id = ? AND deleted_at IS NULL
        ORDER BY ordinal ASC`,
    )
    .all(documentId) as KnowledgePointRow[];
}

/**
 * 批量写入知识点（status 固定 draft）。
 * 已存在相同 document_id + location + content 的条目会跳过并计入 skippedDuplicates。
 */
export function insertKnowledgePoints(
  documentId: number,
  items: ValidKnowledgePoint[],
): { inserted: number; skippedDuplicates: number } {
  const db = getDb();

  const exists = db.prepare(
    'SELECT 1 FROM knowledge_points WHERE document_id = ? AND location = ? AND content = ? AND deleted_at IS NULL LIMIT 1',
  );
  const nextOrdinal = db.prepare(
    'SELECT COALESCE(MAX(ordinal), -1) AS maxOrdinal FROM knowledge_points WHERE document_id = ?',
  );
  const insert = db.prepare(
    `INSERT INTO knowledge_points (document_id, ordinal, title, content, location, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'draft', ?)`,
  );

  let inserted = 0;
  let skippedDuplicates = 0;

  const run = db.transaction(() => {
    let ordinal =
      Number((nextOrdinal.get(documentId) as { maxOrdinal: number }).maxOrdinal) + 1;

    for (const item of items) {
      if (exists.get(documentId, item.location, item.content)) {
        skippedDuplicates += 1;
        continue;
      }

      insert.run(documentId, ordinal, item.title, item.content, item.location, new Date().toISOString());
      ordinal += 1;
      inserted += 1;
    }
  });

  run();
  return { inserted, skippedDuplicates };
}

/** 审核发布：draft ↔ published。 */
export function setKnowledgePointStatus(
  id: number,
  status: 'draft' | 'published',
): boolean {
  const info = getDb()
    .prepare('UPDATE knowledge_points SET status = ? WHERE id = ? AND deleted_at IS NULL')
    .run(status, id);
  return info.changes > 0;
}

/**
 * 审核编辑：同时更新标题与内容。
 * 为避免已发布内容被悄悄改写后继续用于出题，编辑后统一退回 draft，需重新发布。
 */
export function updateKnowledgePoint(
  id: number,
  input: { title: string; content: string },
): boolean {
  const info = getDb()
    .prepare("UPDATE knowledge_points SET title = ?, content = ?, status = 'draft' WHERE id = ? AND deleted_at IS NULL")
    .run(input.title, input.content, id);
  return info.changes > 0;
}

/** 软删除知识点（进回收站）。 */
export function deleteKnowledgePoint(id: number): boolean {
  return softDeleteItem('knowledge_point', id).ok;
}

export type PublishedKnowledgePoint = {
  id: number;
  title: string;
  content: string;
  location: string;
};

/** 习题生成只接受已发布知识点。 */
export function listPublishedKnowledgePoints(documentId: number): PublishedKnowledgePoint[] {
  return getDb()
    .prepare(
      `SELECT id, title, content, location
         FROM knowledge_points
        WHERE document_id = ? AND status = 'published' AND deleted_at IS NULL
          AND document_id IN (SELECT id FROM documents WHERE deleted_at IS NULL)
        ORDER BY ordinal ASC`,
    )
    .all(documentId) as PublishedKnowledgePoint[];
}

/** 批量发布 / 退回。 */
export function setKnowledgePointsStatus(ids: number[], status: 'draft' | 'published'): number {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(', ');
  const info = getDb()
    .prepare(`UPDATE knowledge_points SET status = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`)
    .run(status, ...ids);
  return info.changes;
}

/** 批量软删除。 */
export function deleteKnowledgePoints(ids: number[]): number {
  let deleted = 0;
  for (const id of ids) {
    if (softDeleteItem('knowledge_point', id).ok) deleted += 1;
  }
  return deleted;
}

export type KnowledgePointListItem = {
  id: number;
  documentId: number;
  filename: string;
  title: string;
  content: string;
  location: string;
  status: string;
  createdAt: string;
  documentDeleted: boolean;
};

/** 各文档已发布知识点数量（题库页生成习题入口使用）。 */
export function getPublishedKnowledgeCounts(): Record<number, number> {
  const rows = getDb()
    .prepare(
      `SELECT document_id AS documentId, COUNT(*) AS count
         FROM knowledge_points
        WHERE status = 'published' AND deleted_at IS NULL
          AND document_id IN (SELECT id FROM documents WHERE deleted_at IS NULL)
        GROUP BY document_id`,
    )
    .all() as Array<{ documentId: number; count: number }>;

  return Object.fromEntries(rows.map((row) => [row.documentId, row.count]));
}

/** 知识库页：全库知识点（带文档名），按文档分组展示。 */
export function listAllKnowledgePoints(): KnowledgePointListItem[] {
  const rows = getDb()
    .prepare(
      `SELECT k.id,
              k.document_id AS documentId,
              d.filename,
              k.title,
              k.content,
              k.location,
              k.status,
              k.created_at AS createdAt,
              d.deleted_at AS documentDeleted
         FROM knowledge_points k
         JOIN documents d ON d.id = k.document_id
        WHERE k.deleted_at IS NULL
        ORDER BY k.document_id DESC, k.ordinal ASC`,
    )
    .all() as Array<Omit<KnowledgePointListItem, 'documentDeleted'> & { documentDeleted: string | null }>;
  return rows.map((row) => ({ ...row, documentDeleted: Boolean(row.documentDeleted) }));
}
