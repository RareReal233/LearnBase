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
  review: {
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
    limit: number;
    limitReached: boolean;
  };
  forecast: OverviewDay[];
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

/** 学习概览：内容资产、今日复习与未来 7 天到期预测（不依赖图表库）。 */
export function getOverview(now: Date = new Date()): Overview {
  const db = getDb();
  const startToday = startOfLocalDay(now);
  const endForecast = addLocalDays(startToday, 7);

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
    streak: {
      current: streakCurrent,
      activeToday,
    },
    trend,
  };
}
