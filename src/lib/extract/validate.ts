import { ExtractionParseError, MAX_CONTENT_LENGTH, type ValidKnowledgePoint } from './types';

/**
 * 解析 AI 返回内容为数组。非法 JSON 时做一次容错（去代码块 / 截取方括号区间），
 * 仍失败则抛 ExtractionParseError，由调用方按「本批不写库」处理。
 */
export function parseExtractionJson(raw: string): unknown[] {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (withoutFence !== trimmed) candidates.push(withoutFence);

  const start = trimmed.indexOf('[');
  const end = trimmed.lastIndexOf(']');
  if (start >= 0 && end > start) {
    candidates.push(trimmed.slice(start, end + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // 尝试下一个候选
    }
  }

  throw new ExtractionParseError('AI 返回内容不是合法的 JSON 数组，本批未写入任何知识点。');
}

function normalizeLocation(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .replace(/^[[\]"']+/, '')
    .replace(/[[\]"']+$/, '')
    .trim();
}

export type ValidationOutcome = {
  accepted: ValidKnowledgePoint[];
  skipped: number;
};

/**
 * 落库前校验：
 * - title / content 为空、content 超 300 字、location 不在本批位置集合中 → 计入 skipped；
 * - 同一批内 location + content 重复 → 计入 skipped。
 */
export function validateExtractedItems(
  items: unknown[],
  allowedLocations: Set<string>,
): ValidationOutcome {
  const accepted: ValidKnowledgePoint[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const item of items) {
    if (!item || typeof item !== 'object') {
      skipped += 1;
      continue;
    }

    const record = item as Record<string, unknown>;
    const title = typeof record.title === 'string' ? record.title.trim() : '';
    const content = typeof record.content === 'string' ? record.content.trim() : '';
    const location = normalizeLocation(record.location);

    if (!title || !content || !allowedLocations.has(location)) {
      skipped += 1;
      continue;
    }

    if (content.length > MAX_CONTENT_LENGTH) {
      skipped += 1;
      continue;
    }

    const dedupeKey = `${location}\u0000${content}`;
    if (seen.has(dedupeKey)) {
      skipped += 1;
      continue;
    }

    seen.add(dedupeKey);
    accepted.push({ title, content, location });
  }

  return { accepted, skipped };
}
