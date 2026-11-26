import type { ReviewQueueItem } from './repository';

export type ReviewSessionOrder = 'wrong_first' | 'flashcard_first';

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
  order: ReviewSessionOrder;
  queue: ReviewQueueItem[];
  index: number;
  finished: boolean;
  createdAt: string;
};

/**
 * 会话推送顺序（掌握度低优先）：
 * 1. 先按用户选择的组（错题优先 / 闪卡优先）；
 * 2. 同组内 lapses 多者优先；
 * 3. lapses 相同则 ease 低者优先；
 * 4. 再按 interval_days 短者优先；
 * 5. 最后按 reviewId 升序，保证同一队列的顺序固定可复现。
 */
export function orderSessionQueue(
  queue: ReviewQueueItem[],
  order: ReviewSessionOrder,
): ReviewQueueItem[] {
  const groupRank = (item: ReviewQueueItem): number => {
    if (order === 'wrong_first') return item.kind === 'wrong_question' ? 0 : 1;
    return item.kind === 'flashcard' ? 0 : 1;
  };

  return [...queue].sort((a, b) => {
    const group = groupRank(a) - groupRank(b);
    if (group !== 0) return group;
    if (b.lapses !== a.lapses) return b.lapses - a.lapses;
    if (a.ease !== b.ease) return a.ease - b.ease;
    if (a.intervalDays !== b.intervalDays) return a.intervalDays - b.intervalDays;
    return a.reviewId - b.reviewId;
  });
}
