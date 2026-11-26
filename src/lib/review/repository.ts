import { getDb } from '../db';
import type { QuestionAnswer, QuestionType } from '../questions/types';
import { applySm2, type ReviewGrade } from './sm2';
import { readReviewDailyLimit } from './settings';
import { addLocalDays, startOfLocalDay } from './time';

export type ReviewItemType = 'flashcard' | 'wrong_question';

export type ReviewFlashcardItem = {
  kind: 'flashcard';
  reviewId: number;
  itemId: number;
  dueAt: string;
  front: string;
  back: string;
  note: string | null;
  sourceTitle: string | null;
};

export type ReviewWrongItem = {
  kind: 'wrong_question';
  reviewId: number;
  itemId: number;
  dueAt: string;
  stem: string;
  questionType: QuestionType;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  lastAnswer: QuestionAnswer;
  location: string;
  filename: string;
  wrongCount: number;
  reps: number;
  intervalDays: number;
};

export type ReviewQueueItem = ReviewFlashcardItem | ReviewWrongItem;

export type ReviewToday = {
  generatedAt: string;
  queue: ReviewQueueItem[];
  stats: {
    reviewedFlashcards: number;
    reviewedWrongQuestions: number;
    reviewedTotal: number;
    remainingFlashcards: number;
    remainingWrongQuestions: number;
    remainingTotal: number;
    tomorrowFlashcards: number;
    tomorrowWrongQuestions: number;
    tomorrowTotal: number;
    limit: number;
    limitReached: boolean;
  };
};

export class ReviewError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ReviewError';
    this.status = status;
  }
}

const FLASHCARD_DUE_SQL = `
  SELECT r.id AS reviewId,
         r.item_id AS itemId,
         r.due_at AS dueAt,
         f.front,
         f.back,
         f.note,
         COALESCE(k.title, q.stem) AS sourceTitle
    FROM review_state r
    JOIN flashcards f ON f.id = r.item_id
    LEFT JOIN knowledge_points k
      ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
    LEFT JOIN wrong_answers w
      ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
    LEFT JOIN questions q ON q.id = w.question_id
   WHERE r.item_type = 'flashcard' AND r.due_at < ?
   ORDER BY r.due_at ASC, r.id ASC`;

const WRONG_DUE_SQL = `
  SELECT r.id AS reviewId,
         r.item_id AS itemId,
         r.due_at AS dueAt,
         r.reps,
         r.interval_days AS intervalDays,
         w.wrong_count AS wrongCount,
         w.last_answer AS lastAnswer,
         q.stem,
         q.type AS questionType,
         q.options,
         q.answer,
         q.explanation,
         q.location,
         d.filename
    FROM review_state r
    JOIN wrong_answers w ON w.id = r.item_id
    JOIN questions q ON q.id = w.question_id
    JOIN documents d ON d.id = w.document_id
   WHERE r.item_type = 'wrong_question'
     AND r.due_at < ?
     AND NOT (r.reps >= 2 AND r.interval_days >= 7)
   ORDER BY r.due_at ASC, r.id ASC`;

type FlashcardDueRow = {
  reviewId: number;
  itemId: number;
  dueAt: string;
  front: string;
  back: string;
  note: string | null;
  sourceTitle: string | null;
};

type WrongDueRow = {
  reviewId: number;
  itemId: number;
  dueAt: string;
  reps: number;
  intervalDays: number;
  wrongCount: number;
  lastAnswer: string;
  stem: string;
  questionType: string;
  options: string | null;
  answer: string;
  explanation: string | null;
  location: string;
  filename: string;
};

function safeParse(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function countByType(rows: Array<{ itemType: string; c: number }>, type: ReviewItemType): number {
  return rows.find((row) => row.itemType === type)?.c ?? 0;
}

/**
 * 今日复习队列与统计。
 * - due_at < 明天 00:00 视为今日到期；
 * - 错题满足 reps >= 2 且 interval_days >= 7 时视为已掌握，不再进入错题复习队列；
 * - 每日上限按「今日已复习总数」扣减，队列只返回剩余额度内的条目。
 */
export function getReviewToday(now: Date = new Date()): ReviewToday {
  const db = getDb();
  const startToday = startOfLocalDay(now);
  const startTomorrow = addLocalDays(startToday, 1);
  const startDayAfter = addLocalDays(startToday, 2);

  const startTodayIso = startToday.toISOString();
  const startTomorrowIso = startTomorrow.toISOString();
  const startDayAfterIso = startDayAfter.toISOString();

  const flashRows = db.prepare(FLASHCARD_DUE_SQL).all(startTomorrowIso) as FlashcardDueRow[];
  const wrongRows = db.prepare(WRONG_DUE_SQL).all(startTomorrowIso) as WrongDueRow[];

  const reviewedRows = db
    .prepare(
      `SELECT item_type AS itemType, COUNT(*) AS c
         FROM review_state
        WHERE last_reviewed_at IS NOT NULL
          AND last_reviewed_at >= ? AND last_reviewed_at < ?
        GROUP BY item_type`,
    )
    .all(startTodayIso, startTomorrowIso) as Array<{ itemType: string; c: number }>;

  const tomorrowRows = db
    .prepare(
      `SELECT item_type AS itemType, COUNT(*) AS c
         FROM review_state
        WHERE due_at >= ? AND due_at < ?
          AND NOT (item_type = 'wrong_question' AND reps >= 2 AND interval_days >= 7)
        GROUP BY item_type`,
    )
    .all(startTomorrowIso, startDayAfterIso) as Array<{ itemType: string; c: number }>;

  const queueItems: ReviewQueueItem[] = [
    ...flashRows.map(
      (row): ReviewFlashcardItem => ({
        kind: 'flashcard',
        reviewId: row.reviewId,
        itemId: row.itemId,
        dueAt: row.dueAt,
        front: row.front,
        back: row.back,
        note: row.note,
        sourceTitle: row.sourceTitle,
      }),
    ),
    ...wrongRows.map(
      (row): ReviewWrongItem => ({
        kind: 'wrong_question',
        reviewId: row.reviewId,
        itemId: row.itemId,
        dueAt: row.dueAt,
        stem: row.stem,
        questionType: row.questionType as QuestionType,
        options: safeParse(row.options) as string[] | null,
        answer: safeParse(row.answer) as QuestionAnswer,
        explanation: row.explanation,
        lastAnswer: safeParse(row.lastAnswer) as QuestionAnswer,
        location: row.location,
        filename: row.filename,
        wrongCount: row.wrongCount,
        reps: row.reps,
        intervalDays: row.intervalDays,
      }),
    ),
  ].sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.reviewId - b.reviewId);

  const reviewedFlashcards = countByType(reviewedRows, 'flashcard');
  const reviewedWrongQuestions = countByType(reviewedRows, 'wrong_question');
  const reviewedTotal = reviewedFlashcards + reviewedWrongQuestions;

  const limit = readReviewDailyLimit();
  const remainingSlots = Math.max(0, limit - reviewedTotal);
  const limitReached = remainingSlots === 0 && queueItems.length > 0;

  const tomorrowFlashcards = countByType(tomorrowRows, 'flashcard');
  const tomorrowWrongQuestions = countByType(tomorrowRows, 'wrong_question');

  return {
    generatedAt: now.toISOString(),
    queue: queueItems.slice(0, remainingSlots),
    stats: {
      reviewedFlashcards,
      reviewedWrongQuestions,
      reviewedTotal,
      remainingFlashcards: flashRows.length,
      remainingWrongQuestions: wrongRows.length,
      remainingTotal: queueItems.length,
      tomorrowFlashcards,
      tomorrowWrongQuestions,
      tomorrowTotal: tomorrowFlashcards + tomorrowWrongQuestions,
      limit,
      limitReached,
    },
  };
}

type ReviewStateRow = {
  id: number;
  ease: number;
  interval_days: number;
  reps: number;
  lapses: number;
};

/** 评分推进 SM-2，并返回更新后的今日队列与统计。 */
export function gradeReview(input: {
  itemType: ReviewItemType;
  itemId: number;
  grade: ReviewGrade;
  now?: Date;
}): ReviewToday {
  const db = getDb();
  const now = input.now ?? new Date();

  const state = db
    .prepare(
      `SELECT id, ease, interval_days, reps, lapses
         FROM review_state
        WHERE item_type = ? AND item_id = ?`,
    )
    .get(input.itemType, input.itemId) as ReviewStateRow | undefined;

  if (!state) {
    throw new ReviewError('该复习项不存在或已被移除。', 404);
  }

  const next = applySm2(
    {
      ease: state.ease,
      intervalDays: state.interval_days,
      reps: state.reps,
      lapses: state.lapses,
    },
    input.grade,
    now,
  );

  // 错题掌握阈值：连续两次成功（reps >= 2）后间隔至少 7 天，配合队列过滤视为已掌握。
  // 闪卡仍严格按 SM-2 推进。
  if (input.itemType === 'wrong_question' && next.reps >= 2 && next.intervalDays < 7) {
    next.intervalDays = 7;
    next.dueAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  }

  db.prepare(
    `UPDATE review_state
        SET ease = ?, interval_days = ?, reps = ?, lapses = ?, due_at = ?, last_reviewed_at = ?
      WHERE id = ?`,
  ).run(
    next.ease,
    next.intervalDays,
    next.reps,
    next.lapses,
    next.dueAt,
    next.lastReviewedAt,
    state.id,
  );

  return getReviewToday(now);
}
