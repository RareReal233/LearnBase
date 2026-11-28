import { AIConfigError, AIRequestError, loadAIConfig, requestCompletion } from '../ai/provider';
import { redactSecret } from '../ai/settings';
import { QUESTION_TYPE_LABELS } from '../questions/types';
import type { QuestionAnswer, QuestionType } from '../questions/types';
import type { ExamCandidate } from './types';

/** 考试相关的 AI 调用：组卷选题与主观题评分（均由用户显式触发）。 */
export class ExamAIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExamAIError';
  }
}

/** 发送给模型的候选题目上限，避免 prompt 过大。 */
const MAX_PROMPT_CANDIDATES = 150;
const MAX_PROMPT_STEM = 120;

function answerToText(answer: QuestionAnswer | null): string {
  if (answer === null || answer === undefined) return '（未作答）';
  if (typeof answer === 'string') return answer.trim() || '（未作答）';
  if (typeof answer === 'boolean') return answer ? '正确' : '错误';
  if (typeof answer === 'number') return String(answer);
  return JSON.stringify(answer);
}

function shuffle<T>(items: T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

export function buildSelectionPrompt(candidates: ExamCandidate[], requested: number): string {
  const pool = shuffle(candidates).slice(0, MAX_PROMPT_CANDIDATES);
  const lines = pool.map(
    (item) =>
      `${item.id} | ${QUESTION_TYPE_LABELS[item.type]} | ${item.stem.replace(/\s+/g, ' ').slice(0, MAX_PROMPT_STEM)}`,
  );

  return [
    '你是组卷助手。请从下面列出的已发布题目中挑选出合适的题目组成一份考试。',
    `需要挑选 ${requested} 道题。`,
    '要求：尽量覆盖不同知识点与题型，优先选择题干完整、表达清晰的题目。',
    '只输出一个 JSON 数组，元素为题目 ID（数字），不要输出任何解释或其它文字。',
    '',
    '题目列表（格式：ID | 题型 | 题干）：',
    ...lines,
  ].join('\n');
}

/** 解析模型返回的题目 ID 数组；只保留候选范围内的 ID。 */
export function parseSelectedIds(text: string, allowedIds: Set<number>): number[] {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const picked: number[] = [];
  for (const value of parsed) {
    const id = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseInt(value, 10) : NaN;
    if (Number.isInteger(id) && allowedIds.has(id) && !picked.includes(id)) picked.push(id);
  }
  return picked;
}

export type ExamPickResult = {
  ids: number[];
  /** 无法完全按请求组卷时的提示文案；正常为 null。 */
  notice: string | null;
};

/**
 * AI 组卷：从候选题目中挑选指定数量。
 * 失败 / 数量不足时降级为随机抽题，并在 notice 中说明。
 */
export async function pickQuestionsWithAI(
  candidates: ExamCandidate[],
  requested: number,
): Promise<ExamPickResult> {
  if (candidates.length === 0) return { ids: [], notice: '所选范围内没有已发布的题目。' };

  const target = Math.min(requested, candidates.length);
  const notices: string[] = [];

  let picked: number[] = [];
  const allowed = new Set(candidates.map((item) => item.id));

  try {
    const config = loadAIConfig();
    const result = await requestCompletion(config, buildSelectionPrompt(candidates, target), {
      maxTokens: 1_000,
      timeoutMs: 60_000,
    });
    picked = parseSelectedIds(result.text, allowed);
  } catch (error) {
    if (error instanceof AIConfigError) {
      notices.push(`AI 组卷不可用（${error.message}）`);
    } else if (error instanceof AIRequestError) {
      const config = (() => {
        try {
          return loadAIConfig();
        } catch {
          return null;
        }
      })();
      const message = config ? redactSecret(error.message, config.apiKey) : error.message;
      notices.push(`AI 组卷失败（${message}）`);
    } else {
      notices.push('AI 组卷失败');
    }
    picked = [];
  }

  if (picked.length === 0) {
    const ids = shuffle(candidates)
      .slice(0, target)
      .map((item) => item.id);
    notices.push('已改为随机抽题。');
    return { ids, notice: notices.join('；') };
  }

  if (picked.length < target) {
    const aiPickedCount = picked.length;
    const remaining = shuffle(candidates.filter((item) => !picked.includes(item.id)));
    for (const item of remaining) {
      if (picked.length >= target) break;
      picked.push(item.id);
    }
    notices.push(`AI 只选出 ${aiPickedCount} 道，已随机补足到 ${target} 道。`);
  }

  if (requested > candidates.length) {
    notices.unshift(`可用已发布题目仅 ${candidates.length} 道，少于请求的 ${requested} 道。`);
  }

  return { ids: picked.slice(0, target), notice: notices.length > 0 ? notices.join('；') : null };
}

export type SubjectiveGradeInput = {
  type: QuestionType;
  stem: string;
  options: string[] | null;
  referenceAnswer: QuestionAnswer | null;
  userAnswer: QuestionAnswer | null;
};

export function buildGradingPrompt(input: SubjectiveGradeInput): string {
  const optionsText =
    input.options && input.options.length > 0
      ? `\n选项：${input.options.map((item, index) => `${String.fromCharCode(65 + index)}. ${item}`).join('；')}`
      : '';

  return [
    '你是一名严谨的阅卷老师，请根据题目、参考答案与考生作答给出评分。',
    '评分标准：要点完整且表述准确得 1 分；部分正确按完成度给 0 到 1 之间的小数；完全错误或未作答得 0 分。',
    '只输出一个 JSON 对象，格式为 {"score": 0.8, "reason": "评分理由"}，不要输出其它任何内容。',
    '',
    `题型：${QUESTION_TYPE_LABELS[input.type]}`,
    `题目：${input.stem}${optionsText}`,
    `参考答案：${answerToText(input.referenceAnswer)}`,
    `考生作答：${answerToText(input.userAnswer)}`,
  ].join('\n');
}

/** 解析评分 JSON；失败时抛 ExamAIError。 */
export function parseGradeResponse(text: string): { score: number; reason: string } {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new ExamAIError('AI 返回内容无法解析为评分结果。');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new ExamAIError('AI 返回内容无法解析为评分结果。');
  }
  if (!parsed || typeof parsed !== 'object') throw new ExamAIError('AI 返回内容无法解析为评分结果。');

  const record = parsed as { score?: unknown; reason?: unknown };
  const rawScore =
    typeof record.score === 'number'
      ? record.score
      : typeof record.score === 'string'
        ? Number.parseFloat(record.score)
        : NaN;
  if (!Number.isFinite(rawScore)) throw new ExamAIError('AI 未返回有效分数。');

  // 兼容模型输出 0–100 分数的情况。
  const normalized = rawScore > 1 && rawScore <= 100 ? rawScore / 100 : rawScore;
  const score = Math.max(0, Math.min(1, normalized));
  const reason =
    typeof record.reason === 'string' && record.reason.trim()
      ? record.reason.trim().slice(0, 500)
      : 'AI 未提供评分理由。';

  return { score, reason };
}

/** 主观题 AI 评分（显式触发）。 */
export async function gradeSubjectiveWithAI(input: SubjectiveGradeInput): Promise<{
  score: number;
  reason: string;
}> {
  const config = loadAIConfig();
  try {
    const result = await requestCompletion(config, buildGradingPrompt(input), {
      maxTokens: 500,
      timeoutMs: 60_000,
    });
    return parseGradeResponse(result.text);
  } catch (error) {
    if (error instanceof ExamAIError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new ExamAIError(redactSecret(message, config.apiKey));
  }
}
