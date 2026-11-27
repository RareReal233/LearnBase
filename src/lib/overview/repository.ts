import { getDb } from '../db';
import { getReviewToday } from '../review/repository';
import { localDateKey } from '../review/session';
import { addLocalDays, startOfLocalDay } from '../review/time';

export type OverviewDay = {
  date: string;
  label: string;
  flashcard: number;
  question: number;
  total: number;
};

export type OverviewTrendDay = {
  date: string;
  label: string;
  attempts: number;
  reviewed: number;
  total: number;
};

export type OverviewReviewLogDay = {
  date: string;
  label: string;
  total: number;
  remembered: number;
  retention: number | null;
  distribution: { forget: number; fuzzy: number; remember: number; easy: number };
};

export type Overview = {
  generatedAt: string;
  content: {
    documents: number;
    passages: number;
    knowledge: { draft: number; published: number; total: number };
    questions: { draft: number; published: number; total: number };
    flashcards: { knowledge: number; wrong: number; memory: number; total: number };
    wrongAnswers: number;
    attempts: number;
    correctAttempts: number;
    accuracy: number | null;
  };
  review: ReturnType<typeof getReviewToday>['stats'];
  forecast: OverviewDay[];
  reviewLogs: {
    days: OverviewReviewLogDay[];
    total: number;
    remembered: number;
    retention: number | null;
  };
  /** 出现过评分记录的题目所属资料，供 CSV 按资料导出。 */
  reviewLogDocuments: Array<{ id: number; filename: string }>;
  streak: {
    current: number;
    activeToday: boolean;
  };
  trend: OverviewTrendDay[];
};

function countRows(table: string): number {
  return (getDb().prepare(`SELECT COUNT(1) AS c FROM ${table}`).get() as { c: number }).c;
}

function statusCounts(table: string): { draft: number; published: number } {
  const rows = getDb()
    .prepare(`SELECT status, COUNT(1) AS c FROM ${table} GROUP BY status`)
    .all() as Array<{ status: string; c: number }>;

  return {
    draft: rows.find((row) => row.status === 'draft')?.c ?? 0,
    published: rows.find((row) => row.status === 'published')?.c ?? 0,
  };
}

function flashcardCounts(): { knowledge: number; wrong: number; memory: number } {
  const rows = getDb()
    .prepare('SELECT type, COUNT(1) AS c FROM flashcards GROUP BY type')
    .all() as Array<{ type: string; c: number }>;

  return {
    knowledge: rows.find((row) => row.type === 'knowledge')?.c ?? 0,
    wrong: rows.find((row) => row.type === 'wrong')?.c ?? 0,
    memory: rows.find((row) => row.type === 'memory')?.c ?? 0,
  };
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

type ReviewLogBucket = {
  forget: number;
  fuzzy: number;
  remember: number;
  easy: number;
  total: number;
  remembered: number;
};

function emptyLogBucket(): ReviewLogBucket {
  return { forget: 0, fuzzy: 0, remember: 0, easy: 0, total: 0, remembered: 0 };
}

/** 学习概览：内容资产、今日复习与未来 7 天到期预测（不依赖图表库）。 */
export function getOverview(now: Date = new Date(), logDays: 7 | 30 = 7): Overview {
  const db = getDb();
  const startToday = startOfLocalDay(now);
  const endForecast = addLocalDays(startToday, 7);
  const days = logDays === 30 ? 30 : 7;

  const knowledge = statusCounts('knowledge_points');
  const questions = statusCounts('questions');
  const flashcardByType = flashcardCounts();

  const attemptRow = db
    .prepare('SELECT COUNT(1) AS total, COALESCE(SUM(is_correct), 0) AS correct FROM attempts')
    .get() as { total: number; correct: number };

  const forecastRows = db
    .prepare(
      `SELECT r.item_type AS itemType, r.due_at AS dueAt
         FROM review_state r
         LEFT JOIN wrong_answers w
           ON r.item_type = 'question' AND w.question_id = r.item_id
        WHERE r.due_at >= ? AND r.due_at < ?
          AND NOT (
            r.item_type = 'question'
            AND w.id IS NOT NULL
            AND r.reps >= 2 AND r.interval_days >= 7
          )`,
    )
    .all(startToday.toISOString(), endForecast.toISOString()) as Array<{
    itemType: string;
    dueAt: string;
  }>;

  const forecastMap = new Map<string, { flashcard: number; question: number }>();
  for (const row of forecastRows) {
    const key = localDateKey(new Date(row.dueAt));
    const entry = forecastMap.get(key) ?? { flashcard: 0, question: 0 };
    if (row.itemType === 'flashcard') entry.flashcard += 1;
    else entry.question += 1;
    forecastMap.set(key, entry);
  }

  const forecast: OverviewDay[] = Array.from({ length: 7 }, (_, offset) => {
    const date = addLocalDays(startToday, offset);
    const key = localDateKey(date);
    const entry = forecastMap.get(key) ?? { flashcard: 0, question: 0 };
    const label =
      offset === 0
        ? '今天'
        : offset === 1
          ? '明天'
          : `${date.getMonth() + 1}/${date.getDate()} ${WEEKDAYS[date.getDay()]}`;

    return {
      date: key,
      label,
      flashcard: entry.flashcard,
      question: entry.question,
      total: entry.flashcard + entry.question,
    };
  });

  const attemptActivity = db
    .prepare('SELECT created_at AS createdAt FROM attempts')
    .all() as Array<{ createdAt: string }>;
  const reviewActivity = db
    .prepare(
      'SELECT last_reviewed_at AS lastReviewedAt FROM review_state WHERE last_reviewed_at IS NOT NULL',
    )
    .all() as Array<{ lastReviewedAt: string }>;

  const activeDates = new Set<string>();
  const attemptByDate = new Map<string, number>();
  const reviewedByDate = new Map<string, number>();

  for (const row of attemptActivity) {
    const key = localDateKey(new Date(row.createdAt));
    activeDates.add(key);
    attemptByDate.set(key, (attemptByDate.get(key) ?? 0) + 1);
  }
  for (const row of reviewActivity) {
    const key = localDateKey(new Date(row.lastReviewedAt));
    activeDates.add(key);
    reviewedByDate.set(key, (reviewedByDate.get(key) ?? 0) + 1);
  }

  const todayKey = localDateKey(startToday);
  const activeToday = activeDates.has(todayKey);
  let cursor = activeToday ? startToday : addLocalDays(startToday, -1);
  let streakCurrent = 0;
  while (activeDates.has(localDateKey(cursor))) {
    streakCurrent += 1;
    cursor = addLocalDays(cursor, -1);
  }

  const trend: OverviewTrendDay[] = Array.from({ length: 7 }, (_, index) => {
    const offset = index - 6;
    const date = addLocalDays(startToday, offset);
    const key = localDateKey(date);
    const attempts = attemptByDate.get(key) ?? 0;
    const reviewed = reviewedByDate.get(key) ?? 0;
    const label =
      offset === 0
        ? '今天'
        : offset === -1
          ? '昨天'
          : `${date.getMonth() + 1}/${date.getDate()} ${WEEKDAYS[date.getDay()]}`;

    return { date: key, label, attempts, reviewed, total: attempts + reviewed };
  });

  // 最近 N 天评分流水：用于展示评分分布与保持率（grade >= 3 视为记住）。
  const startLogWindow = addLocalDays(startToday, -(days - 1));
  const logRows = db
    .prepare(
      `SELECT grade, reviewed_at AS reviewedAt
         FROM review_logs
        WHERE reviewed_at >= ? AND reviewed_at < ?`,
    )
    .all(startLogWindow.toISOString(), addLocalDays(startToday, 1).toISOString()) as Array<{
    grade: number;
    reviewedAt: string;
  }>;

  const logByDate = new Map<string, ReviewLogBucket>();
  for (const row of logRows) {
    const key = localDateKey(new Date(row.reviewedAt));
    const bucket = logByDate.get(key) ?? emptyLogBucket();
    bucket.total += 1;
    if (row.grade === 2) bucket.forget += 1;
    if (row.grade === 3) bucket.fuzzy += 1;
    if (row.grade === 4) bucket.remember += 1;
    if (row.grade === 5) bucket.easy += 1;
    if (row.grade >= 3) bucket.remembered += 1;
    logByDate.set(key, bucket);
  }

  const reviewLogDays: OverviewReviewLogDay[] = Array.from({ length: days }, (_, index) => {
    const offset = index - (days - 1);
    const date = addLocalDays(startToday, offset);
    const key = localDateKey(date);
    const bucket = logByDate.get(key) ?? emptyLogBucket();
    const label =
      offset === 0
        ? '今天'
        : offset === -1
          ? '昨天'
          : `${date.getMonth() + 1}/${date.getDate()} ${WEEKDAYS[date.getDay()]}`;

    return {
      date: key,
      label,
      total: bucket.total,
      remembered: bucket.remembered,
      retention:
        bucket.total === 0 ? null : Math.round((bucket.remembered / bucket.total) * 100),
      distribution: {
        forget: bucket.forget,
        fuzzy: bucket.fuzzy,
        remember: bucket.remember,
        easy: bucket.easy,
      },
    };
  });
  const reviewLogDocuments = db
    .prepare(
      `SELECT DISTINCT d.id, d.filename
         FROM review_logs l
         JOIN questions q ON l.item_type = 'question' AND q.id = l.item_id
         JOIN documents d ON d.id = q.document_id
        ORDER BY d.filename`,
    )
    .all() as Array<{ id: number; filename: string }>;

  const logTotal = logRows.length;
  const logRemembered = logRows.filter((row) => row.grade >= 3).length;

  const review = getReviewToday(now).stats;

  return {
    generatedAt: now.toISOString(),
    content: {
      documents: countRows('documents'),
      passages: countRows('raw_passages'),
      knowledge: { ...knowledge, total: knowledge.draft + knowledge.published },
      questions: { ...questions, total: questions.draft + questions.published },
      flashcards: {
        ...flashcardByType,
        total: flashcardByType.knowledge + flashcardByType.wrong + flashcardByType.memory,
      },
      wrongAnswers: countRows('wrong_answers'),
      attempts: attemptRow.total,
      correctAttempts: attemptRow.correct,
      accuracy:
        attemptRow.total === 0 ? null : Math.round((attemptRow.correct / attemptRow.total) * 100),
    },
    review,
    forecast,
    reviewLogs: {
      days: reviewLogDays,
      total: logTotal,
      remembered: logRemembered,
      retention: logTotal === 0 ? null : Math.round((logRemembered / logTotal) * 100),
    },
    reviewLogDocuments,
    streak: {
      current: streakCurrent,
      activeToday,
    },
    trend,
  };
}
