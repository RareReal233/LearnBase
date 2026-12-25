import { createHash } from 'node:crypto';
import { loadAIConfig, requestCompletion } from '../ai/provider';
import { getDb } from '../db';
import {
  loadExplainContext,
  originalPassages,
  MAX_CONTEXT_CHARS,
  type ExplainQuestionRow,
  type QaRecordSource,
} from './explain';
import { formatAnswer, type QuestionAnswer } from './types';

const MAX_SUBJECTIVE_ANSWER = 4000;
const MAX_CONFUSION_CHARS = 500;
const MAX_ASK_OUTPUT = 2000;

export class QuestionTutoringError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'QuestionTutoringError';
    this.status = status;
  }
}

export type SubjectiveVerdict = 'mastered' | 'partial' | 'not_mastered';

export type SubjectiveGradeResult = {
  verdict: SubjectiveVerdict;
  verdictLabel: '掌握' | '部分掌握' | '未掌握';
  gaps: string;
  correction: string;
  cached: boolean;
  mappedGrade: 2 | 4 | 5;
  mappedCorrect: boolean;
  mappingNote: string;
};

const VERDICT_LABELS: Record<SubjectiveVerdict, '掌握' | '部分掌握' | '未掌握'> = {
  mastered: '掌握',
  partial: '部分掌握',
  not_mastered: '未掌握',
};

const VERDICT_MAPPING: Record<
  SubjectiveVerdict,
  { mappedGrade: 2 | 4 | 5; mappedCorrect: boolean; mappingNote: string }
> = {
  not_mastered: {
    mappedGrade: 2,
    mappedCorrect: false,
    mappingNote: '未掌握：按没答对处理，进入错题本（对应四档「忘记」）',
  },
  partial: {
    mappedGrade: 4,
    mappedCorrect: true,
    mappingNote: '部分掌握：按答对处理（对应四档「记得」）',
  },
  mastered: {
    mappedGrade: 5,
    mappedCorrect: true,
    mappingNote: '掌握：按答对处理（对应四档「轻松」）',
  },
};

function isSubjectiveVerdict(value: unknown): value is SubjectiveVerdict {
  return value === 'mastered' || value === 'partial' || value === 'not_mastered';
}

function buildOptionsText(question: ExplainQuestionRow): string {
  return question.options?.length
    ? question.options.map((option, index) => `${String.fromCharCode(65 + index)}. ${option}`).join('\n')
    : '（无选项）';
}

function buildQuestionContext(question: ExplainQuestionRow): string {
  const kpText = question.kpContent?.trim()
    ? `知识点标题：${question.kpTitle ?? '（未命名）'}\n知识点内容：${question.kpContent.trim()}`
    : '';
  const passages = originalPassages(question).join('\n---\n');
  return [kpText, passages ? `原文段落：\n${passages}` : '']
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_CONTEXT_CHARS);
}

/** 去掉 ```json 围栏并截取首个 JSON 对象；解析失败返回 null。 */
function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  const candidates = [trimmed];
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    candidates.push(trimmed.slice(start, end + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // 尝试下一种截取方式
    }
  }
  return null;
}

function buildGradeResult(
  verdict: SubjectiveVerdict,
  gaps: string,
  correction: string,
  cached: boolean,
): SubjectiveGradeResult {
  const mapping = VERDICT_MAPPING[verdict];
  return {
    verdict,
    verdictLabel: VERDICT_LABELS[verdict],
    gaps,
    correction,
    cached,
    mappedGrade: mapping.mappedGrade,
    mappedCorrect: mapping.mappedCorrect,
    mappingNote: mapping.mappingNote,
  };
}

function buildGradePrompt(question: ExplainQuestionRow, studentAnswer: string): string {
  const optionsText = buildOptionsText(question);
  const correctText = formatAnswer({
    type: question.type,
    options: question.options,
    answer: question.answer,
  });
  const context = buildQuestionContext(question);
  return [
    '你是一位严格但诚实的阅卷老师。请根据参考答案与题目解析，判断学生这道主观题的掌握程度。',
    '',
    '题目信息：',
    `题型：${question.type}`,
    `题干：${question.stem}`,
    `选项：\n${optionsText}`,
    `参考答案：${correctText}`,
    `题目自带解析：${question.explanation?.trim() || '（无）'}`,
    context ? `关联知识点与原文：\n${context}` : '关联知识点与原文：（无）',
    '',
    '学生答案：',
    studentAnswer,
    '',
    '判定标准：',
    '- mastered（掌握）：核心要点齐全、表述准确，可直接判对；',
    '- partial（部分掌握）：答对部分要点或方向正确，但存在遗漏或小错；',
    '- not_mastered（未掌握）：关键要点缺失或理解错误，未达到答对标准。',
    '',
    '输出要求：',
    '只输出一个 JSON 对象，不要 Markdown、不要额外解释，格式严格如下：',
    '{"verdict":"mastered|partial|not_mastered","gaps":"漏了什么/错在哪，指出考生答案与参考答案具体差距","correction":"2-4 句纠正讲解"}',
  ].join('\n');
}

/**
 * 主观题 AI 判分：同一题同一作答文本命中缓存直接返回（不要求模型配置），
 * 未命中才调用模型并写入 ai_subjective_grades 缓存。
 */
export async function gradeSubjectiveAnswer(
  questionId: number,
  answerText: string,
): Promise<SubjectiveGradeResult> {
  if (!Number.isInteger(questionId) || questionId <= 0) {
    throw new QuestionTutoringError('无效的习题 ID。', 400);
  }
  if (typeof answerText !== 'string') {
    throw new QuestionTutoringError('请填写你的答案。', 400);
  }
  const trimmedAnswer = answerText.trim();
  if (!trimmedAnswer) {
    throw new QuestionTutoringError('请填写你的答案。', 400);
  }
  if (trimmedAnswer.length > MAX_SUBJECTIVE_ANSWER) {
    throw new QuestionTutoringError(`答案过长（最多 ${MAX_SUBJECTIVE_ANSWER} 字）。`, 400);
  }

  const question = loadExplainContext(questionId);
  if (!question) {
    throw new QuestionTutoringError('题目不存在或已删除，无法判分。', 404);
  }

  const db = getDb();
  const answerHash = createHash('sha256')
    .update(`${questionId}\n${trimmedAnswer}`)
    .digest('hex');

  const cachedRow = db
    .prepare(
      'SELECT verdict, gaps, correction FROM ai_subjective_grades WHERE question_id = ? AND answer_hash = ?',
    )
    .get(questionId, answerHash) as
    | { verdict: string; gaps: string; correction: string }
    | undefined;
  if (cachedRow && isSubjectiveVerdict(cachedRow.verdict)) {
    return buildGradeResult(cachedRow.verdict, cachedRow.gaps, cachedRow.correction, true);
  }

  const config = loadAIConfig();
  const result = await requestCompletion(config, buildGradePrompt(question, trimmedAnswer), {
    maxTokens: 900,
    timeoutMs: 60_000,
  });
  const parsed = extractJsonObject(result.text);
  if (!parsed || !isSubjectiveVerdict(parsed.verdict)) {
    throw new QuestionTutoringError('AI 未返回有效判分，请稍后重试。', 502);
  }
  const verdict = parsed.verdict;
  const gaps = typeof parsed.gaps === 'string' ? parsed.gaps.trim() : '';
  const correction = typeof parsed.correction === 'string' ? parsed.correction.trim() : '';

  db.prepare(
    `INSERT INTO ai_subjective_grades
       (question_id, answer_hash, answer_text, verdict, gaps, correction, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(question_id, answer_hash) DO UPDATE SET
       answer_text = excluded.answer_text,
       verdict = excluded.verdict,
       gaps = excluded.gaps,
       correction = excluded.correction,
       created_at = excluded.created_at`,
  ).run(
    questionId,
    answerHash,
    trimmedAnswer,
    verdict,
    gaps,
    correction,
    new Date().toISOString(),
  );

  return buildGradeResult(verdict, gaps, correction, false);
}

function buildHintPrompt(question: ExplainQuestionRow): string {
  const optionsText = buildOptionsText(question);
  const correctText = formatAnswer({
    type: question.type,
    options: question.options,
    answer: question.answer,
  });
  const context = buildQuestionContext(question);
  return [
    '你是一位耐心的学习辅导老师。学生正在做下面这道题，需要两级渐进提示，帮助学生自己想到答案。',
    '',
    '严禁泄露答案：',
    '- 绝不能说出正确答案、选项字母、判断题的结论、最终数值或最终结论。',
    '- 只给思考方向、应回看的定义/公式/步骤，或下一步该检查什么。',
    '- 两条提示都要保证学生仍需自己推理才能得出答案。',
    '',
    '题目信息（参考答案、解析与原文仅供你判断方向，绝不能出现在提示中）：',
    `题型：${question.type}`,
    `题干：${question.stem}`,
    `选项：\n${optionsText}`,
    `参考答案：${correctText}`,
    `题目自带解析：${question.explanation?.trim() || '（无）'}`,
    context ? `关联知识点与原文：\n${context}` : '关联知识点与原文：（无）',
    '',
    '输出要求：',
    '只输出一个 JSON 对象，不要 Markdown、不要额外解释，格式严格如下：',
    '{"hint1":"方向性提示","hint2":"更接近但仍不直接给答案的提示"}',
  ].join('\n');
}

/**
 * 两级渐进提示：按题缓存两条提示，缓存命中不要求模型配置；未命中才调用模型。
 */
export async function getQuestionHint(
  questionId: number,
  level: 1 | 2,
): Promise<{ hint: string; cached: boolean }> {
  if (!Number.isInteger(questionId) || questionId <= 0) {
    throw new QuestionTutoringError('无效的习题 ID。', 400);
  }
  if (level !== 1 && level !== 2) {
    throw new QuestionTutoringError('提示级别只能是 1 或 2。', 400);
  }

  const question = loadExplainContext(questionId);
  if (!question) {
    throw new QuestionTutoringError('题目不存在或已删除，无法生成提示。', 404);
  }

  const db = getDb();
  const cachedRow = db
    .prepare('SELECT hint_one AS hintOne, hint_two AS hintTwo FROM ai_question_hints WHERE question_id = ?')
    .get(questionId) as { hintOne: string; hintTwo: string } | undefined;
  if (cachedRow) {
    const hint = (level === 1 ? cachedRow.hintOne : cachedRow.hintTwo).trim();
    if (hint) return { hint, cached: true };
  }

  const config = loadAIConfig();
  const result = await requestCompletion(config, buildHintPrompt(question), {
    maxTokens: 600,
    timeoutMs: 60_000,
  });
  const parsed = extractJsonObject(result.text);
  const hintOne = typeof parsed?.hint1 === 'string' ? parsed.hint1.trim() : '';
  const hintTwo = typeof parsed?.hint2 === 'string' ? parsed.hint2.trim() : '';
  if (!hintOne || !hintTwo) {
    throw new QuestionTutoringError('AI 未返回有效提示，请稍后重试。', 502);
  }

  db.prepare(
    `INSERT INTO ai_question_hints (question_id, hint_one, hint_two, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(question_id) DO UPDATE SET
       hint_one = excluded.hint_one,
       hint_two = excluded.hint_two,
       created_at = excluded.created_at`,
  ).run(questionId, hintOne, hintTwo, new Date().toISOString());

  return { hint: level === 1 ? hintOne : hintTwo, cached: false };
}

function buildAskPrompt(
  question: ExplainQuestionRow,
  userAnswer: unknown,
  confusion: string,
): string {
  const optionsText = buildOptionsText(question);
  const correctText = formatAnswer({
    type: question.type,
    options: question.options,
    answer: question.answer,
  });
  const userText =
    userAnswer === null || userAnswer === undefined || userAnswer === ''
      ? '（未提供）'
      : formatAnswer({ type: question.type, options: question.options, answer: userAnswer as QuestionAnswer });
  const context = buildQuestionContext(question);
  return [
    '你是一位耐心的学习辅导老师。学生已经看过这道题的参考答案和解析，但仍有一些没弄懂的地方，请针对性地讲清楚。',
    '',
    '题目信息：',
    `题型：${question.type}`,
    `题干：${question.stem}`,
    `选项：\n${optionsText}`,
    `学生的作答：${userText}`,
    `正确答案：${correctText}`,
    `题目自带解析：${question.explanation?.trim() || '（无）'}`,
    context ? `关联知识点与原文：\n${context}` : '关联知识点与原文：（无）',
    '',
    confusion ? `学生说「哪里没懂」：${confusion}` : '学生说「哪里没懂」：（未填写，请把整道题讲透）',
    '',
    '输出要求：',
    '1. 用中文输出 2–6 句（可适当分段），不要 Markdown 标题，不要任何前后缀说明。',
    '2. 如果学生写明了「哪里没懂」，先直接解释这一点；如果没有填写，就把整道题整体讲透。',
    '3. 不要照抄或复述整段题目解析，用更易懂的说法讲清思路。',
    `4. 不超过 ${MAX_ASK_OUTPUT} 字，只输出回答正文。`,
  ].join('\n');
}

/**
 * 看懂答案后的 AI 追问：每次调用都写入 ai_qa_records（kind='ask'）；失败不写记录。
 */
export async function askQuestionAI(input: {
  questionId: number;
  userAnswer?: unknown;
  confusion?: string;
  source: 'practice' | 'quiz';
}): Promise<{ answer: string; recordId: number; createdAt: string }> {
  if (!Number.isInteger(input.questionId) || input.questionId <= 0) {
    throw new QuestionTutoringError('无效的习题 ID。', 400);
  }
  const source: QaRecordSource = input.source;
  if (source !== 'practice' && source !== 'quiz') {
    throw new QuestionTutoringError('source 只能是 practice 或 quiz。', 400);
  }

  let confusion = '';
  if (input.confusion !== undefined && input.confusion !== null) {
    if (typeof input.confusion !== 'string') {
      throw new QuestionTutoringError('哪里没懂必须是文字。', 400);
    }
    confusion = input.confusion.trim();
    if (confusion.length > MAX_CONFUSION_CHARS) {
      throw new QuestionTutoringError(`哪里没懂最多 ${MAX_CONFUSION_CHARS} 字。`, 400);
    }
  }

  const question = loadExplainContext(input.questionId);
  if (!question) {
    throw new QuestionTutoringError('题目不存在或已删除，无法回答。', 404);
  }

  const config = loadAIConfig();
  const result = await requestCompletion(config, buildAskPrompt(question, input.userAnswer, confusion), {
    maxTokens: 1200,
    timeoutMs: 60_000,
  });
  const answer = result.text.trim().slice(0, MAX_ASK_OUTPUT);
  if (!answer) {
    throw new QuestionTutoringError('AI 未返回有效回答，请稍后重试。', 502);
  }

  const createdAt = new Date().toISOString();
  const info = getDb()
    .prepare(
      `INSERT INTO ai_qa_records (question_id, document_id, kind, source, confusion, answer, created_at)
       VALUES (?, ?, 'ask', ?, ?, ?, ?)`,
    )
    .run(question.id, question.documentId, source, confusion, answer, createdAt);

  return { answer, recordId: Number(info.lastInsertRowid), createdAt };
}
