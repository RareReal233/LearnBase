import { loadAIConfig, requestCompletion } from '../ai/provider';
import { getDb } from '../db';
import { formatAnswer, type QuestionAnswer, type QuestionType } from './types';

export const MAX_CONTEXT_CHARS = 4000;
const MAX_EXPLANATION_OUTPUT = 1500;

export type QaRecordSource = 'practice' | 'quiz';

export class QuestionExplainError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'QuestionExplainError';
    this.status = status;
  }
}

export type ExplainQuestionRow = {
  id: number;
  documentId: number;
  knowledgePointId: number | null;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  filename: string;
  kpTitle: string | null;
  kpContent: string | null;
};

export function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function getCachedExplanation(questionId: number): string | null {
  const row = getDb()
    .prepare('SELECT content FROM ai_explanations WHERE question_id = ?')
    .get(questionId) as { content: string } | undefined;
  return row?.content?.trim() || null;
}

function saveExplanation(questionId: number, content: string): void {
  getDb()
    .prepare(
      `INSERT INTO ai_explanations (question_id, content, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(question_id) DO UPDATE SET content = excluded.content, created_at = excluded.created_at`,
    )
    .run(questionId, content, new Date().toISOString());
}

export function loadExplainContext(questionId: number): ExplainQuestionRow | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT q.id,
              q.document_id AS documentId,
              q.knowledge_point_id AS knowledgePointId,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              q.location,
              d.filename,
              k.title AS kpTitle,
              k.content AS kpContent
         FROM questions q
         JOIN documents d ON d.id = q.document_id
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
        WHERE q.id = ? AND q.deleted_at IS NULL AND d.deleted_at IS NULL`,
    )
    .get(questionId) as
    | Omit<ExplainQuestionRow, 'options' | 'answer'> & { options: string | null; answer: string }
    | undefined;
  if (!row) return null;
  return {
    ...row,
    options: parseJson<string[]>(row.options),
    answer: parseJson<QuestionAnswer>(row.answer) ?? '',
  };
}

export function originalPassages(question: ExplainQuestionRow): string[] {
  const rows = getDb()
    .prepare(
      `SELECT content FROM raw_passages
        WHERE document_id = ? AND (location = ? OR location LIKE ?)
        ORDER BY ordinal ASC LIMIT 3`,
    )
    .all(question.documentId, question.location, `${question.location.split(' ')[0]} %`) as Array<{
    content: string;
  }>;
  return rows.map((row) => row.content.trim()).filter(Boolean);
}

function buildExplainPrompt(question: ExplainQuestionRow, userAnswer: unknown): string {
  const optionsText = question.options?.length
    ? question.options.map((option, index) => `${String.fromCharCode(65 + index)}. ${option}`).join('\n')
    : '（无选项）';
  const correctText = formatAnswer({
    type: question.type,
    options: question.options,
    answer: question.answer,
  });
  const userText = userAnswer === null || userAnswer === undefined
    ? '（未提供）'
    : formatAnswer({ type: question.type, options: question.options, answer: userAnswer as QuestionAnswer });

  const kpText = question.kpContent?.trim()
    ? `知识点标题：${question.kpTitle ?? '（未命名）'}\n知识点内容：${question.kpContent.trim()}`
    : '';
  const passages = originalPassages(question).join('\n---\n');
  const context = [kpText, passages ? `原文段落：\n${passages}` : ''].filter(Boolean).join('\n\n').slice(0, MAX_CONTEXT_CHARS);

  return [
    '你是一位耐心的学习辅导老师。学生在下面这道题上答错了，请针对“为什么错”和“这类题怎么做”做简短讲解。',
    '',
    '题目信息：',
    `题型：${question.type}`,
    `题干：${question.stem}`,
    `选项：\n${optionsText}`,
    `学生的答案：${userText}`,
    `正确答案：${correctText}`,
    `题目自带解析：${question.explanation?.trim() || '（无）'}`,
    context ? `关联知识点与原文：\n${context}` : '关联知识点与原文：（无）',
    '',
    '输出要求：',
    '1. 用中文输出 2–4 句话，不要分点、不要标题、不要 Markdown。',
    '2. 第一部分指出学生答案的问题或思路偏差（你为什么错），结合学生的具体答案说清原因。',
    '3. 第二部分给出这类题的解题思路或检查步骤（这类题怎么做）。',
    '4. 不要照搬或复述题目自带解析的原文，要用自己的话针对学生的错因讲解。',
    '5. 如果信息不足，不要编造知识点，直接说明关键判断依据。',
    '6. 只输出讲解正文，不要输出任何前后缀说明。',
  ].join('\n');
}

function hasExplainRecord(questionId: number): boolean {
  const row = getDb()
    .prepare("SELECT id FROM ai_qa_records WHERE question_id = ? AND kind = 'explain' LIMIT 1")
    .get(questionId);
  return Boolean(row);
}

function insertExplainRecord(question: ExplainQuestionRow, source: QaRecordSource, answer: string): void {
  getDb()
    .prepare(
      `INSERT INTO ai_qa_records (question_id, document_id, kind, source, confusion, answer, created_at)
       VALUES (?, ?, 'explain', ?, '', ?, ?)`,
    )
    .run(question.id, question.documentId, source, answer, new Date().toISOString());
}

/** 同一题只保留一条 explain 记录：已存在时更新正文，不重复插入。 */
function upsertExplainRecord(question: ExplainQuestionRow, source: QaRecordSource, answer: string): void {
  if (hasExplainRecord(question.id)) {
    getDb()
      .prepare("UPDATE ai_qa_records SET answer = ?, created_at = ? WHERE question_id = ? AND kind = 'explain'")
      .run(answer, new Date().toISOString(), question.id);
    return;
  }
  insertExplainRecord(question, source, answer);
}

/**
 * 答错后的 AI 详细讲解：同一道题生成成功后会缓存，后续直接复用不再调用模型。
 * 只有缓存未命中且模型已配置时才会发起请求；失败会抛出带明确原因的异常。
 * 同时写入 ai_qa_records（kind='explain'），供问答记录页统一查看。
 */
export async function explainQuestion(
  questionId: number,
  userAnswer: unknown,
  source: QaRecordSource = 'practice',
): Promise<{ explanation: string; cached: boolean }> {
  const safeSource: QaRecordSource = source === 'quiz' ? 'quiz' : 'practice';
  const question = loadExplainContext(questionId);
  if (!question) {
    throw new QuestionExplainError('题目不存在或已删除，无法生成讲解。', 404);
  }

  const cached = getCachedExplanation(questionId);
  if (cached) {
    // 缓存命中不调用模型；仅在缺少记录时补写一条 explain 记录。
    if (!hasExplainRecord(questionId)) {
      insertExplainRecord(question, safeSource, cached);
    }
    return { explanation: cached, cached: true };
  }

  const config = loadAIConfig();
  const prompt = buildExplainPrompt(question, userAnswer);
  const result = await requestCompletion(config, prompt, {
    maxTokens: 500,
    timeoutMs: 60_000,
  });
  const content = result.text.trim().slice(0, MAX_EXPLANATION_OUTPUT);
  if (!content) {
    throw new QuestionExplainError('AI 未返回有效讲解，请稍后重试。', 502);
  }
  saveExplanation(questionId, content);
  upsertExplainRecord(question, safeSource, content);
  return { explanation: content, cached: false };
}
