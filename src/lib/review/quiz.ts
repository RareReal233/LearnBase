import { getDb } from '../db';
import { gradeObjectiveAnswer, requiresSelfGrading } from '../practice/grading';
import { getPracticeQuestion, recordAttempt } from '../practice/repository';
import { formatAnswer, type QuestionAnswer, type QuestionType } from '../questions/types';
import { gradeReview, ReviewError } from './repository';
import { isReviewGrade, type ReviewGrade } from './sm2';

export const QUIZ_REVIEW_LIMIT = 10;

export type QuizReviewQuestion = {
  id: number;
  documentId: number;
  filename: string;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  kpTitle: string;
  wrongCount: number;
  source: 'wrong' | 'bank';
};

export type QuizReviewDocument = {
  id: number;
  name: string;
  questionCount: number;
};

export class QuizReviewError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'QuizReviewError';
    this.status = status;
  }
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

type QuizRow = {
  id: number;
  documentId: number;
  filename: string;
  type: string;
  stem: string;
  options: string | null;
  answer: string;
  explanation: string | null;
  location: string;
  kpTitle: string | null;
  wrongCount: number | null;
  source: 'wrong' | 'bank';
};

function toQuizQuestion(row: QuizRow): QuizReviewQuestion {
  return {
    id: row.id,
    documentId: row.documentId,
    filename: row.filename,
    type: row.type as QuestionType,
    stem: row.stem,
    options: parseJson<string[]>(row.options),
    answer: parseJson<QuestionAnswer>(row.answer) ?? '',
    explanation: row.explanation,
    location: row.location,
    kpTitle: row.kpTitle ?? '（知识点已删除）',
    wrongCount: row.wrongCount ?? 0,
    source: row.source,
  };
}

const ACTIVE_PUBLISHED =
  "q.status = 'published' AND q.deleted_at IS NULL AND d.deleted_at IS NULL";

/** 提问式复习可选范围：有已发布习题的资料。 */
export function listQuizReviewDocuments(): QuizReviewDocument[] {
  const rows = getDb()
    .prepare(
      `SELECT d.id,
              COALESCE(NULLIF(TRIM(d.group_alias), ''), d.filename) AS name,
              COUNT(q.id) AS questionCount
         FROM documents d
         JOIN questions q
           ON q.document_id = d.id AND q.status = 'published' AND q.deleted_at IS NULL
        WHERE d.deleted_at IS NULL
        GROUP BY d.id
        ORDER BY d.id ASC`,
    )
    .all() as Array<{ id: number; name: string; questionCount: number }>;
  return rows;
}

/**
 * 构造提问式复习题组：
 * 1) 错题本中的错题优先（按最近答错时间倒序）；
 * 2) 不足 10 题时从已发布题库随机补齐。
 */
export function getQuizReviewSession(
  documentId: number | null,
  limit: number = QUIZ_REVIEW_LIMIT,
): QuizReviewQuestion[] {
  const db = getDb();
  const safeLimit = Math.min(Math.max(1, limit), 30);
  const scopeSql = documentId ? ' AND q.document_id = ?' : '';
  const scopeParams = documentId ? [documentId] : [];

  const wrongRows = db
    .prepare(
      `SELECT q.id,
              q.document_id AS documentId,
              d.filename,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              q.location,
              k.title AS kpTitle,
              w.wrong_count AS wrongCount,
              'wrong' AS source
         FROM wrong_answers w
         JOIN questions q ON q.id = w.question_id
         JOIN documents d ON d.id = q.document_id
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
        WHERE ${ACTIVE_PUBLISHED}${scopeSql}
        ORDER BY w.last_wrong_at DESC, w.id DESC
        LIMIT ?`,
    )
    .all(...scopeParams, safeLimit) as QuizRow[];

  const result = wrongRows.map(toQuizQuestion);
  if (result.length >= safeLimit) return result;

  const takenIds = new Set(result.map((item) => item.id));
  const excludeSql = takenIds.size > 0 ? ` AND q.id NOT IN (${[...takenIds].map(() => '?').join(',')})` : '';
  const bankRows = db
    .prepare(
      `SELECT q.id,
              q.document_id AS documentId,
              d.filename,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              q.location,
              k.title AS kpTitle,
              0 AS wrongCount,
              'bank' AS source
         FROM questions q
         JOIN documents d ON d.id = q.document_id
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
        WHERE ${ACTIVE_PUBLISHED}${scopeSql}${excludeSql}
        ORDER BY RANDOM()
        LIMIT ?`,
    )
    .all(...scopeParams, ...takenIds, safeLimit - result.length) as QuizRow[];

  return [...result, ...bankRows.map(toQuizQuestion)];
}

/**
 * 提交一道提问式复习题的作答：
 * - 复用现有判分逻辑（客观题自动判分；简答/计算用四档自评：2 忘了 / 3 模糊 / 4 记得 / 5 轻松）；
 * - 复用 recordAttempt 写 attempts、错题本与首次复习状态；
 * - 复用 gradeReview 推进 SM-2 并写 review_logs（本轮作答进入复习记录）。
 */
export function recordQuizReviewAnswer(input: {
  questionId: number;
  answer?: unknown;
  selfGrade?: unknown;
  idempotencyKey?: string | null;
}): {
  correct: boolean;
  gradedBy: 'auto' | 'self';
  correctAnswer: QuestionAnswer;
  explanation: string | null;
  location: string;
  kpTitle: string;
  wrongAnswerRemoved: boolean;
  alreadyProcessed: boolean;
  grade: ReviewGrade;
} {
  const question = getPracticeQuestion(input.questionId);
  if (!question) {
    throw new QuizReviewError('题目不存在或已删除。', 404);
  }
  if (question.status !== 'published') {
    throw new QuizReviewError('该题尚未发布，暂不能作答。', 422);
  }

  let correct: boolean;
  let gradedBy: 'auto' | 'self';
  let requestedGrade: ReviewGrade;

  if (requiresSelfGrading(question.type)) {
    if (!isReviewGrade(input.selfGrade)) {
      throw new QuizReviewError('简答/计算题请先选择四档自评（忘了 / 模糊 / 记得 / 轻松）。', 400);
    }
    requestedGrade = input.selfGrade;
    // 忘了 / 模糊视为未掌握（进错题本），记得 / 轻松视为答对。
    correct = requestedGrade >= 4;
    gradedBy = 'self';
  } else {
    const graded = gradeObjectiveAnswer(question.type, question.answer, input.answer);
    if (graded === null) {
      throw new QuizReviewError('答案格式不正确。', 400);
    }
    correct = graded;
    gradedBy = 'auto';
    requestedGrade = correct ? 4 : 2;
  }

  const idempotencyKey = input.idempotencyKey?.trim() || null;
  // 记录作答 + 错题本（沿用现有规则），再写复习调度与 review_logs。
  const attempt = recordAttempt({
    questionId: question.id,
    documentId: question.documentId,
    answer: input.answer ?? null,
    correct,
    gradedBy,
    idempotencyKey,
  });
  const finalCorrect = attempt.alreadyProcessed ? attempt.correct : correct;
  const finalGrade: ReviewGrade =
    gradedBy === 'self' ? requestedGrade : finalCorrect ? 4 : 2;

  try {
    gradeReview({
      itemType: 'question',
      itemId: question.id,
      grade: finalGrade,
      idempotencyKey,
    });
  } catch (error) {
    if (error instanceof ReviewError) {
      throw new QuizReviewError(error.message, error.status);
    }
    throw error;
  }

  return {
    correct: finalCorrect,
    gradedBy,
    correctAnswer: question.answer,
    explanation: question.explanation,
    location: question.location,
    kpTitle: question.kpTitle,
    wrongAnswerRemoved: attempt.wrongAnswerRemoved,
    alreadyProcessed: attempt.alreadyProcessed,
    grade: finalGrade,
  };
}

/**
 * 小结页「一键把错题加入错题本」：幂等补齐，已有记录不重复累加。
 * 正常流程中答错时 recordAttempt 已自动写入，这里用于确保列表内所有错题都在错题本中。
 */
export function ensureQuestionsInWrongBook(questionIds: number[]): {
  added: number[];
  existing: number[];
} {
  const db = getDb();
  const added: number[] = [];
  const existing: number[] = [];
  const now = new Date().toISOString();
  const seen = new Set<number>();

  const run = db.transaction(() => {
    for (const questionId of questionIds) {
      if (seen.has(questionId)) continue;
      seen.add(questionId);
      const question = getPracticeQuestion(questionId);
      if (!question || question.status !== 'published') continue;
      const current = db
        .prepare('SELECT id FROM wrong_answers WHERE question_id = ?')
        .get(questionId) as { id: number } | undefined;
      if (current) {
        existing.push(questionId);
        continue;
      }
      const lastAttempt = db
        .prepare(
          'SELECT answer FROM attempts WHERE question_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
        )
        .get(questionId) as { answer: string } | undefined;
      db.prepare(
        `INSERT INTO wrong_answers
           (question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
         VALUES (?, ?, 1, ?, ?, ?)`,
      ).run(questionId, question.documentId, lastAttempt?.answer ?? JSON.stringify(null), now, now);
      added.push(questionId);
    }
  });
  run();
  return { added, existing };
}

export function formatQuizUserAnswer(question: QuizReviewQuestion, userAnswer: unknown): string {
  if (userAnswer === null || userAnswer === undefined || userAnswer === '') return '（未作答）';
  return formatAnswer({
    type: question.type,
    options: question.options,
    answer: userAnswer as QuestionAnswer,
  });
}
