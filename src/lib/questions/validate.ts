import type { KnowledgePointForQuestion } from './prompt';
import {
  isChoiceType,
  isQuestionType,
  type QuestionAnswer,
  type QuestionDraft,
} from './types';

const MAX_STEM_LENGTH = 500;
const MAX_EXPLANATION_LENGTH = 300;
const MAX_TEXT_ANSWER_LENGTH = 1000;

/** AI 返回内容无法解析为数组时抛出。 */
export class QuestionParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuestionParseError';
  }
}

/** 非法 JSON 时做一次容错（去代码块 / 截取方括号区间），仍失败则抛错。 */
export function parseQuestionsJson(raw: string): unknown[] {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (withoutFence !== trimmed) candidates.push(withoutFence);

  const start = trimmed.indexOf('[');
  const end = trimmed.lastIndexOf(']');
  if (start >= 0 && end > start) candidates.push(trimmed.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // 继续尝试下一个候选
    }
  }

  throw new QuestionParseError('AI 返回内容不是合法的 JSON 数组，本批未写入任何习题。');
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 选择题答案兼容 下标数字 / 选项字母 / 选项原文。 */
function parseOptionIndex(value: unknown, options: string[]): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 && value < options.length ? value : null;
  }
  if (typeof value !== 'string') return null;

  const text = value.trim();
  if (!text) return null;

  if (/^[A-Za-z]$/.test(text)) {
    const index = text.toUpperCase().charCodeAt(0) - 65;
    return index >= 0 && index < options.length ? index : null;
  }
  if (/^\d+$/.test(text)) {
    const index = Number(text);
    return index >= 0 && index < options.length ? index : null;
  }

  const matched = options.findIndex((option) => option === text);
  return matched >= 0 ? matched : null;
}

function parseBooleanAnswer(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return null;

  const text = value.trim().toLowerCase();
  if (['true', 't', '对', '正确', '是'].includes(text)) return true;
  if (['false', 'f', '错', '错误', '否'].includes(text)) return false;
  return null;
}

function buildAnswer(
  type: QuestionDraft['type'],
  rawAnswer: unknown,
  options: string[] | null,
): QuestionAnswer | null {
  if (type === 'single_choice') {
    return options ? parseOptionIndex(rawAnswer, options) : null;
  }

  if (type === 'multiple_choice') {
    if (!options || !Array.isArray(rawAnswer)) return null;
    const indices = new Set<number>();
    for (const item of rawAnswer) {
      const index = parseOptionIndex(item, options);
      if (index === null) return null;
      indices.add(index);
    }
    if (indices.size < 2) return null;
    return [...indices].sort((a, b) => a - b);
  }

  if (type === 'true_false') {
    return parseBooleanAnswer(rawAnswer);
  }

  const text = asText(rawAnswer);
  return text && text.length <= MAX_TEXT_ANSWER_LENGTH ? text : null;
}

export type QuestionValidationOutcome = {
  accepted: QuestionDraft[];
  skipped: number;
};

/**
 * 落库前校验：
 * - kpIndex 越界、题型未知、题干为空/过长、选择题选项/答案不合法 → skipped；
 * - 同一批内同一知识点的题干重复 → skipped。
 */
export function validateQuestionItems(
  items: unknown[],
  knowledgePoints: KnowledgePointForQuestion[],
  options?: { allowedTypes?: readonly QuestionDraft['type'][] },
): QuestionValidationOutcome {
  const accepted: QuestionDraft[] = [];
  const seen = new Set<string>();
  const allowedTypes = options?.allowedTypes;
  let skipped = 0;

  for (const item of items) {
    if (!item || typeof item !== 'object') {
      skipped += 1;
      continue;
    }

    const record = item as Record<string, unknown>;

    const rawIndex = record.kpIndex ?? record.index;
    const kpIndex = typeof rawIndex === 'number' ? rawIndex : Number(rawIndex);
    if (!Number.isInteger(kpIndex) || kpIndex < 0 || kpIndex >= knowledgePoints.length) {
      skipped += 1;
      continue;
    }
    const knowledgePoint = knowledgePoints[kpIndex];

    if (!isQuestionType(record.type)) {
      skipped += 1;
      continue;
    }
    const type = record.type;
    if (allowedTypes && !allowedTypes.includes(type)) {
      skipped += 1;
      continue;
    }

    const stem = asText(record.stem);
    if (!stem || stem.length > MAX_STEM_LENGTH) {
      skipped += 1;
      continue;
    }

    let options: string[] | null = null;
    if (isChoiceType(type)) {
      if (!Array.isArray(record.options)) {
        skipped += 1;
        continue;
      }
      const parsedOptions = record.options.map((option) => asText(option)).filter(Boolean);
      if (parsedOptions.length < 2 || parsedOptions.length > 6) {
        skipped += 1;
        continue;
      }
      options = parsedOptions;
    }

    const answer = buildAnswer(type, record.answer, options);
    if (answer === null) {
      skipped += 1;
      continue;
    }

    const dedupeKey = `${knowledgePoint.id}\u0000${stem}`;
    if (seen.has(dedupeKey)) {
      skipped += 1;
      continue;
    }
    seen.add(dedupeKey);

    const explanationText = asText(record.explanation);

    accepted.push({
      knowledgePointId: knowledgePoint.id,
      type,
      stem,
      options,
      answer,
      explanation: explanationText ? explanationText.slice(0, MAX_EXPLANATION_LENGTH) : null,
      location: knowledgePoint.location,
    });
  }

  return { accepted, skipped };
}
