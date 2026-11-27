import { getDb } from '../db';
import { loadAIConfig, requestCompletion } from '../ai/provider';
import type { BindingItemType } from './progress';

/**
 * AI 按章绑定：一次只处理一个章节点，把库中「尚未绑定到任何地图」的知识点/题目/闪卡
 * 建议绑定到该章下的小节/小节节点。只返回建议，确认后才写入。
 */

export type BindingCandidate = {
  itemType: BindingItemType;
  itemId: number;
  title: string;
  excerpt: string;
};

export type ChapterNodeOption = {
  id: number;
  level: 'section' | 'subsection';
  title: string;
};

export type BindingSuggestion = {
  nodeId: number;
  nodeTitle: string;
  itemType: BindingItemType;
  itemId: number;
  itemTitle: string;
  reason: string;
};

/** 章节点下的节/小节（用于限定建议与写入范围）。 */
export function chapterDescendants(
  nodes: Array<{ id: number; parentId: number | null; level: string; title: string }>,
  chapterId: number,
): ChapterNodeOption[] {
  const childrenOf = new Map<number, Array<{ id: number; level: string; title: string }>>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const list = childrenOf.get(node.parentId) ?? [];
    list.push({ id: node.id, level: node.level, title: node.title });
    childrenOf.set(node.parentId, list);
  }

  const result: ChapterNodeOption[] = [];
  const visit = (parentId: number): void => {
    for (const child of childrenOf.get(parentId) ?? []) {
      if (child.level !== 'section' && child.level !== 'subsection') continue;
      result.push({ id: child.id, level: child.level, title: child.title });
      visit(child.id);
    }
  };
  visit(chapterId);
  return result;
}

export class BindingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BindingError';
  }
}

const MAX_PER_TYPE = 60;
const MAX_SUGGESTIONS = 40;

/** 未绑定到任何地图、且未删除的知识点/题目/闪卡。 */
export function loadBindingCandidates(): BindingCandidate[] {
  const db = getDb();
  const candidates: BindingCandidate[] = [];

  const knowledge = db
    .prepare(
      `SELECT k.id, k.title, k.content
         FROM knowledge_points k
         JOIN documents d ON d.id = k.document_id
        WHERE k.deleted_at IS NULL AND d.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM map_node_bindings b
             WHERE b.item_type = 'knowledge' AND b.item_id = k.id
          )
        ORDER BY k.id DESC
        LIMIT ${MAX_PER_TYPE}`,
    )
    .all() as Array<{ id: number; title: string; content: string }>;
  for (const row of knowledge) {
    candidates.push({
      itemType: 'knowledge',
      itemId: row.id,
      title: row.title,
      excerpt: row.content.slice(0, 120),
    });
  }

  const questions = db
    .prepare(
      `SELECT q.id, q.stem
         FROM questions q
         JOIN documents d ON d.id = q.document_id
        WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM map_node_bindings b
             WHERE b.item_type = 'question' AND b.item_id = q.id
          )
        ORDER BY q.id DESC
        LIMIT ${MAX_PER_TYPE}`,
    )
    .all() as Array<{ id: number; stem: string }>;
  for (const row of questions) {
    candidates.push({
      itemType: 'question',
      itemId: row.id,
      title: row.stem.slice(0, 80),
      excerpt: row.stem.slice(0, 120),
    });
  }

  const flashcards = db
    .prepare(
      `SELECT f.id, f.front, f.back
         FROM flashcards f
        WHERE f.deleted_at IS NULL
          AND (
            f.source_kind = 'memory'
            OR (f.source_kind = 'knowledge_point' AND EXISTS (
              SELECT 1 FROM knowledge_points k JOIN documents d ON d.id = k.document_id
               WHERE k.id = f.source_id AND k.deleted_at IS NULL AND d.deleted_at IS NULL
            ))
            OR (f.source_kind = 'wrong_answer' AND EXISTS (
              SELECT 1 FROM wrong_answers w
                JOIN questions q ON q.id = w.question_id
                JOIN documents d ON d.id = q.document_id
               WHERE w.id = f.source_id AND q.deleted_at IS NULL AND d.deleted_at IS NULL
            ))
          )
          AND NOT EXISTS (
            SELECT 1 FROM map_node_bindings b
             WHERE b.item_type = 'flashcard' AND b.item_id = f.id
          )
        ORDER BY f.id DESC
        LIMIT ${MAX_PER_TYPE}`,
    )
    .all() as Array<{ id: number; front: string; back: string }>;
  for (const row of flashcards) {
    candidates.push({
      itemType: 'flashcard',
      itemId: row.id,
      title: row.front.slice(0, 80),
      excerpt: `${row.front} / ${row.back}`.slice(0, 120),
    });
  }

  return candidates;
}

/** 构造按章绑定提示词；只包含章节标题与条目摘要，不发送原文段落。 */
export function buildBindingPrompt(input: {
  subject: string;
  chapterTitle: string;
  nodes: ChapterNodeOption[];
  candidates: BindingCandidate[];
}): string {
  const typeLabel: Record<BindingItemType, string> = {
    knowledge: '知识点',
    question: '题目',
    flashcard: '闪卡',
  };

  return [
    '你是学习地图绑定助手。请把下列学习条目绑定到本章最合适的小节/小节下。',
    `学科：${input.subject}`,
    `当前章：${input.chapterTitle}`,
    '可绑定的节点（只能从这些节点中选择）：',
    JSON.stringify(input.nodes),
    '待绑定条目（每条最多绑定一次，只能从这些条目中选择）：',
    JSON.stringify(
      input.candidates.map((item) => ({
        type: typeLabel[item.itemType],
        itemType: item.itemType,
        itemId: item.itemId,
        text: item.excerpt || item.title,
      })),
    ),
    '要求：只绑定内容确实相关的小节；没有把握的不要绑定；每个条目最多出现一次。',
    '只输出 JSON 数组，不要代码块或解释：',
    '[{"nodeId":1,"itemType":"question","itemId":12,"reason":"一句话理由"}]',
  ].join('\n');
}

function extractJsonArray(text: string): unknown[] | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();

  try {
    const data = JSON.parse(trimmed) as unknown;
    return Array.isArray(data) ? data : null;
  } catch {
    const start = trimmed.indexOf('[');
    const end = trimmed.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        const data = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
        return Array.isArray(data) ? data : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** 解析并校验 AI 建议：节点必须属于本章、条目必须存在且去重。 */
export function parseBindingSuggestions(
  text: string,
  input: { nodes: ChapterNodeOption[]; candidates: BindingCandidate[] },
): BindingSuggestion[] {
  const data = extractJsonArray(text);
  if (!data) {
    throw new BindingError('AI 返回内容解析失败，请重试。');
  }

  const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
  const candidateByKey = new Map(
    input.candidates.map((item) => [`${item.itemType}:${item.itemId}`, item]),
  );

  const seen = new Set<string>();
  const suggestions: BindingSuggestion[] = [];

  for (const entry of data) {
    if (suggestions.length >= MAX_SUGGESTIONS) break;
    if (!entry || typeof entry !== 'object') continue;
    const nodeId = Number((entry as { nodeId?: unknown }).nodeId);
    const itemType = String((entry as { itemType?: unknown }).itemType ?? '');
    const itemId = Number((entry as { itemId?: unknown }).itemId);
    if (!Number.isInteger(nodeId) || !Number.isInteger(itemId)) continue;

    const node = nodeById.get(nodeId);
    if (!node) continue;
    if (itemType !== 'knowledge' && itemType !== 'question' && itemType !== 'flashcard') continue;

    const candidate = candidateByKey.get(`${itemType}:${itemId}`);
    if (!candidate) continue;

    const key = `${nodeId}:${itemType}:${itemId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    suggestions.push({
      nodeId,
      nodeTitle: node.title,
      itemType: itemType as BindingItemType,
      itemId,
      itemTitle: candidate.title,
      reason: String((entry as { reason?: unknown }).reason ?? '').trim().slice(0, 120),
    });
  }

  return suggestions;
}

/** 调用模型生成一章的绑定建议（只读，不写库）。 */
export async function suggestBindings(input: {
  subject: string;
  chapterTitle: string;
  nodes: ChapterNodeOption[];
  candidates: BindingCandidate[];
}): Promise<BindingSuggestion[]> {
  if (input.nodes.length === 0) {
    throw new BindingError('该章下没有可绑定的小节，请先补充节点。');
  }
  if (input.candidates.length === 0) {
    throw new BindingError('库中没有可绑定的知识点/题目/闪卡。');
  }

  const config = loadAIConfig();
  const result = await requestCompletion(
    config,
    buildBindingPrompt(input),
    { maxTokens: 2000, timeoutMs: 60_000 },
  );

  return parseBindingSuggestions(result.text, {
    nodes: input.nodes,
    candidates: input.candidates,
  });
}

/** 写入确认后的绑定（节点/条目不存在或重复时跳过）。 */
export function insertBindings(
  mapId: number,
  input: Array<{ nodeId: number; itemType: BindingItemType; itemId: number }>,
): number {
  if (input.length === 0) return 0;
  const db = getDb();

  const nodeIds = new Set(
    (
      db
        .prepare('SELECT id FROM map_nodes WHERE map_id = ? AND deleted_at IS NULL')
        .all(mapId) as Array<{ id: number }>
    ).map((row) => row.id),
  );

  const existsOf = (itemType: BindingItemType, itemId: number): boolean => {
    if (itemType === 'knowledge') {
      return Boolean(
        db
          .prepare(
            `SELECT 1 AS ok FROM knowledge_points k JOIN documents d ON d.id = k.document_id
              WHERE k.id = ? AND k.deleted_at IS NULL AND d.deleted_at IS NULL`,
          )
          .get(itemId),
      );
    }
    if (itemType === 'question') {
      return Boolean(
        db
          .prepare(
            `SELECT 1 AS ok FROM questions q JOIN documents d ON d.id = q.document_id
              WHERE q.id = ? AND q.deleted_at IS NULL AND d.deleted_at IS NULL`,
          )
          .get(itemId),
      );
    }
    return Boolean(
      db.prepare('SELECT 1 AS ok FROM flashcards WHERE id = ? AND deleted_at IS NULL').get(itemId),
    );
  };

  const insert = db.prepare(
    `INSERT OR IGNORE INTO map_node_bindings (node_id, item_type, item_id)
     VALUES (?, ?, ?)`,
  );

  let added = 0;
  const run = db.transaction(() => {
    for (const binding of input) {
      if (!nodeIds.has(binding.nodeId)) continue;
      if (!existsOf(binding.itemType, binding.itemId)) continue;
      added += insert.run(binding.nodeId, binding.itemType, binding.itemId).changes;
    }
  });
  run();
  return added;
}
