'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ReviewToday } from './repository';
import {
  forgottenStorageKey,
  localDateKey,
  orderSessionQueue,
  reviewItemKey,
  REVIEW_FORGOTTEN_PREFIX,
  REVIEW_SESSION_PREFIX,
  sessionStorageKey,
  type ReviewSessionSnapshot,
} from './session';
import type { ReviewGrade } from './sm2';

/** 会话状态 hook：localStorage 键含日期，跨日旧键在挂载时清理。 */
export function useReviewSession(today: ReviewToday) {
  const [snapshot, setSnapshot] = useState<ReviewSessionSnapshot | null>(null);
  const [forgottenToday, setForgottenToday] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const todayKey = localDateKey();

    try {
      // 清理非今天的旧会话与计数，保证跨日后从新队列重建。
      for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
        const key = window.localStorage.key(index);
        if (!key) continue;
        const managed =
          key.startsWith(REVIEW_SESSION_PREFIX) || key.startsWith(REVIEW_FORGOTTEN_PREFIX);
        if (managed && !key.endsWith(todayKey)) {
          window.localStorage.removeItem(key);
        }
      }

      const rawSession = window.localStorage.getItem(sessionStorageKey());
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as ReviewSessionSnapshot | null;
        if (
          parsed &&
          parsed.date === todayKey &&
          Array.isArray(parsed.queue) &&
          typeof parsed.index === 'number'
        ) {
          // 以服务端为准：剔除今日已落库评分的项，以及已不在到期集合中的项。
          const reviewed = new Set(today.reviewedKeys);
          const allowed = new Set(today.remainingKeys);
          const queue = parsed.queue.filter((item) => {
            const key = reviewItemKey(item);
            return allowed.has(key) && !reviewed.has(key);
          });

          const current = parsed.queue[parsed.index];
          let nextIndex = 0;
          if (current && queue.some((item) => reviewItemKey(item) === reviewItemKey(current))) {
            nextIndex = queue.findIndex(
              (item) => reviewItemKey(item) === reviewItemKey(current),
            );
          } else {
            let nextKey: string | null = null;
            for (let index = parsed.index + 1; index < parsed.queue.length; index += 1) {
              const key = reviewItemKey(parsed.queue[index]);
              if (queue.some((item) => reviewItemKey(item) === key)) {
                nextKey = key;
                break;
              }
            }
            nextIndex = nextKey
              ? queue.findIndex((item) => reviewItemKey(item) === nextKey)
              : queue.length;
          }

          const finished =
            Boolean(parsed.finished) || queue.length === 0 || nextIndex >= queue.length;
          const nextSnapshot: ReviewSessionSnapshot = {
            ...parsed,
            queue,
            index: finished ? Math.max(0, queue.length - 1) : nextIndex,
            finished,
          };

          setSnapshot(nextSnapshot);
          window.localStorage.setItem(sessionStorageKey(), JSON.stringify(nextSnapshot));
        }
      }

      const rawForgotten = window.localStorage.getItem(forgottenStorageKey());
      const forgotten = Number.parseInt(rawForgotten ?? '', 10);
      if (Number.isFinite(forgotten) && forgotten > 0) setForgottenToday(forgotten);
    } catch {
      // localStorage 不可用或内容损坏时按无会话处理。
    }

    setReady(true);
    // 只在挂载时读取一次；评分后的 today 更新由 advance 负责推进。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback((next: ReviewSessionSnapshot) => {
    setSnapshot(next);
    try {
      window.localStorage.setItem(sessionStorageKey(), JSON.stringify(next));
    } catch {
      // 忽略写入失败，本次会话仍可在内存中继续。
    }
  }, []);

  /** 开始或续接会话；已有未完成会话时直接返回 true（从断点继续）。 */
  const start = useCallback((): boolean => {
    const todayKey = localDateKey();

    if (
      snapshot &&
      snapshot.date === todayKey &&
      !snapshot.finished &&
      snapshot.index < snapshot.queue.length
    ) {
      return true;
    }

    if (today.queue.length === 0) return false;

    persist({
      date: todayKey,
      queue: orderSessionQueue(today.queue),
      index: 0,
      finished: false,
      createdAt: new Date().toISOString(),
    });
    return true;
  }, [snapshot, today.queue, persist]);

  /** 评分成功后推进到下一张；忘记（grade=2）累计到当日计数。 */
  const advance = useCallback(
    (grade: ReviewGrade) => {
      if (!snapshot) return;

      const nextIndex = snapshot.index + 1;
      persist({
        ...snapshot,
        index: nextIndex,
        finished: nextIndex >= snapshot.queue.length,
      });

      if (grade === 2) {
        setForgottenToday((current) => {
          const next = current + 1;
          try {
            window.localStorage.setItem(forgottenStorageKey(), String(next));
          } catch {
            // 忽略写入失败
          }
          return next;
        });
      }
    },
    [snapshot, persist],
  );

  /** 清空当前会话（用于已完成后重新开始），当日忘记计数保留。 */
  const reset = useCallback(() => {
    try {
      window.localStorage.removeItem(sessionStorageKey());
    } catch {
      // 忽略删除失败
    }
    setSnapshot(null);
  }, []);

  return { ready, snapshot, forgottenToday, start, advance, reset };
}
