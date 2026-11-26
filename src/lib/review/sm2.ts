/**
 * 手写 SM-2 调度（字段预留向 FSRS 迁移）。
 *
 * 评分四档映射：
 *   忘记 = 2、模糊 = 3、记得 = 4、简单 = 5
 *
 * ease（难度系数）按 SM-2 公式更新：
 *   EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
 *   下限固定为 1.3
 *
 * 间隔推进：
 *   q < 3（忘记）：reps 重置为 0，lapses + 1，interval = 1 天（次日重来）
 *   q >= 3：reps + 1；
 *     reps = 1 → interval = 1 天
 *     reps = 2 → interval = 6 天
 *     reps > 2 → interval = round(上一次 interval * 新 ease)
 *
 * 到期时间 = 当前时间 + interval 天（ISO 字符串，便于直接比较）。
 */

export const MIN_EASE = 1.3;

export type ReviewGrade = 2 | 3 | 4 | 5;

export type ReviewStateSnapshot = {
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
};

export type ReviewSchedule = ReviewStateSnapshot & {
  dueAt: string;
  lastReviewedAt: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function isReviewGrade(value: unknown): value is ReviewGrade {
  return value === 2 || value === 3 || value === 4 || value === 5;
}

export function applySm2(
  state: ReviewStateSnapshot,
  grade: ReviewGrade,
  now: Date = new Date(),
): ReviewSchedule {
  const delta = 5 - grade;
  const nextEase = Math.max(
    MIN_EASE,
    state.ease + (0.1 - delta * (0.08 + delta * 0.02)),
  );

  let reps: number;
  let intervalDays: number;
  let lapses = state.lapses;

  if (grade < 3) {
    reps = 0;
    lapses += 1;
    intervalDays = 1;
  } else {
    reps = state.reps + 1;
    if (reps === 1) {
      intervalDays = 1;
    } else if (reps === 2) {
      intervalDays = 6;
    } else {
      intervalDays = Math.max(1, Math.round(state.intervalDays * nextEase));
    }
  }

  const dueAt = new Date(now.getTime() + intervalDays * DAY_MS).toISOString();

  return {
    ease: Number(nextEase.toFixed(2)),
    intervalDays,
    reps,
    lapses,
    dueAt,
    lastReviewedAt: now.toISOString(),
  };
}
