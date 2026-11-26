import { getDb } from '../db';
import type { QuestionAnswer, QuestionType } from '../questions/types';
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
    .prepare(`${SELECT_PRACTICE} WHERE q.document_id = ? AND q.status = 'published' ORDER BY q.id ASC`)
    .all(documentId) as QuestionRow[];
  return rows.map(toPractice);
}

export function getPracticeQuestion(questionId: number): PracticeQuestionDetail | null {
  const row = getDb()
    .prepare(`${SELECT_PRACTICE} WHERE q.id = ?`)
    .get(questionId) as QuestionRow | undefined;
  return row ? toPractice(row) : null;
}

/** 记录一次作答；错误时同步累加错题本，连续答对达到阈值时自动移出。 */
export function recordAttempt(input: {
  questionId: number;
  documentId: number;
  answer: unknown;
  correct: boolean;
  gradedBy: 'auto' | 'self';
}): { wrongAnswerRemoved: boolean } {
  const db = getDb();
  const now = new Date().toISOString();
  const answerJson = JSON.stringify(input.answer ?? null);
  let wrongAnswerRemoved = false;

  const run = db.transaction(() => {
    db.prepare(
      `INSERT INTO attempts (question_id, document_id, answer, is_correct, graded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(input.questionId, input.documentId, answerJson, input.correct ? 1 : 0, input.gradedBy, now);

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

      // 错题答错即进入复习队列，首次收录时 due_at = 次日；已有状态不重置进度。
      const wrong = db
        .prepare('SELECT id FROM wrong_answers WHERE question_id = ?')
        .get(input.questionId) as { id: number };
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO review_state (item_type, item_id, due_at)
         VALUES ('wrong_question', ?, ?)
         ON CONFLICT(item_type, item_id) DO NOTHING`,
      ).run(wrong.id, tomorrow);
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
      db.prepare("DELETE FROM review_state WHERE item_type = 'wrong_question' AND item_id = ?").run(
        wrong.id,
      );
      db.prepare('DELETE FROM wrong_answers WHERE id = ?').run(wrong.id);
      wrongAnswerRemoved = true;
    }
  });

  run();
  return { wrongAnswerRemoved };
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
    JOIN documents d ON d.id = w.document_id`;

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
        WHERE q.status = 'published'
        ORDER BY w.last_wrong_at DESC, w.id DESC`,
    )
    .all() as Array<QuestionRow & { filename: string }>;

  return rows.map((row) => ({ ...toPractice(row), filename: row.filename }));
}

export function deleteWrongAnswer(id: number): boolean {
  const db = getDb();

  return db.transaction(() => {
    db.prepare("DELETE FROM review_state WHERE item_type = 'wrong_question' AND item_id = ?").run(id);
    const info = db.prepare('DELETE FROM wrong_answers WHERE id = ?').run(id);
    return info.changes > 0;
  })();
}
