import { getDb } from '../db';
import { loadAIConfig, requestCompletion } from '../ai/provider';
import { normalizeTags, type ItemTag } from './constants';

export type TagSuggestion = { id: number; tags: ItemTag[] };

/** 支持 AI 打标签的条目类型；闪卡只取正面/背面摘要。 */
export type TagSourceType = 'knowledge_point' | 'question' | 'flashcard';

type TaggingSource = {
  id: number;
  kind: '知识点' | '题目' | '闪卡';
  text: string;
};

export class TagSuggestionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TagSuggestionError';
  }
}

/**
 * 读取待打标签条目的最小文本：知识点标题+内容摘要，题目只取题干。
 * 仅允许未删除且来源文档未删除的条目，避免把回收站内容发往模型。
 */
export function loadTaggingSources(itemType: TagSourceType, ids: number[]): TaggingSource[] {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(', ');
  const db = getDb();

  if (itemType === 'flashcard') {
    const rows = db
      .prepare(
        `SELECT f.id, f.front, f.back
           FROM flashcards f
          WHERE f.id IN (${placeholders})
            AND f.deleted_at IS NULL
            AND (
              f.source_kind = 'memory'
              OR (f.source_kind = 'knowledge_point' AND EXISTS (
                SELECT 1 FROM knowledge_points k
                  JOIN documents d ON d.id = k.document_id
                 WHERE k.id = f.source_id AND k.deleted_at IS NULL AND d.deleted_at IS NULL
              ))
              OR (f.source_kind = 'wrong_answer' AND EXISTS (
                SELECT 1 FROM wrong_answers w
                  JOIN questions q ON q.id = w.question_id
                  JOIN documents d ON d.id = q.document_id
                 WHERE w.id = f.source_id AND q.deleted_at IS NULL AND d.deleted_at IS NULL
              ))
            )`,
      )
      .all(...ids) as Array<{ id: number; front: string; back: string }>;

    return rows.map((row) => ({
      id: row.id,
      kind: '闪卡' as const,
      text: `正面：${row.front}；背面：${row.back}`.slice(0, 200),
    }));
  }

  if (itemType === 'knowledge_point') {
    const rows = db
      .prepare(
        `SELECT k.id, k.title, k.content
           FROM knowledge_points k
           JOIN documents d ON d.id = k.document_id
          WHERE k.id IN (${placeholders}) AND k.deleted_at IS NULL AND d.deleted_at IS NULL`,
      )
      .all(...ids) as Array<{ id: number; title: string; content: string }>;

    return rows.map((row) => ({
      id: row.id,
      kind: '知识点' as const,
      text: `${row.title}：${row.content}`.slice(0, 200),
    }));
  }

  const rows = db
    .prepare(
      `SELECT q.id, q.stem
         FROM questions q
         JOIN documents d ON d.id = q.document_id
        WHERE q.id IN (${placeholders}) AND q.deleted_at IS NULL AND d.deleted_at IS NULL`,
    )
    .all(...ids) as Array<{ id: number; stem: string }>;

  return rows.map((row) => ({
    id: row.id,
    kind: '题目' as const,
    text: row.stem.slice(0, 200),
  }));
}

/** 构造标签建议提示词；只包含标题/题干摘要，不附加原文全文。 */
export function buildTaggingPrompt(sources: TaggingSource[]): string {
  const payload = sources.map((source) => ({
    id: source.id,
    kind: source.kind,
    text: source.text,
  }));

  return [
    '你是学习内容标注助手。请为下列条目从「记忆」「理解」「应用」中选择 1–2 个认知标签：',
    '- 记忆：需要背诵、识记的事实、术语、公式或结论；',
    '- 理解：需要解释原理、因果关系或概念联系；',
    '- 应用：需要代入场景、计算、推理或解决具体问题。',
    '待标注条目（JSON）：',
    JSON.stringify(payload),
    '只输出 JSON 数组，不要输出解释或代码块，格式如：',
    '[{"id":1,"tags":["理解"]}]',
  ].join('\n');
}

/** 解析模型返回的 JSON 数组；容忍代码围栏与前后多余文字。 */
export function parseTagSuggestions(text: string, allowedIds: number[]): TagSuggestion[] {
  const allowed = new Set(allowedIds);
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();

  let data: unknown = null;
  try {
    data = JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('[');
    const end = trimmed.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        data = JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        data = null;
      }
    }
  }

  if (!Array.isArray(data)) {
    throw new TagSuggestionError('AI 返回内容解析失败，请重试。');
  }

  const map = new Map<number, ItemTag[]>();
  for (const entry of data) {
    if (!entry || typeof entry !== 'object') continue;
    const id = Number((entry as { id?: unknown }).id);
    if (!Number.isInteger(id) || !allowed.has(id) || map.has(id)) continue;
    const tags = normalizeTags((entry as { tags?: unknown }).tags).slice(0, 2);
    if (tags.length === 0) continue;
    map.set(id, tags);
  }

  return [...map.entries()].map(([id, tags]) => ({ id, tags }));
}

/**
 * 调用模型生成标签建议（只读，不写库）。
 * 所有 AI 调用复用 provider.requestCompletion，不另起实现。
 */
export async function suggestTags(
  itemType: TagSourceType,
  ids: number[],
): Promise<TagSuggestion[]> {
  const sources = loadTaggingSources(itemType, ids);
  if (sources.length === 0) return [];

  const config = loadAIConfig();
  const result = await requestCompletion(config, buildTaggingPrompt(sources), {
    maxTokens: 800,
    timeoutMs: 60_000,
  });

  return parseTagSuggestions(
    result.text,
    sources.map((source) => source.id),
  );
}
