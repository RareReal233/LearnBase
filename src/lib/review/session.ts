import type { ReviewQueueItem } from './repository';

export const REVIEW_SESSION_PREFIX = 'learnbase:review-session:';
export const REVIEW_FORGOTTEN_PREFIX = 'learnbase:review-forgotten:';

/** 本地日期键（YYYY-MM-DD），会话与计数按天隔离，跨日自动失效。 */
export function localDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function sessionStorageKey(date: Date = new Date()): string {
  return `${REVIEW_SESSION_PREFIX}${localDateKey(date)}`;
}

export function forgottenStorageKey(date: Date = new Date()): string {
  return `${REVIEW_FORGOTTEN_PREFIX}${localDateKey(date)}`;
}

export type ReviewSessionSnapshot = {
  date: string;
  queue: ReviewQueueItem[];
  index: number;
  finished: boolean;
  createdAt: string;
};

export function reviewItemKey(item: { kind: string; itemId: number }): string {
  return `${item.kind}:${item.itemId}`;
}

/**
 * 会话推送顺序（全局掌握度优先）：
 * 1. 到期卡（reps > 0）全部排在新卡（reps = 0）之前；
 * 2. 到期卡内：lapses 多者优先 → ease 低者优先 → interval_days 短者优先；
 * 3. 新卡内：按创建时间升序（先入队的先复习）；
 * 4. 同条件按 reviewId 升序，保证顺序固定可复现。
 */
export function compareReviewQueue(a: ReviewQueueItem, b: ReviewQueueItem): number {
  const aNew = a.reps === 0;
  const bNew = b.reps === 0;
  if (aNew !== bNew) return aNew ? 1 : -1;

  if (aNew) {
    const created = a.createdAt.localeCompare(b.createdAt);
    if (created !== 0) return created;
    return a.reviewId - b.reviewId;
  }

  if (b.lapses !== a.lapses) return b.lapses - a.lapses;
  if (a.ease !== b.ease) return a.ease - b.ease;
  if (a.intervalDays !== b.intervalDays) return a.intervalDays - b.intervalDays;
  return a.reviewId - b.reviewId;
}

export function orderSessionQueue(queue: ReviewQueueItem[]): ReviewQueueItem[] {
  return [...queue].sort(compareReviewQueue);
}
