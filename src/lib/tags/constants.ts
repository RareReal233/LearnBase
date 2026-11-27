/** 认知标签常量：后续可扩展，但写入与筛选只接受此列表内的值。 */
export const ITEM_TAGS = ['记忆', '理解', '应用'] as const;

export type ItemTag = (typeof ITEM_TAGS)[number];

export type TagItemType = 'knowledge_point' | 'question' | 'flashcard';

export const TAG_ITEM_TYPES: TagItemType[] = ['knowledge_point', 'question', 'flashcard'];

export function isItemTag(value: unknown): value is ItemTag {
  return typeof value === 'string' && (ITEM_TAGS as readonly string[]).includes(value);
}

export function isTagItemType(value: unknown): value is TagItemType {
  return typeof value === 'string' && (TAG_ITEM_TYPES as string[]).includes(value);
}

/** 去重、过滤未知标签，并保持常量顺序。 */
export function normalizeTags(values: unknown): ItemTag[] {
  if (!Array.isArray(values)) return [];
  const set = new Set(values.filter(isItemTag));
  return ITEM_TAGS.filter((tag) => set.has(tag));
}

/** 解析 URL 中的 `tag` 参数：支持重复参数与逗号分隔，非法值忽略。 */
export function parseTagsParam(value: string | string[] | undefined): ItemTag[] {
  if (!value) return [];
  const raw = Array.isArray(value) ? value : [value];
  return normalizeTags(raw.flatMap((item) => item.split(',').map((part) => part.trim())));
}
