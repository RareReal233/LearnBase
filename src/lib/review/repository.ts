import { getDb } from '../db';
import type { QuestionAnswer, QuestionType } from '../questions/types';
import { compareReviewQueue } from './session';
import { applySm2, type ReviewGrade } from './sm2';
import { readReviewLimits } from './settings';
import { addLocalDays, startOfLocalDay } from './time';

export type ReviewItemType = 'flashcard' | 'question';

export type ReviewFlashcardItem = {
  kind: 'flashcard';
  reviewId: number;
  itemId: number;
  dueAt: string;
  createdAt: string;
  front: string;
  back: string;
  note: string | null;
  sourceTitle: string | null;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
};

export type ReviewQuestionItem = {
  kind: 'question';
  reviewId: number;
  itemId: number;
  dueAt: string;
  createdAt: string;
  stem: string;
  questionType: QuestionType;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  lastAnswer: QuestionAnswer;
  location: string;
  filename: string;
  wrongCount: number;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
};

export type ReviewQueueItem = ReviewFlashcardItem | ReviewQuestionItem;

export type ReviewBrowseStatus = 'due' | 'reviewed' | 'tomorrow' | 'new';

export type ReviewBrowseItem = {
  kind: ReviewItemType;
  reviewId: number;
  itemId: number;
  summary: string;
  source: string | null;
  documentId: number | null;
  location: string | null;
  dueAt: string;
  lastReviewedAt: string | null;
  status: ReviewBrowseStatus;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  wrongCount: number;
};

export type ReviewBrowse = {
  question: ReviewBrowseItem[];
  flashcard: ReviewBrowseItem[];
};

export type ReviewToday = {
  generatedAt: string;
  queue: ReviewQueueItem[];
  browse: ReviewBrowse;
  /** 今日已落库评分的项，键为 `${itemType}:${itemId}`。 */
  reviewedKeys: string[];
  /** 今日配额内实际可推送的项，供会话恢复时剔除已评分、失效或超出配额的项。 */
  remainingKeys: string[];
  stats: {
    reviewedFlashcards: number;
    reviewedQuestions: number;
    reviewedWrongQuestions: number;
    reviewedTotal: number;
    remainingFlashcards: number;
    remainingQuestions: number;
    remainingWrongQuestions: number;
    remainingTotal: number;
    dueTotal: number;
    newTotal: number;
    pendingNewTotal: number;
    tomorrowFlashcards: number;
    tomorrowQuestions: number;
    tomorrowWrongQuestions: number;
    tomorrowTotal: number;
    /** 今日已复习的到期卡 / 新卡（按评分流水 was_new 归类）。 */
    reviewedDue: number;
    reviewedNew: number;
    dueLimit: number;
    newLimit: number;
    dueLimitReached: boolean;
    newLimitReached: boolean;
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

const FLASHCARD_QUEUE_SQL = `
  SELECT r.id AS reviewId,
         r.item_id AS itemId,
         r.due_at AS dueAt,
         r.ease,
         r.interval_days AS intervalDays,
         r.reps,
         r.lapses,
         f.created_at AS createdAt,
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
    LEFT JOIN documents d ON d.id = COALESCE(k.document_id, w.document_id)
   WHERE r.item_type = 'flashcard' AND r.due_at < ?
     AND f.deleted_at IS NULL
     AND (k.id IS NULL OR (k.deleted_at IS NULL AND (d.id IS NULL OR d.deleted_at IS NULL)))
     AND (w.id IS NULL OR (q.id IS NOT NULL AND q.deleted_at IS NULL AND (d.id IS NULL OR d.deleted_at IS NULL)))
   ORDER BY r.due_at ASC, r.id ASC`;

/**
 * 题目的复习状态统一引用 questions.id。
 * 错题本只作为标记（LEFT JOIN wrong_answers），移出错题本不会移出复习队列。
 */
const QUESTION_QUEUE_SQL = `
  SELECT r.id AS reviewId,
         r.item_id AS itemId,
         r.due_at AS dueAt,
         r.ease,
         r.interval_days AS intervalDays,
         r.reps,
         r.lapses,
         q.stem,
         q.type AS questionType,
         q.options,
         q.answer,
         q.explanation,
         q.location,
         d.filename,
         COALESCE(w.wrong_count, 0) AS wrongCount,
         COALESCE(
           w.last_answer,
           (SELECT a.answer FROM attempts a
             WHERE a.question_id = q.id
             ORDER BY a.created_at DESC, a.id DESC LIMIT 1)
         ) AS lastAnswer,
         COALESCE(
           (SELECT MIN(a.created_at) FROM attempts a WHERE a.question_id = q.id),
           q.created_at
         ) AS createdAt
    FROM review_state r
    JOIN questions q ON q.id = r.item_id
    JOIN documents d ON d.id = q.document_id
    LEFT JOIN wrong_answers w ON w.question_id = q.id
   WHERE r.item_type = 'question'
     AND r.due_at < ?
     AND q.deleted_at IS NULL
     AND d.deleted_at IS NULL
     AND NOT (w.id IS NOT NULL AND r.reps >= 2 AND r.interval_days >= 7)
   ORDER BY r.due_at ASC, r.id ASC`;

const FLASHCARD_BROWSE_SQL = `
  SELECT r.id AS reviewId,
         r.item_id AS itemId,
         r.due_at AS dueAt,
         r.last_reviewed_at AS lastReviewedAt,
         r.ease,
         r.interval_days AS intervalDays,
         r.reps,
         r.lapses,
         f.front AS summary,
         COALESCE(k.title, q.stem, '记忆闪卡') AS source,
         COALESCE(k.document_id, w.document_id) AS documentId,
         COALESCE(k.location, q.location) AS location,
         0 AS wrongCount
    FROM review_state r
    JOIN flashcards f ON f.id = r.item_id
    LEFT JOIN knowledge_points k
      ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
    LEFT JOIN wrong_answers w
      ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
    LEFT JOIN questions q ON q.id = w.question_id
    LEFT JOIN documents d ON d.id = COALESCE(k.document_id, w.document_id)
   WHERE r.item_type = 'flashcard'
     AND f.deleted_at IS NULL
     AND (k.id IS NULL OR (k.deleted_at IS NULL AND (d.id IS NULL OR d.deleted_at IS NULL)))
     AND (w.id IS NULL OR (q.id IS NOT NULL AND q.deleted_at IS NULL AND (d.id IS NULL OR d.deleted_at IS NULL)))
     AND (
       (r.last_reviewed_at >= ? AND r.last_reviewed_at < ?)
       OR (
         r.due_at < ?
         AND (r.last_reviewed_at IS NULL OR r.last_reviewed_at < ? OR r.last_reviewed_at >= ?)
       )
     )
   ORDER BY r.due_at ASC, r.id ASC`;

const QUESTION_BROWSE_SQL = `
  SELECT r.id AS reviewId,
         r.item_id AS itemId,
         r.due_at AS dueAt,
         r.last_reviewed_at AS lastReviewedAt,
         r.ease,
         r.interval_days AS intervalDays,
         r.reps,
         r.lapses,
         q.stem AS summary,
         d.filename AS source,
         q.document_id AS documentId,
         q.location AS location,
         COALESCE(w.wrong_count, 0) AS wrongCount
    FROM review_state r
    JOIN questions q ON q.id = r.item_id
    JOIN documents d ON d.id = q.document_id
    LEFT JOIN wrong_answers w ON w.question_id = q.id
   WHERE r.item_type = 'question'
     AND q.deleted_at IS NULL
     AND d.deleted_at IS NULL
     AND (
       (r.last_reviewed_at >= ? AND r.last_reviewed_at < ?)
       OR (
         r.due_at < ?
         AND (r.last_reviewed_at IS NULL OR r.last_reviewed_at < ? OR r.last_reviewed_at >= ?)
         AND NOT (w.id IS NOT NULL AND r.reps >= 2 AND r.interval_days >= 7)
       )
     )
   ORDER BY r.due_at ASC, r.id ASC`;

/** 仅保留「未删除且来源文档未删除」的复习项，供统计与配额查询复用。 */
const ACTIVE_REVIEW_ITEM = `
  (
    (r.item_type = 'question' AND r.item_id IN (
      SELECT q.id FROM questions q JOIN documents d ON d.id = q.document_id
       WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL
    ))
    OR
    (r.item_type = 'flashcard' AND r.item_id IN (
      SELECT f.id FROM flashcards f
        LEFT JOIN knowledge_points k ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
        LEFT JOIN documents kd ON kd.id = k.document_id
        LEFT JOIN wrong_answers w ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
        LEFT JOIN questions q ON q.id = w.question_id
        LEFT JOIN documents qd ON qd.id = q.document_id
       WHERE f.deleted_at IS NULL AND (
         f.source_kind = 'memory'
         OR (f.source_kind = 'knowledge_point' AND k.id IS NOT NULL AND k.deleted_at IS NULL
             AND (kd.id IS NULL OR kd.deleted_at IS NULL))
         OR (f.source_kind = 'wrong_answer' AND w.id IS NOT NULL AND q.id IS NOT NULL
             AND q.deleted_at IS NULL AND (qd.id IS NULL OR qd.deleted_at IS NULL))
       )
    ))
  )
`;

type FlashcardDueRow = {  reviewId: number;
  itemId: number;
  dueAt: string;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  createdAt: string;
  front: string;
  back: string;
  note: string | null;
  sourceTitle: string | null;
};

type QuestionDueRow = {
  reviewId: number;
  itemId: number;
  dueAt: string;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  createdAt: string;
  stem: string;
  questionType: string;
  options: string | null;
  answer: string;
  explanation: string | null;
  lastAnswer: string | null;
  location: string;
  filename: string;
  wrongCount: number;
};

type BrowseRow = {
  reviewId: number;
  itemId: number;
  dueAt: string;
  lastReviewedAt: string | null;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  summary: string;
  source: string | null;
  documentId: number | null;
  location: string | null;
  wrongCount: number;
};

type CountRow = {
  itemType: string;
  isWrong: number;
  c: number;
};

type LogCountRow = {
  wasNew: number;
  c: number;
};

type ReviewStateRow = {
  id: number;
  ease: number;
  interval_days: number;
  reps: number;
  lapses: number;
  last_grade_key: string | null;
};

function safeParse(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function countRow(rows: CountRow[], itemType: string, isWrong = 0): number {
  return rows.find((row) => row.itemType === itemType && row.isWrong === isWrong)?.c ?? 0;
}

function toBrowseItem(
  kind: ReviewItemType,
  row: BrowseRow,
  startTodayIso: string,
  startTomorrowIso: string,
  startDayAfterIso: string,
): ReviewBrowseItem {
  const reviewedToday =
    row.lastReviewedAt !== null &&
    row.lastReviewedAt >= startTodayIso &&
    row.lastReviewedAt < startTomorrowIso;

  // 四态：今日已评分 → 明天到期 / 已复习；未评分且 reps=0 → 新卡；其余 → 到期。
  const status: ReviewBrowseStatus = reviewedToday
    ? row.dueAt >= startTomorrowIso && row.dueAt < startDayAfterIso
      ? 'tomorrow'
      : 'reviewed'
    : row.reps === 0
      ? 'new'
      : 'due';

  return {
    kind,
    reviewId: row.reviewId,
    itemId: row.itemId,
    summary: row.summary,
    source: row.source,
    documentId: row.documentId,
    location: row.location,
    dueAt: row.dueAt,
    lastReviewedAt: row.lastReviewedAt,
    status,
    ease: row.ease,
    intervalDays: row.intervalDays,
    reps: row.reps,
    lapses: row.lapses,
    wrongCount: row.wrongCount,
  };
}

/**
 * 今日复习队列与统计。
 * - 今日到期：due_at < 明天 00:00；
 * - 到期卡 = reps > 0；新卡 = reps = 0；
 * - 会话队列先到期卡（掌握度低优先），再新卡（创建时间升序）；
 * - 错题掌握阈值仅作用于仍在错题本中的题：reps >= 2 且 interval >= 7 时不再进错题复习队列；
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

  const flashRows = db.prepare(FLASHCARD_QUEUE_SQL).all(startTomorrowIso) as FlashcardDueRow[];
  const questionRows = db
    .prepare(QUESTION_QUEUE_SQL)
    .all(startTomorrowIso) as QuestionDueRow[];
  const flashBrowseRows = db
    .prepare(FLASHCARD_BROWSE_SQL)
    .all(
      startTodayIso,
      startTomorrowIso,
      startTomorrowIso,
      startTodayIso,
      startTomorrowIso,
    ) as BrowseRow[];
  const questionBrowseRows = db
    .prepare(QUESTION_BROWSE_SQL)
    .all(
      startTodayIso,
      startTomorrowIso,
      startTomorrowIso,
      startTodayIso,
      startTomorrowIso,
    ) as BrowseRow[];

  const reviewedRows = db
    .prepare(
      `SELECT r.item_type AS itemType,
              CASE WHEN w.id IS NOT NULL THEN 1 ELSE 0 END AS isWrong,
              COUNT(*) AS c
         FROM review_state r
         LEFT JOIN wrong_answers w
           ON r.item_type = 'question' AND w.question_id = r.item_id
        WHERE r.last_reviewed_at IS NOT NULL
          AND r.last_reviewed_at >= ? AND r.last_reviewed_at < ?
          AND ${ACTIVE_REVIEW_ITEM}
        GROUP BY r.item_type, isWrong`,
    )
    .all(startTodayIso, startTomorrowIso) as CountRow[];

  const tomorrowRows = db
    .prepare(
      `SELECT r.item_type AS itemType,
              CASE WHEN w.id IS NOT NULL THEN 1 ELSE 0 END AS isWrong,
              COUNT(*) AS c
         FROM review_state r
         LEFT JOIN wrong_answers w
           ON r.item_type = 'question' AND w.question_id = r.item_id
        WHERE r.due_at >= ? AND r.due_at < ?
          AND ${ACTIVE_REVIEW_ITEM}
          AND NOT (
            r.item_type = 'question'
            AND w.id IS NOT NULL
            AND r.reps >= 2 AND r.interval_days >= 7
          )
        GROUP BY r.item_type, isWrong`,
    )
    .all(startTomorrowIso, startDayAfterIso) as CountRow[];

  const reviewedKeyRows = db
    .prepare(
      `SELECT item_type AS itemType, item_id AS itemId
         FROM review_state r
        WHERE last_reviewed_at IS NOT NULL
          AND last_reviewed_at >= ? AND last_reviewed_at < ?
          AND ${ACTIVE_REVIEW_ITEM}`,
    )
    .all(startTodayIso, startTomorrowIso) as Array<{ itemType: string; itemId: number }>;

  const pendingNew = db
    .prepare(
      `SELECT COUNT(1) AS c FROM review_state r
        WHERE r.reps = 0 AND r.due_at >= ? AND r.due_at < ?
          AND ${ACTIVE_REVIEW_ITEM}`,
    )
    .get(startTomorrowIso, startDayAfterIso) as { c: number };

  // 今日评分流水按「评分前是否新卡」拆分为到期卡/新卡配额消耗。
  const logRows = db
    .prepare(
      `SELECT was_new AS wasNew, COUNT(*) AS c
         FROM review_logs
        WHERE reviewed_at >= ? AND reviewed_at < ?
        GROUP BY was_new`,
    )
    .all(startTodayIso, startTomorrowIso) as LogCountRow[];

  const queueItems: ReviewQueueItem[] = [
    ...flashRows.map(
      (row): ReviewFlashcardItem => ({
        kind: 'flashcard',
        reviewId: row.reviewId,
        itemId: row.itemId,
        dueAt: row.dueAt,
        createdAt: row.createdAt,
        front: row.front,
        back: row.back,
        note: row.note,
        sourceTitle: row.sourceTitle,
        ease: row.ease,
        intervalDays: row.intervalDays,
        reps: row.reps,
        lapses: row.lapses,
      }),
    ),
    ...questionRows.map(
      (row): ReviewQuestionItem => ({
        kind: 'question',
        reviewId: row.reviewId,
        itemId: row.itemId,
        dueAt: row.dueAt,
        createdAt: row.createdAt,
        stem: row.stem,
        questionType: row.questionType as QuestionType,
        options: safeParse(row.options) as string[] | null,
        answer: safeParse(row.answer) as QuestionAnswer,
        explanation: row.explanation,
        lastAnswer: safeParse(row.lastAnswer) as QuestionAnswer,
        location: row.location,
        filename: row.filename,
        wrongCount: row.wrongCount,
        ease: row.ease,
        intervalDays: row.intervalDays,
        reps: row.reps,
        lapses: row.lapses,
      }),
    ),
  ].sort(compareReviewQueue);

  const reviewedFlashcards = countRow(reviewedRows, 'flashcard');
  const reviewedQuestions = countRow(reviewedRows, 'question');
  const reviewedWrongQuestions = countRow(reviewedRows, 'question', 1);
  const reviewedTotal = reviewedFlashcards + reviewedQuestions;

  const tomorrowFlashcards = countRow(tomorrowRows, 'flashcard');
  const tomorrowQuestions = countRow(tomorrowRows, 'question');
  const tomorrowWrongQuestions = countRow(tomorrowRows, 'question', 1);

  const dueTotal = queueItems.filter((item) => item.reps > 0).length;
  const newTotal = queueItems.filter((item) => item.reps === 0).length;

  // 旧库升级当天可能只有部分评分流水：未记录到流水的今日复习按到期卡计入，避免超额出题。
  const loggedNew = logRows.find((row) => row.wasNew === 1)?.c ?? 0;
  const loggedDue = logRows.find((row) => row.wasNew === 0)?.c ?? 0;
  const unloggedReviewed = Math.max(0, reviewedTotal - loggedNew - loggedDue);
  const reviewedNew = loggedNew;
  const reviewedDue = loggedDue + unloggedReviewed;

  const limits = readReviewLimits();
  const dueSlots = Math.max(0, limits.due - reviewedDue);
  const newSlots = Math.max(0, limits.new - reviewedNew);
  const dueItems = queueItems.filter((item) => item.reps > 0);
  const newItems = queueItems.filter((item) => item.reps === 0);
  // 先到期卡（掌握度低优先）、后新卡（创建时间升序），分别按配额截断。
  const scheduledQueue = [
    ...dueItems.slice(0, dueSlots),
    ...newItems.slice(0, newSlots),
  ];
  const dueLimitReached = dueItems.length > dueSlots;
  const newLimitReached = newItems.length > newSlots;
  const limitReached = dueLimitReached || newLimitReached;

  return {
    generatedAt: now.toISOString(),
    queue: scheduledQueue,
    browse: {
      question: questionBrowseRows.map((row) =>
        toBrowseItem('question', row, startTodayIso, startTomorrowIso, startDayAfterIso),
      ),
      flashcard: flashBrowseRows.map((row) =>
        toBrowseItem('flashcard', row, startTodayIso, startTomorrowIso, startDayAfterIso),
      ),
    },
    reviewedKeys: reviewedKeyRows.map((row) => `${row.itemType}:${row.itemId}`),
    remainingKeys: scheduledQueue.map((item) => `${item.kind}:${item.itemId}`),
    stats: {
      reviewedFlashcards,
      reviewedQuestions,
      reviewedWrongQuestions,
      reviewedTotal,
      remainingFlashcards: flashRows.length,
      remainingQuestions: questionRows.length,
      remainingWrongQuestions: questionRows.filter((row) => row.wrongCount > 0).length,
      remainingTotal: queueItems.length,
      dueTotal,
      newTotal,
      pendingNewTotal: pendingNew.c,
      tomorrowFlashcards,
      tomorrowQuestions,
      tomorrowWrongQuestions,
      tomorrowTotal: tomorrowFlashcards + tomorrowQuestions,
      reviewedDue,
      reviewedNew,
      dueLimit: limits.due,
      newLimit: limits.new,
      dueLimitReached,
      newLimitReached,
      limitReached,
    },
  };
}

/**
 * 评分推进 SM-2。
 * 传入 idempotencyKey 时，同一 review_state 重复提交同一键只返回已处理结果，
 * 不重复推进调度、不重复计入今日已复习。
 */
export function gradeReview(input: {
  itemType: ReviewItemType;
  itemId: number;
  grade: ReviewGrade;
  idempotencyKey?: string | null;
  now?: Date;
}): { today: ReviewToday; alreadyProcessed: boolean } {
  const db = getDb();
  const now = input.now ?? new Date();
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  const state = db
    .prepare(
      `SELECT id, ease, interval_days, reps, lapses, last_grade_key
         FROM review_state
        WHERE item_type = ? AND item_id = ?`,
    )
    .get(input.itemType, input.itemId) as ReviewStateRow | undefined;

  if (!state) {
    throw new ReviewError('该复习项不存在或已被移除。', 404);
  }

  const db0 = db;
  const active =
    input.itemType === 'question'
      ? db0
          .prepare(
            `SELECT 1 AS ok FROM questions q JOIN documents d ON d.id = q.document_id
              WHERE q.id = ? AND q.deleted_at IS NULL AND d.deleted_at IS NULL`,
          )
          .get(input.itemId)
      : db0
          .prepare(
            `SELECT 1 AS ok FROM flashcards f
               LEFT JOIN knowledge_points k ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
               LEFT JOIN documents kd ON kd.id = k.document_id
               LEFT JOIN wrong_answers w ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
               LEFT JOIN questions q ON q.id = w.question_id
               LEFT JOIN documents qd ON qd.id = q.document_id
              WHERE f.id = ? AND f.deleted_at IS NULL AND (
                f.source_kind = 'memory'
                OR (f.source_kind = 'knowledge_point' AND k.id IS NOT NULL AND k.deleted_at IS NULL
                    AND (kd.id IS NULL OR kd.deleted_at IS NULL))
                OR (f.source_kind = 'wrong_answer' AND w.id IS NOT NULL AND q.id IS NOT NULL
                    AND q.deleted_at IS NULL AND (qd.id IS NULL OR qd.deleted_at IS NULL))
              )`,
          )
          .get(input.itemId);
  if (!active) {
    throw new ReviewError('该复习项已删除或来源已删除，暂不参与复习。', 404);
  }

  if (idempotencyKey && state.last_grade_key === idempotencyKey) {
    return { today: getReviewToday(now), alreadyProcessed: true };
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

  // 错题掌握阈值只作用于仍在错题本中的题目。
  if (input.itemType === 'question') {
    const wrong = db
      .prepare('SELECT id FROM wrong_answers WHERE question_id = ?')
      .get(input.itemId);
    if (wrong && next.reps >= 2 && next.intervalDays < 7) {
      next.intervalDays = 7;
      next.dueAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    }
  }

  const commit = db.transaction(() => {
    db.prepare(
      `UPDATE review_state
          SET ease = ?, interval_days = ?, reps = ?, lapses = ?, due_at = ?,
              last_reviewed_at = ?, last_grade_key = ?
        WHERE id = ?`,
    ).run(
      next.ease,
      next.intervalDays,
      next.reps,
      next.lapses,
      next.dueAt,
      next.lastReviewedAt,
      idempotencyKey,
      state.id,
    );

    // 逐次评分流水：保留评分前后状态，供后续 FSRS 参数评估与分项配额统计。
    db.prepare(
      `INSERT INTO review_logs
         (item_type, item_id, grade, was_new,
          ease_before, interval_before, reps_before, lapses_before,
          ease_after, interval_after, reps_after, lapses_after, due_after, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.itemType,
      input.itemId,
      input.grade,
      state.reps === 0 ? 1 : 0,
      state.ease,
      state.interval_days,
      state.reps,
      state.lapses,
      next.ease,
      next.intervalDays,
      next.reps,
      next.lapses,
      next.dueAt,
      next.lastReviewedAt,
    );
  });
  commit();

  return { today: getReviewToday(now), alreadyProcessed: false };
}
