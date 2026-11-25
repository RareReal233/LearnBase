import { getDb } from './db';

export type SearchScope = 'all' | 'passages' | 'knowledge' | 'questions';

export type PassageHit = {
  id: number;
  documentId: number;
  filename: string;
  ordinal: number;
  location: string;
  content: string;
};

export type KnowledgeHit = {
  id: number;
  documentId: number;
  filename: string;
  title: string;
  content: string;
  location: string;
  status: string;
};

export type QuestionHit = {
  id: number;
  documentId: number;
  filename: string;
  stem: string;
  explanation: string | null;
  location: string;
  status: string;
};

export type SearchResults = {
  passages: PassageHit[];
  knowledge: KnowledgeHit[];
  questions: QuestionHit[];
};

const LIMIT = 40;

function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

/**
 * 全库搜索：原文 / 知识点 / 题目，使用 SQLite LIKE（转义 % _ \）。
 * 单次最多返回每组 40 条，按文档倒序、原文顺序排列。
 */
export function searchLibrary(rawQuery: string): SearchResults {
  const query = rawQuery.trim();
  if (!query) return { passages: [], knowledge: [], questions: [] };

  const pattern = likePattern(query);
  const db = getDb();

  const passages = db
    .prepare(
      `SELECT p.id,
              p.document_id AS documentId,
              d.filename,
              p.ordinal,
              p.location,
              p.content
         FROM raw_passages p
         JOIN documents d ON d.id = p.document_id
        WHERE p.content LIKE ? ESCAPE '\\'
        ORDER BY p.document_id DESC, p.ordinal ASC
        LIMIT ${LIMIT}`,
    )
    .all(pattern) as PassageHit[];

  const knowledge = db
    .prepare(
      `SELECT k.id,
              k.document_id AS documentId,
              d.filename,
              k.title,
              k.content,
              k.location,
              k.status
         FROM knowledge_points k
         JOIN documents d ON d.id = k.document_id
        WHERE k.title LIKE ? ESCAPE '\\' OR k.content LIKE ? ESCAPE '\\'
        ORDER BY k.document_id DESC, k.ordinal ASC
        LIMIT ${LIMIT}`,
    )
    .all(pattern, pattern) as KnowledgeHit[];

  const questions = db
    .prepare(
      `SELECT q.id,
              q.document_id AS documentId,
              d.filename,
              q.stem,
              q.explanation,
              q.location,
              q.status
         FROM questions q
         JOIN documents d ON d.id = q.document_id
        WHERE q.stem LIKE ? ESCAPE '\\'
           OR COALESCE(q.explanation, '') LIKE ? ESCAPE '\\'
           OR COALESCE(q.options, '') LIKE ? ESCAPE '\\'
        ORDER BY q.document_id DESC, q.id ASC
        LIMIT ${LIMIT}`,
    )
    .all(pattern, pattern, pattern) as QuestionHit[];

  return { passages, knowledge, questions };
}

export function normalizeScope(value: string | string[] | undefined): SearchScope {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'passages' || raw === 'knowledge' || raw === 'questions') return raw;
  return 'all';
}

export function countResults(results: SearchResults): number {
  return results.passages.length + results.knowledge.length + results.questions.length;
}
