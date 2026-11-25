/**
 * 进程内滑动窗口限流（仅供本地单用户场景）。
 * 状态保存在模块内存中，重启进程即清空。
 */

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSeconds: number };

export type RateLimiter = (now?: number) => RateLimitResult;

export function createRateLimiter(options: { windowMs: number; max: number }): RateLimiter {
  const { windowMs, max } = options;
  const hits: number[] = [];

  return (now: number = Date.now()): RateLimitResult => {
    while (hits.length > 0 && now - hits[0] >= windowMs) {
      hits.shift();
    }

    if (hits.length >= max) {
      const retryAfterMs = windowMs - (now - hits[0]);
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }

    hits.push(now);
    return { ok: true, remaining: max - hits.length };
  };
}

/** 测试连接接口沿用的额度：10 次/分钟。 */
export const consumeRateLimit = createRateLimiter({ windowMs: 60_000, max: 10 });
