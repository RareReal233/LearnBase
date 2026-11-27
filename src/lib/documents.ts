import { getDb } from './db';
import type { DocumentParseStatus, ParsedPassage } from './parse/types';

export type DocumentSummary = {
  id: number;
  filename: string;
  mime: string;
  size: number;
  createdAt: string;
  passageCount: number;
  status: DocumentParseStatus;
  filePath: string | null;
  /** 知识库/题库的分组显示名；为空时回退 filename。 */
  groupAlias: string | null;
};

export type DocumentDetail = {
  document: DocumentSummary;
  passages: Array<{ id: number; ordinal: number; location: string; content: string }>;
};

type DocumentRow = {
  id: number;
  filename: string;
  mime: string;
  size: number;
  file_path: string | null;
  status: string;
  group_alias: string | null;
  created_at: string;
  passage_count: number;
};

function toSummary(row: DocumentRow): DocumentSummary {
  return {
    id: row.id,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at,
    passageCount: row.passage_count,
    status: row.status === 'original_only' ? 'original_only' : 'parsed',
    filePath: row.file_path,
    groupAlias: row.group_alias,
  };
}

export function listDocuments(): DocumentSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id, d.filename, d.mime, d.size, d.file_path, d.status, d.group_alias, d.created_at,
              COUNT(p.id) AS passage_count
         FROM documents d
         LEFT JOIN raw_passages p ON p.document_id = d.id
        WHERE d.deleted_at IS NULL
        GROUP BY d.id
        ORDER BY d.id DESC`,
    )
    .all() as DocumentRow[];

  return rows.map(toSummary);
}

/** 知识库分组：包含已删除但仍保留知识点的文档（用于标注「文档已删除」）。 */
export function listDocumentsForKnowledge(): DocumentSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id, d.filename, d.mime, d.size, d.file_path, d.status, d.group_alias, d.created_at,
              COUNT(p.id) AS passage_count
         FROM documents d
         LEFT JOIN raw_passages p ON p.document_id = d.id
        WHERE d.deleted_at IS NULL
           OR EXISTS (
             SELECT 1 FROM knowledge_points k
              WHERE k.document_id = d.id AND k.deleted_at IS NULL
           )
        GROUP BY d.id
        ORDER BY d.id DESC`,
    )
    .all() as DocumentRow[];

  return rows.map(toSummary);
}

export function getDocumentDetail(id: number): DocumentDetail | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT d.id, d.filename, d.mime, d.size, d.file_path, d.status, d.group_alias, d.created_at,
              COUNT(p.id) AS passage_count
         FROM documents d
         LEFT JOIN raw_passages p ON p.document_id = d.id
        WHERE d.id = ? AND d.deleted_at IS NULL
        GROUP BY d.id`,
    )
    .get(id) as DocumentRow | undefined;

  if (!row) return null;

  const passages = db
    .prepare(
      `SELECT id, ordinal, location, content
         FROM raw_passages
        WHERE document_id = ?
        ORDER BY ordinal ASC`,
    )
    .all(id) as Array<{ id: number; ordinal: number; location: string; content: string }>;

  return { document: toSummary(row), passages };
}

/**
 * 在同一个事务内写入文档与全部段落：任一写入失败都会回滚，
 * 保证解析失败或写库异常时不会留下残缺的 documents 行。
 * 原文件落盘后再由调用方回填 file_path。
 */
export function insertParsedDocument(input: {
  filename: string;
  mime: string;
  size: number;
  status: DocumentParseStatus;
  passages: ParsedPassage[];
}): number {
  const db = getDb();

  const run = db.transaction((data: typeof input) => {
    const info = db
      .prepare(
        `INSERT INTO documents (filename, mime, size, file_path, status, created_at)
         VALUES (?, ?, ?, NULL, ?, ?)`,
      )
      .run(data.filename, data.mime, data.size, data.status, new Date().toISOString());

    const documentId = Number(info.lastInsertRowid);
    const insertPassage = db.prepare(
      'INSERT INTO raw_passages (document_id, ordinal, content, location) VALUES (?, ?, ?, ?)',
    );

    for (const passage of data.passages) {
      insertPassage.run(documentId, passage.ordinal, passage.content, passage.location);
    }

    return documentId;
  });

  return run(input);
}

export function updateDocumentFilePath(documentId: number, filePath: string): void {
  getDb().prepare('UPDATE documents SET file_path = ? WHERE id = ?').run(filePath, documentId);
}

/** 仅修改知识库/题库的分组显示名，不改原文件名；null 表示恢复为文件名。 */
export function setDocumentGroupAlias(documentId: number, groupAlias: string | null): boolean {
  const info = getDb()
    .prepare('UPDATE documents SET group_alias = ? WHERE id = ? AND deleted_at IS NULL')
    .run(groupAlias, documentId);
  return info.changes > 0;
}

/** 导入失败时回滚文档（raw_passages 由外键级联删除）。 */
export function deleteDocument(documentId: number): void {
  getDb().prepare('DELETE FROM documents WHERE id = ?').run(documentId);
}

export function getDocumentFileInfo(
  documentId: number,
): { id: number; filename: string; filePath: string | null; status: DocumentParseStatus; size: number } | null {
  const row = getDb()
    .prepare('SELECT id, filename, file_path, status, size FROM documents WHERE id = ? AND deleted_at IS NULL')
    .get(documentId) as
    | { id: number; filename: string; file_path: string | null; status: string; size: number }
    | undefined;

  if (!row) return null;

  return {
    id: row.id,
    filename: row.filename,
    filePath: row.file_path,
    status: row.status === 'original_only' ? 'original_only' : 'parsed',
    size: row.size,
  };
}
