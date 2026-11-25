/**
 * 进程内滑动窗口限流（仅供本地单用户场景）。
 * 状态保存在模块内存中，重启进程即清空。
 */

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 10;

const hits: number[] = [];

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSeconds: number };

export function consumeRateLimit(now: number = Date.now()): RateLimitResult {
  while (hits.length > 0 && now - hits[0] >= WINDOW_MS) {
    hits.shift();
  }

  if (hits.length >= MAX_REQUESTS) {
    const retryAfterMs = WINDOW_MS - (now - hits[0]);
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
  }

  hits.push(now);
  return { ok: true, remaining: MAX_REQUESTS - hits.length };
}
