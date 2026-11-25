import { getDb } from './db';
import type { ParsedPassage } from './parse/types';

export type DocumentSummary = {
  id: number;
  filename: string;
  mime: string;
  size: number;
  createdAt: string;
  passageCount: number;
};

export type DocumentDetail = {
  document: DocumentSummary;
  passages: Array<{ id: number; ordinal: number; location: string }>;
};

type DocumentRow = {
  id: number;
  filename: string;
  mime: string;
  size: number;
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
  };
}

export function listDocuments(): DocumentSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id, d.filename, d.mime, d.size, d.created_at,
              COUNT(p.id) AS passage_count
         FROM documents d
         LEFT JOIN raw_passages p ON p.document_id = d.id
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
      `SELECT d.id, d.filename, d.mime, d.size, d.created_at,
              COUNT(p.id) AS passage_count
         FROM documents d
         LEFT JOIN raw_passages p ON p.document_id = d.id
        WHERE d.id = ?
        GROUP BY d.id`,
    )
    .get(id) as DocumentRow | undefined;

  if (!row) return null;

  const passages = db
    .prepare(
      `SELECT id, ordinal, location
         FROM raw_passages
        WHERE document_id = ?
        ORDER BY ordinal ASC`,
    )
    .all(id) as Array<{ id: number; ordinal: number; location: string }>;

  return { document: toSummary(row), passages };
}

/**
 * 在同一个事务内写入文档与全部段落：任一写入失败都会回滚，
 * 保证解析失败或写库异常时不会留下残缺的 documents 行。
 */
export function insertParsedDocument(input: {
  filename: string;
  mime: string;
  size: number;
  passages: ParsedPassage[];
}): number {
  const db = getDb();

  const run = db.transaction((data: typeof input) => {
    const info = db
      .prepare('INSERT INTO documents (filename, mime, size, created_at) VALUES (?, ?, ?, ?)')
      .run(data.filename, data.mime, data.size, new Date().toISOString());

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
