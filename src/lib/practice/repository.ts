import { getDb } from '../db';
import type { QuestionAnswer, QuestionType } from '../questions/types';
import { applySm2 } from '../review/sm2';
import { WRONG_AUTO_REMOVE_STREAK } from './constants';

export type PracticeQuestion = {
  id: number;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  kpTitle: string;
};

export type PracticeQuestionDetail = PracticeQuestion & {
  documentId: number;
  status: string;
};

export type WrongAnswerRow = {
  id: number;
  questionId: number;
  documentId: number;
  wrongCount: number;
  lastAnswer: QuestionAnswer;
  lastWrongAt: string;
  stem: string;
  type: QuestionType;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  filename: string;
  groupAlias: string | null;
  favorited: boolean;
};

type QuestionRow = {
  id: number;
  documentId: number;
  type: string;
  stem: string;
  options: string | null;
  answer: string;
  explanation: string | null;
  location: string;
  status: string;
  kpTitle: string | null;
};

function safeParse(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const SELECT_PRACTICE = `
  SELECT q.id,
         q.document_id AS documentId,
         q.type,
         q.stem,
         q.options,
         q.answer,
         q.explanation,
         q.location,
         q.status,
         k.title AS kpTitle
    FROM questions q
    LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id`;
const ACTIVE_QUESTION = "q.deleted_at IS NULL AND q.document_id IN (SELECT id FROM documents WHERE deleted_at IS NULL)";

function toPractice(row: QuestionRow): PracticeQuestionDetail {
  return {
    id: row.id,
    documentId: row.documentId,
    type: row.type as QuestionType,
    stem: row.stem,
    options: safeParse(row.options) as string[] | null,
    answer: safeParse(row.answer) as QuestionAnswer,
    explanation: row.explanation,
    location: row.location,
    status: row.status,
    kpTitle: row.kpTitle ?? '（知识点已删除）',
  };
}

/** 刷题只取已发布习题。 */
export function listPracticeQuestions(documentId: number): PracticeQuestion[] {
  const rows = getDb()
    .prepare(`${SELECT_PRACTICE} WHERE q.document_id = ? AND q.status = 'published' AND ${ACTIVE_QUESTION} ORDER BY q.id ASC`)
    .all(documentId) as QuestionRow[];
  return rows.map(toPractice);
}

export function getPracticeQuestion(questionId: number): PracticeQuestionDetail | null {
  const row = getDb()
    .prepare(`${SELECT_PRACTICE} WHERE q.id = ? AND ${ACTIVE_QUESTION}`)
    .get(questionId) as QuestionRow | undefined;
  return row ? toPractice(row) : null;
}

/**
 * 记录一次作答。
 * - 首次作答（无论对错）即建立 question 复习状态：答对按初始「记得」、答错按「忘记」；
 *   两者都保持 reps=0（新卡）且 due=次日，等待下一次复习。
 * - 错题本只记录答错；「移出错题本」与自动移出都不删除复习调度。
 * - 传 idempotencyKey 时，同一题同一键只写一次 attempts。
 */
export function recordAttempt(input: {
  questionId: number;
  documentId: number;
  answer: unknown;
  correct: boolean;
  gradedBy: 'auto' | 'self' | 'ai';
  idempotencyKey?: string | null;
  hintCount?: number;
}): {
  wrongAnswerRemoved: boolean;
  alreadyProcessed: boolean;
  correct: boolean;
  attemptId: number | null;
} {
  const db = getDb();
  const now = new Date().toISOString();
  const answerJson = JSON.stringify(input.answer ?? null);
  const idempotencyKey = input.idempotencyKey?.trim() || null;
  let hintCount = 0;
  if (input.hintCount !== undefined && input.hintCount !== null) {
    if (
      typeof input.hintCount !== 'number' ||
      !Number.isInteger(input.hintCount) ||
      input.hintCount < 0 ||
      input.hintCount > 2
    ) {
      throw new Error('hintCount 必须是 0–2 的整数。');
    }
    hintCount = input.hintCount;
  }
  let wrongAnswerRemoved = false;
  let alreadyProcessed = false;
  let resultCorrect = input.correct;
  let attemptId: number | null = null;

  const run = db.transaction(() => {
    if (idempotencyKey) {
      const existing = db
        .prepare(
          'SELECT id, is_correct AS isCorrect FROM attempts WHERE question_id = ? AND idempotency_key = ?',
        )
        .get(input.questionId, idempotencyKey) as
        | { id: number; isCorrect: number }
        | undefined;
      if (existing) {
        alreadyProcessed = true;
        resultCorrect = Boolean(existing.isCorrect);
        attemptId = existing.id;
        return;
      }
    }

    const info = db
      .prepare(
        `INSERT INTO attempts
           (question_id, document_id, answer, is_correct, graded_by, idempotency_key, hint_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.questionId,
        input.documentId,
        answerJson,
        input.correct ? 1 : 0,
        input.gradedBy,
        idempotencyKey,
        hintCount,
        now,
      );
    attemptId = Number(info.lastInsertRowid);

    // 首答入队：题目（无论对错）建立 question 复习状态；已有状态不重置进度。
    const existingState = db
      .prepare("SELECT id FROM review_state WHERE item_type = 'question' AND item_id = ?")
      .get(input.questionId);
    if (!existingState) {
      // 用 SM-2 计算初始 ease / 间隔，但保持 reps=0，使当天入队的题目标记为「新卡」。
      const initial = applySm2(
        { ease: 2.5, intervalDays: 0, reps: 0, lapses: 0 },
        input.correct ? 4 : 2,
        new Date(now),
      );
      db.prepare(
        `INSERT INTO review_state
           (item_type, item_id, ease, interval_days, reps, lapses, due_at, last_reviewed_at)
         VALUES ('question', ?, ?, ?, 0, ?, ?, NULL)`,
      ).run(input.questionId, initial.ease, initial.intervalDays, initial.lapses, initial.dueAt);
    }

    if (!input.correct) {
      db.prepare(
        `INSERT INTO wrong_answers
           (question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
         VALUES (?, ?, 1, ?, ?, ?)
         ON CONFLICT(question_id) DO UPDATE SET
           wrong_count = wrong_count + 1,
           last_answer = excluded.last_answer,
           last_wrong_at = excluded.last_wrong_at`,
      ).run(input.questionId, input.documentId, answerJson, now, now);
      return;
    }

    const wrong = db
      .prepare(
        'SELECT id, last_wrong_at AS lastWrongAt FROM wrong_answers WHERE question_id = ?',
      )
      .get(input.questionId) as { id: number; lastWrongAt: string } | undefined;
    if (!wrong) return;

    // 自最近一次答错之后的连续答对次数（包含本次）。
    const streak = db
      .prepare(
        `SELECT COUNT(1) AS c
           FROM attempts
          WHERE question_id = ? AND is_correct = 1 AND created_at > ?`,
      )
      .get(input.questionId, wrong.lastWrongAt) as { c: number };

    if (streak.c >= WRONG_AUTO_REMOVE_STREAK) {
      // 只移除错题标记，保留题目已建立的复习调度。
      db.prepare('DELETE FROM wrong_answers WHERE id = ?').run(wrong.id);
      wrongAnswerRemoved = true;
    }
  });

  run();
  return { wrongAnswerRemoved, alreadyProcessed, correct: resultCorrect, attemptId };
}

const SELECT_WRONG = `
  SELECT w.id,
         w.question_id AS questionId,
         w.document_id AS documentId,
         w.wrong_count AS wrongCount,
         w.last_answer AS lastAnswer,
         w.last_wrong_at AS lastWrongAt,
         q.stem,
         q.type,
         q.options,
         q.answer,
         q.explanation,
         q.location,
         q.favorited,
         d.filename,
         d.group_alias AS groupAlias
    FROM wrong_answers w
    JOIN questions q ON q.id = w.question_id
    JOIN documents d ON d.id = w.document_id
   WHERE q.deleted_at IS NULL`;

export function listWrongAnswers(): WrongAnswerRow[] {
  const rows = getDb()
    .prepare(`${SELECT_WRONG} ORDER BY w.last_wrong_at DESC, w.id DESC`)
    .all() as Array<{
    id: number;
    questionId: number;
    documentId: number;
    wrongCount: number;
    lastAnswer: string;
    lastWrongAt: string;
    stem: string;
    type: string;
    options: string | null;
    answer: string;
    explanation: string | null;
    location: string;
    filename: string;
    groupAlias: string | null;
    favorited: number;
  }>;

  return rows.map((row) => ({
    id: row.id,
    questionId: row.questionId,
    documentId: row.documentId,
    wrongCount: row.wrongCount,
    lastAnswer: safeParse(row.lastAnswer) as QuestionAnswer,
    lastWrongAt: row.lastWrongAt,
    stem: row.stem,
    type: row.type as QuestionType,
    options: safeParse(row.options) as string[] | null,
    answer: safeParse(row.answer) as QuestionAnswer,
    explanation: row.explanation,
    location: row.location,
    filename: row.filename,
    groupAlias: row.groupAlias,
    favorited: Boolean(row.favorited),
  }));
}

export type WrongPracticeQuestion = PracticeQuestionDetail & {
  filename: string;
};

/** 错题重练：只取仍为已发布状态的错题，按最近答错排序。 */
export function listWrongPracticeQuestions(): WrongPracticeQuestion[] {
  const rows = getDb()
    .prepare(
      `SELECT q.id,
              q.document_id AS documentId,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              q.location,
              q.status,
              k.title AS kpTitle,
              d.filename
         FROM wrong_answers w
         JOIN questions q ON q.id = w.question_id
         JOIN documents d ON d.id = w.document_id
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
        WHERE q.status = 'published' AND q.deleted_at IS NULL AND d.deleted_at IS NULL
        ORDER BY w.last_wrong_at DESC, w.id DESC`,
    )
    .all() as Array<QuestionRow & { filename: string }>;

  return rows.map((row) => ({ ...toPractice(row), filename: row.filename }));
}

/** 移出错题本：只删除错题标记，保留题目复习调度与作答历史。 */
export function deleteWrongAnswer(id: number): boolean {
  const info = getDb().prepare('DELETE FROM wrong_answers WHERE id = ?').run(id);
  return info.changes > 0;
}
