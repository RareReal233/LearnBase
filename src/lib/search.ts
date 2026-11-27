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
          AND d.deleted_at IS NULL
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
        WHERE (k.title LIKE ? ESCAPE '\\' OR k.content LIKE ? ESCAPE '\\')
          AND k.deleted_at IS NULL
          AND d.deleted_at IS NULL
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
        WHERE (q.stem LIKE ? ESCAPE '\\'
           OR COALESCE(q.explanation, '') LIKE ? ESCAPE '\\'
           OR COALESCE(q.options, '') LIKE ? ESCAPE '\\')
          AND q.deleted_at IS NULL
          AND d.deleted_at IS NULL
        ORDER BY q.document_id DESC, q.id ASC
        LIMIT ${LIMIT}`,
    )
    .all(pattern, pattern, pattern) as QuestionHit[];

  return { passages, knowledge, questions };
}

export type GroupedSearchHit = {
  key: string;
  kind: 'passage' | 'knowledge' | 'question';
  documentId: number;
  location: string;
  title?: string;
  text: string;
  ordinal?: number;
};

export type SearchDocumentGroup = {
  documentId: number;
  filename: string;
  hits: GroupedSearchHit[];
};

export type GroupedSearchResults = {
  groups: SearchDocumentGroup[];
  counts: { passages: number; knowledge: number; questions: number; total: number };
};

/** 把三种命中合并后按资料分组，供搜索结果页使用。 */
export function searchGrouped(rawQuery: string, scope: SearchScope): GroupedSearchResults {
  const results = searchLibrary(rawQuery);
  const hits: GroupedSearchHit[] = [];

  if (scope === 'all' || scope === 'passages') {
    for (const hit of results.passages) {
      hits.push({
        key: `passage-${hit.id}`,
        kind: 'passage',
        documentId: hit.documentId,
        location: hit.location,
        text: hit.content,
        ordinal: hit.ordinal,
      });
    }
  }

  if (scope === 'all' || scope === 'knowledge') {
    for (const hit of results.knowledge) {
      hits.push({
        key: `knowledge-${hit.id}`,
        kind: 'knowledge',
        documentId: hit.documentId,
        location: hit.location,
        title: hit.title,
        text: hit.content,
      });
    }
  }

  if (scope === 'all' || scope === 'questions') {
    for (const hit of results.questions) {
      hits.push({
        key: `question-${hit.id}`,
        kind: 'question',
        documentId: hit.documentId,
        location: hit.location,
        text: hit.stem,
      });
    }
  }

  const map = new Map<number, SearchDocumentGroup>();
  const filenames = new Map<number, string>();
  for (const hit of results.passages) filenames.set(hit.documentId, hit.filename);
  for (const hit of results.knowledge) filenames.set(hit.documentId, hit.filename);
  for (const hit of results.questions) filenames.set(hit.documentId, hit.filename);

  for (const hit of hits) {
    const group = map.get(hit.documentId) ?? {
      documentId: hit.documentId,
      filename: filenames.get(hit.documentId) ?? `文档 ${hit.documentId}`,
      hits: [],
    };
    group.hits.push(hit);
    map.set(hit.documentId, group);
  }

  const kindOrder = { passage: 0, knowledge: 1, question: 2 } as const;
  const groups = [...map.values()]
    .sort((a, b) => b.documentId - a.documentId)
    .map((group) => ({
      ...group,
      hits: group.hits.sort(
        (a, b) => kindOrder[a.kind] - kindOrder[b.kind] || (a.ordinal ?? 0) - (b.ordinal ?? 0),
      ),
    }));

  return {
    groups,
    counts: {
      passages: results.passages.length,
      knowledge: results.knowledge.length,
      questions: results.questions.length,
      total: results.passages.length + results.knowledge.length + results.questions.length,
    },
  };
}

export function normalizeScope(value: string | string[] | undefined): SearchScope {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'passages' || raw === 'knowledge' || raw === 'questions') return raw;
  return 'all';
}

export function countResults(results: SearchResults): number {
  return results.passages.length + results.knowledge.length + results.questions.length;
}
