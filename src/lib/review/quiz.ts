import { getDb } from '../db';
import { WRONG_AUTO_REMOVE_STREAK } from '../practice/constants';
import { gradeObjectiveAnswer, requiresSelfGrading } from '../practice/grading';
import { getPracticeQuestion, recordAttempt } from '../practice/repository';
import { formatAnswer, type QuestionAnswer, type QuestionType } from '../questions/types';
import { gradeReview, ReviewError } from './repository';
import { applySm2, isReviewGrade, type ReviewGrade } from './sm2';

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
/** 按题目 ID 取单题（用于从答疑记录跳回原题）。 */
export function getQuizReviewQuestion(questionId: number): QuizReviewQuestion | null {
  const row = getDb()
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
              CASE WHEN w.id IS NOT NULL THEN 'wrong' ELSE 'bank' END AS source
         FROM questions q
         JOIN documents d ON d.id = q.document_id
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
         LEFT JOIN wrong_answers w ON w.question_id = q.id
        WHERE q.id = ? AND ${ACTIVE_PUBLISHED}`,
    )
    .get(questionId) as QuizRow | undefined;
  return row ? toQuizQuestion(row) : null;
}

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

type ReviewStateSnapshotRow = {
  id: number;
  item_type: string;
  item_id: number;
  ease: number;
  interval_days: number;
  reps: number;
  lapses: number;
  due_at: string;
  last_reviewed_at: string | null;
  last_grade_key: string | null;
};

type WrongAnswerSnapshotRow = {
  id: number;
  question_id: number;
  document_id: number;
  wrong_count: number;
  last_answer: string;
  first_wrong_at: string;
  last_wrong_at: string;
};

type QuizReviewDecisionRow = {
  attemptId: number;
  questionId: number;
  beforeReviewJson: string | null;
  beforeWrongJson: string | null;
  reviewLogId: number | null;
  initialGrade: number;
  finalGrade: number;
  createdAt: string;
};

function latestReviewLogId(questionId: number): number | null {
  const row = getDb()
    .prepare(
      "SELECT MAX(id) AS maxId FROM review_logs WHERE item_type = 'question' AND item_id = ?",
    )
    .get(questionId) as { maxId: number | null } | undefined;
  return row?.maxId ?? null;
}

/**
 * 提交一道提问式复习题的作答：
 * - 复用现有判分逻辑（客观题自动判分；简答/计算用四档自评：2 忘了 / 3 模糊 / 4 记得 / 5 轻松，
 *   也可由 AI 判分结果映射后传入 gradedBy='ai'）；
 * - 复用 recordAttempt 写 attempts、错题本与首次复习状态；
 * - 复用 gradeReview 推进 SM-2 并写 review_logs（本轮作答进入复习记录）；
 * - 记录判分前的 review_state / wrong_answers 快照与 review_logs id，供后续改判回滚重算。
 */
export function recordQuizReviewAnswer(input: {
  questionId: number;
  answer?: unknown;
  selfGrade?: unknown;
  idempotencyKey?: string | null;
  hintCount?: number;
  gradedBy?: 'self' | 'ai';
}): {
  correct: boolean;
  gradedBy: 'auto' | 'self' | 'ai';
  correctAnswer: QuestionAnswer;
  explanation: string | null;
  location: string;
  kpTitle: string;
  wrongAnswerRemoved: boolean;
  alreadyProcessed: boolean;
  grade: ReviewGrade;
  attemptId: number | null;
} {
  const question = getPracticeQuestion(input.questionId);
  if (!question) {
    throw new QuizReviewError('题目不存在或已删除。', 404);
  }
  if (question.status !== 'published') {
    throw new QuizReviewError('该题尚未发布，暂不能作答。', 422);
  }
  if (input.gradedBy !== undefined && input.gradedBy !== 'self' && input.gradedBy !== 'ai') {
    throw new QuizReviewError("gradedBy 只能是 'self' 或 'ai'。", 400);
  }

  let correct: boolean;
  let gradedBy: 'auto' | 'self' | 'ai';
  let requestedGrade: ReviewGrade;

  if (requiresSelfGrading(question.type)) {
    if (!isReviewGrade(input.selfGrade)) {
      throw new QuizReviewError('简答/计算题请先选择四档自评（忘了 / 模糊 / 记得 / 轻松）。', 400);
    }
    requestedGrade = input.selfGrade;
    // 忘了 / 模糊视为未掌握（进错题本），记得 / 轻松视为答对。
    correct = requestedGrade >= 4;
    gradedBy = input.gradedBy === 'ai' ? 'ai' : 'self';
  } else {
    if (input.gradedBy === 'ai') {
      throw new QuizReviewError('只有简答/计算题可以使用 AI 判分。', 400);
    }
    const graded = gradeObjectiveAnswer(question.type, question.answer, input.answer);
    if (graded === null) {
      throw new QuizReviewError('答案格式不正确。', 400);
    }
    correct = graded;
    gradedBy = 'auto';
    requestedGrade = correct ? 4 : 2;
  }

  const db = getDb();
  // 改判快照：记录本次作答处理前的复习状态与错题本状态（同一题只保留最新一次）。
  const beforeReviewRow = db
    .prepare(
      `SELECT id, item_type, item_id, ease, interval_days, reps, lapses, due_at,
              last_reviewed_at, last_grade_key
         FROM review_state
        WHERE item_type = 'question' AND item_id = ?`,
    )
    .get(question.id) as ReviewStateSnapshotRow | undefined;
  const beforeWrongRow = db
    .prepare(
      `SELECT id, question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at
         FROM wrong_answers
        WHERE question_id = ?`,
    )
    .get(question.id) as WrongAnswerSnapshotRow | undefined;

  const idempotencyKey = input.idempotencyKey?.trim() || null;
  // 记录作答 + 错题本（沿用现有规则），再写复习调度与 review_logs。
  const attempt = recordAttempt({
    questionId: question.id,
    documentId: question.documentId,
    answer: input.answer ?? null,
    correct,
    gradedBy,
    idempotencyKey,
    hintCount: input.hintCount,
  });
  const finalCorrect = attempt.alreadyProcessed ? attempt.correct : correct;
  const finalGrade: ReviewGrade =
    gradedBy === 'auto' ? (finalCorrect ? 4 : 2) : requestedGrade;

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

  // 幂等重放（无新 attempt）不写改判快照。
  if (!attempt.alreadyProcessed && attempt.attemptId !== null) {
    db.prepare(
      `INSERT INTO quiz_review_decisions
         (attempt_id, question_id, before_review_json, before_wrong_json,
          review_log_id, initial_grade, final_grade, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(attempt_id) DO UPDATE SET
         question_id = excluded.question_id,
         before_review_json = excluded.before_review_json,
         before_wrong_json = excluded.before_wrong_json,
         review_log_id = excluded.review_log_id,
         initial_grade = excluded.initial_grade,
         final_grade = excluded.final_grade,
         created_at = excluded.created_at`,
    ).run(
      attempt.attemptId,
      question.id,
      beforeReviewRow ? JSON.stringify(beforeReviewRow) : null,
      beforeWrongRow ? JSON.stringify(beforeWrongRow) : null,
      latestReviewLogId(question.id),
      finalGrade,
      finalGrade,
      new Date().toISOString(),
    );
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
    attemptId: attempt.attemptId,
  };
}

/**
 * 改判提问式复习中简答/计算题的评分：
 * 先把 review_state / wrong_answers 回滚到判分前快照、删除旧 review_logs，
 * 再按新评分重算 attempts、错题本与 SM-2 调度，并更新改判快照。
 * 同一 attempt 重复提交相同评分时幂等返回当前结果。
 */
export function overrideQuizReviewGrade(input: {
  attemptId: number;
  questionId: number;
  grade: 2 | 3 | 4 | 5;
}): {
  correct: boolean;
  grade: 2 | 3 | 4 | 5;
  gradedBy: 'self';
  wrongAnswerRemoved: boolean;
  alreadyProcessed: boolean;
} {
  if (!Number.isInteger(input.attemptId) || input.attemptId <= 0) {
    throw new QuizReviewError('无效的作答记录 ID。', 400);
  }
  if (!Number.isInteger(input.questionId) || input.questionId <= 0) {
    throw new QuizReviewError('无效的习题 ID。', 400);
  }
  if (!isReviewGrade(input.grade)) {
    throw new QuizReviewError('评分只能是 2 / 3 / 4 / 5。', 400);
  }

  const db = getDb();
  const decision = db
    .prepare(
      `SELECT attempt_id AS attemptId,
              question_id AS questionId,
              before_review_json AS beforeReviewJson,
              before_wrong_json AS beforeWrongJson,
              review_log_id AS reviewLogId,
              initial_grade AS initialGrade,
              final_grade AS finalGrade,
              created_at AS createdAt
         FROM quiz_review_decisions
        WHERE attempt_id = ?`,
    )
    .get(input.attemptId) as QuizReviewDecisionRow | undefined;
  if (!decision) {
    throw new QuizReviewError('未找到可改判的作答记录。', 404);
  }
  if (decision.questionId !== input.questionId) {
    throw new QuizReviewError('作答记录与题目不匹配。', 404);
  }

  const question = getPracticeQuestion(input.questionId);
  if (!question) {
    throw new QuizReviewError('题目不存在或已删除。', 404);
  }
  if (!requiresSelfGrading(question.type)) {
    throw new QuizReviewError('只有简答/计算题支持改判。', 400);
  }

  const attempt = db
    .prepare('SELECT id, answer, is_correct AS isCorrect FROM attempts WHERE id = ?')
    .get(input.attemptId) as { id: number; answer: string; isCorrect: number } | undefined;
  if (!attempt) {
    throw new QuizReviewError('作答记录不存在。', 404);
  }

  if (decision.finalGrade === input.grade) {
    return {
      correct: Boolean(attempt.isCorrect),
      grade: input.grade,
      gradedBy: 'self',
      wrongAnswerRemoved: false,
      alreadyProcessed: true,
    };
  }

  const grade = input.grade;
  const correct = grade >= 4;
  const nowDate = new Date();
  const now = nowDate.toISOString();
  let wrongAnswerRemoved = false;

  const run = db.transaction(() => {
    // 1) 恢复 review_state 到判分前快照。
    const beforeReview = parseJson<ReviewStateSnapshotRow>(decision.beforeReviewJson);
    if (beforeReview) {
      db.prepare(
        `UPDATE review_state
            SET ease = ?, interval_days = ?, reps = ?, lapses = ?, due_at = ?,
                last_reviewed_at = ?, last_grade_key = ?
          WHERE item_type = 'question' AND item_id = ?`,
      ).run(
        beforeReview.ease,
        beforeReview.interval_days,
        beforeReview.reps,
        beforeReview.lapses,
        beforeReview.due_at,
        beforeReview.last_reviewed_at,
        beforeReview.last_grade_key,
        input.questionId,
      );
      const exists = db
        .prepare("SELECT id FROM review_state WHERE item_type = 'question' AND item_id = ?")
        .get(input.questionId);
      if (!exists) {
        db.prepare(
          `INSERT INTO review_state
             (id, item_type, item_id, ease, interval_days, reps, lapses, due_at,
              last_reviewed_at, last_grade_key)
           VALUES (?, 'question', ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          beforeReview.id,
          input.questionId,
          beforeReview.ease,
          beforeReview.interval_days,
          beforeReview.reps,
          beforeReview.lapses,
          beforeReview.due_at,
          beforeReview.last_reviewed_at,
          beforeReview.last_grade_key,
        );
      }
    } else {
      db.prepare("DELETE FROM review_state WHERE item_type = 'question' AND item_id = ?").run(
        input.questionId,
      );
    }

    // 2) 恢复 wrong_answers 到判分前快照。
    const beforeWrong = parseJson<WrongAnswerSnapshotRow>(decision.beforeWrongJson);
    if (beforeWrong) {
      const info = db
        .prepare(
          `UPDATE wrong_answers
              SET document_id = ?, wrong_count = ?, last_answer = ?, first_wrong_at = ?, last_wrong_at = ?
            WHERE question_id = ?`,
        )
        .run(
          beforeWrong.document_id,
          beforeWrong.wrong_count,
          beforeWrong.last_answer,
          beforeWrong.first_wrong_at,
          beforeWrong.last_wrong_at,
          input.questionId,
        );
      if (info.changes === 0) {
        db.prepare(
          `INSERT INTO wrong_answers
             (id, question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          beforeWrong.id,
          input.questionId,
          beforeWrong.document_id,
          beforeWrong.wrong_count,
          beforeWrong.last_answer,
          beforeWrong.first_wrong_at,
          beforeWrong.last_wrong_at,
        );
      }
    } else {
      db.prepare('DELETE FROM wrong_answers WHERE question_id = ?').run(input.questionId);
    }

    // 3) 删除旧评分流水。
    if (decision.reviewLogId !== null && decision.reviewLogId !== undefined) {
      db.prepare('DELETE FROM review_logs WHERE id = ?').run(decision.reviewLogId);
    }

    // 4) 更新 attempts 判分结果。
    db.prepare('UPDATE attempts SET is_correct = ?, graded_by = ? WHERE id = ?').run(
      correct ? 1 : 0,
      'self',
      input.attemptId,
    );

    // 5) 错题本后果（与 recordAttempt 同口径，先于 gradeReview 以便掌握阈值生效）。
    if (correct) {
      const wrong = db
        .prepare('SELECT id, last_wrong_at AS lastWrongAt FROM wrong_answers WHERE question_id = ?')
        .get(input.questionId) as { id: number; lastWrongAt: string } | undefined;
      if (wrong) {
        const streak = db
          .prepare(
            `SELECT COUNT(1) AS c
               FROM attempts
              WHERE question_id = ? AND is_correct = 1 AND created_at > ?`,
          )
          .get(input.questionId, wrong.lastWrongAt) as { c: number };
        if (streak.c >= WRONG_AUTO_REMOVE_STREAK) {
          db.prepare('DELETE FROM wrong_answers WHERE id = ?').run(wrong.id);
          wrongAnswerRemoved = true;
        }
      }
    } else {
      db.prepare(
        `INSERT INTO wrong_answers
           (question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
         VALUES (?, ?, 1, ?, ?, ?)
         ON CONFLICT(question_id) DO UPDATE SET
           wrong_count = wrong_count + 1,
           last_answer = excluded.last_answer,
           last_wrong_at = excluded.last_wrong_at`,
      ).run(input.questionId, question.documentId, attempt.answer, now, now);
    }

    // 6) 恢复后若不存在 review_state，则像 recordAttempt 一样建立初始状态（reps=0）。
    const state = db
      .prepare("SELECT id FROM review_state WHERE item_type = 'question' AND item_id = ?")
      .get(input.questionId);
    if (!state) {
      const initial = applySm2(
        { ease: 2.5, intervalDays: 0, reps: 0, lapses: 0 },
        correct ? 4 : 2,
        nowDate,
      );
      db.prepare(
        `INSERT INTO review_state
           (item_type, item_id, ease, interval_days, reps, lapses, due_at, last_reviewed_at)
         VALUES ('question', ?, ?, ?, 0, ?, ?, NULL)`,
      ).run(input.questionId, initial.ease, initial.intervalDays, initial.lapses, initial.dueAt);
    }

    // 7) 按新评分重新推进 SM-2（使用新幂等键，避免被旧 last_grade_key 阻断）。
    try {
      gradeReview({
        itemType: 'question',
        itemId: input.questionId,
        grade,
        idempotencyKey: `override:${input.attemptId}:${Date.now()}`,
        now: nowDate,
      });
    } catch (error) {
      if (error instanceof ReviewError) {
        throw new QuizReviewError(error.message, error.status);
      }
      throw error;
    }

    const newLogId = latestReviewLogId(input.questionId);
    db.prepare(
      'UPDATE quiz_review_decisions SET final_grade = ?, review_log_id = ? WHERE attempt_id = ?',
    ).run(grade, newLogId, input.attemptId);
  });

  run();
  return { correct, grade, gradedBy: 'self', wrongAnswerRemoved, alreadyProcessed: false };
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
