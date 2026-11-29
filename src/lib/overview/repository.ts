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

export type HeatmapDay = {
  /** 本地日期 YYYY-MM-DD。 */
  date: string;
  reviews: number;
  attempts: number;
  correct: number;
  wrong: number;
  exams: number;
  /** 学习量权重：1 次复习 / 1 题作答 / 1 场考试各计 1。 */
  total: number;
  /** 当天复习涉及的资料（最多 3 条，便于悬停浮层展示）。 */
  reviewDocuments: Array<{ name: string; count: number }>;
};

export type OverviewHeatmap = {
  /** 从起始周的周日到当天，按天连续（7 的倍数 + 1 个自然日）。 */
  days: HeatmapDay[];
  startDate: string;
  endDate: string;
  maxTotal: number;
  activeDays: number;
  totalReviews: number;
  totalAttempts: number;
  totalExams: number;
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
  heatmap: OverviewHeatmap;
};

/** 概览统计只计入未删项，并排除来源文档已删除的内容。 */
function countRows(table: 'documents' | 'raw_passages'): number {
  const sql =
    table === 'documents'
      ? 'SELECT COUNT(1) AS c FROM documents WHERE deleted_at IS NULL'
      : `SELECT COUNT(1) AS c
           FROM raw_passages p
           JOIN documents d ON d.id = p.document_id
          WHERE d.deleted_at IS NULL`;
  return (getDb().prepare(sql).get() as { c: number }).c;
}

function statusCounts(table: 'knowledge_points' | 'questions'): { draft: number; published: number } {
  const rows = getDb()
    .prepare(
      `SELECT t.status, COUNT(1) AS c
         FROM ${table} t
         JOIN documents d ON d.id = t.document_id
        WHERE t.deleted_at IS NULL AND d.deleted_at IS NULL
        GROUP BY t.status`,
    )
    .all() as Array<{ status: string; c: number }>;

  return {
    draft: rows.find((row) => row.status === 'draft')?.c ?? 0,
    published: rows.find((row) => row.status === 'published')?.c ?? 0,
  };
}

function flashcardCounts(): { knowledge: number; wrong: number; memory: number } {
  const rows = getDb()
    .prepare(
      `SELECT f.type, COUNT(1) AS c
         FROM flashcards f
        WHERE f.deleted_at IS NULL
          AND (
            f.source_kind = 'memory'
            OR (f.source_kind = 'knowledge_point' AND EXISTS (
              SELECT 1 FROM knowledge_points k
                JOIN documents d ON d.id = k.document_id
               WHERE k.id = f.source_id AND k.deleted_at IS NULL AND d.deleted_at IS NULL
            ))
            OR (f.source_kind = 'wrong_answer' AND EXISTS (
              SELECT 1 FROM wrong_answers w
                JOIN questions q ON q.id = w.question_id
                JOIN documents d ON d.id = q.document_id
               WHERE w.id = f.source_id AND q.deleted_at IS NULL AND d.deleted_at IS NULL
            ))
          )
        GROUP BY f.type`,
    )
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

/**
 * 近 12 个月学习热力图：按本地日期聚合 review_logs / attempts / exams。
 * 权重假设：1 次复习、1 题作答、1 场考试各计 1（仅用于色深分档）。
 */
function buildHeatmap(now: Date): OverviewHeatmap {
  const db = getDb();
  const end = startOfLocalDay(now);
  let start = addLocalDays(end, -364);
  // 对齐到所在周的周日，保证列 = 周、行 = 星期。
  start = addLocalDays(start, -start.getDay());

  const reviewRows = db
    .prepare(
      `SELECT l.reviewed_at AS at,
              COALESCE(dq.filename, dk.filename, dw.filename) AS filename
         FROM review_logs l
         LEFT JOIN questions q ON l.item_type = 'question' AND q.id = l.item_id
         LEFT JOIN documents dq ON dq.id = q.document_id
         LEFT JOIN flashcards f ON l.item_type = 'flashcard' AND f.id = l.item_id
         LEFT JOIN knowledge_points k
           ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
         LEFT JOIN documents dk ON dk.id = k.document_id
         LEFT JOIN wrong_answers w
           ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
         LEFT JOIN questions qw ON qw.id = w.question_id
         LEFT JOIN documents dw ON dw.id = qw.document_id
        WHERE l.reviewed_at >= ?`,
    )
    .all(start.toISOString()) as Array<{ at: string; filename: string | null }>;

  const attemptRows = db
    .prepare(
      `SELECT a.created_at AS at, a.is_correct AS correct
         FROM attempts a
        WHERE a.created_at >= ?`,
    )
    .all(start.toISOString()) as Array<{ at: string; correct: number }>;

  const examRows = db
    .prepare(
      `SELECT e.submitted_at AS at
         FROM exams e
        WHERE e.status = 'finished' AND e.submitted_at IS NOT NULL AND e.submitted_at >= ?`,
    )
    .all(start.toISOString()) as Array<{ at: string }>;

  const byDay = new Map<
    string,
    {
      reviews: number;
      attempts: number;
      correct: number;
      wrong: number;
      exams: number;
      documents: Map<string, number>;
    }
  >();

  const bucketOf = (key: string) => {
    let bucket = byDay.get(key);
    if (!bucket) {
      bucket = {
        reviews: 0,
        attempts: 0,
        correct: 0,
        wrong: 0,
        exams: 0,
        documents: new Map<string, number>(),
      };
      byDay.set(key, bucket);
    }
    return bucket;
  };

  for (const row of reviewRows) {
    const bucket = bucketOf(localDateKey(new Date(row.at)));
    bucket.reviews += 1;
    if (row.filename) {
      bucket.documents.set(row.filename, (bucket.documents.get(row.filename) ?? 0) + 1);
    }
  }
  for (const row of attemptRows) {
    const bucket = bucketOf(localDateKey(new Date(row.at)));
    bucket.attempts += 1;
    if (row.correct === 1) bucket.correct += 1;
    else bucket.wrong += 1;
  }
  for (const row of examRows) {
    const bucket = bucketOf(localDateKey(new Date(row.at)));
    bucket.exams += 1;
  }

  const days: HeatmapDay[] = [];
  let totals = { reviews: 0, attempts: 0, exams: 0 };
  let maxTotal = 0;
  let activeDays = 0;

  for (
    let cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    cursor.getTime() <= end.getTime();
    cursor = addLocalDays(cursor, 1)
  ) {
    const key = localDateKey(cursor);
    const bucket = byDay.get(key);
    const reviews = bucket?.reviews ?? 0;
    const attempts = bucket?.attempts ?? 0;
    const exams = bucket?.exams ?? 0;
    const total = reviews + attempts + exams;

    const reviewDocuments = bucket
      ? Array.from(bucket.documents.entries())
          .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
          .slice(0, 3)
          .map(([name, count]) => ({ name, count }))
      : [];

    days.push({
      date: key,
      reviews,
      attempts,
      correct: bucket?.correct ?? 0,
      wrong: bucket?.wrong ?? 0,
      exams,
      total,
      reviewDocuments,
    });

    totals = {
      reviews: totals.reviews + reviews,
      attempts: totals.attempts + attempts,
      exams: totals.exams + exams,
    };
    if (total > maxTotal) maxTotal = total;
    if (total > 0) activeDays += 1;
  }

  return {
    days,
    startDate: localDateKey(start),
    endDate: localDateKey(end),
    maxTotal,
    activeDays,
    totalReviews: totals.reviews,
    totalAttempts: totals.attempts,
    totalExams: totals.exams,
  };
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
    .prepare(
      `SELECT COUNT(1) AS total, COALESCE(SUM(a.is_correct), 0) AS correct
         FROM attempts a
         JOIN questions q ON q.id = a.question_id
         JOIN documents d ON d.id = q.document_id
        WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL`,
    )
    .get() as { total: number; correct: number };

  const forecastRows = db
    .prepare(
      `SELECT r.item_type AS itemType, r.due_at AS dueAt
         FROM review_state r
         LEFT JOIN wrong_answers w
           ON r.item_type = 'question' AND w.question_id = r.item_id
        WHERE r.due_at >= ? AND r.due_at < ?
          AND ${ACTIVE_REVIEW_ITEM}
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
    .prepare(
      `SELECT a.created_at AS createdAt
         FROM attempts a
         JOIN questions q ON q.id = a.question_id
         JOIN documents d ON d.id = q.document_id
        WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL`,
    )
    .all() as Array<{ createdAt: string }>;
  const reviewActivity = db
    .prepare(
      `SELECT r.last_reviewed_at AS lastReviewedAt
         FROM review_state r
        WHERE r.last_reviewed_at IS NOT NULL AND ${ACTIVE_REVIEW_ITEM}`,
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
      `SELECT l.grade, l.reviewed_at AS reviewedAt
         FROM review_logs l
         JOIN review_state r ON r.item_type = l.item_type AND r.item_id = l.item_id
        WHERE l.reviewed_at >= ? AND l.reviewed_at < ?
          AND ${ACTIVE_REVIEW_ITEM}`,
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
        WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL
        ORDER BY d.filename`,
    )
    .all() as Array<{ id: number; filename: string }>;

  const logTotal = logRows.length;
  const logRemembered = logRows.filter((row) => row.grade >= 3).length;

  const review = getReviewToday(now).stats;
  const heatmap = buildHeatmap(now);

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
      wrongAnswers: (
        db
          .prepare(
            `SELECT COUNT(1) AS c FROM wrong_answers w
               JOIN questions q ON q.id = w.question_id
               JOIN documents d ON d.id = q.document_id
              WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL`,
          )
          .get() as { c: number }
      ).c,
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
    heatmap,
  };
}
