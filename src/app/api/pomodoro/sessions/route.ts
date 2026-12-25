import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import {
  getTodayFocusSummary,
  PomodoroError,
  recordPomodoroSession,
} from '@/lib/pomodoro/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const sessionLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

/** 今日专注汇总（供调试/验收）。 */
export async function GET() {
  return NextResponse.json({ ok: true, today: getTodayFocusSummary() }, { headers: NO_STORE });
}

/** 一段专注结束时记录：{ startedAt, durationSeconds, todoId? }。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }
  const limit = sessionLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { startedAt?: unknown; durationSeconds?: unknown; todoId?: unknown; endedAt?: unknown }
    | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON 对象。' }, { status: 400, headers: NO_STORE });
  }

  try {
    const result = recordPomodoroSession(body);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof PomodoroError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      { ok: false, error: '记录专注失败，请稍后重试。' },
      { status: 500, headers: NO_STORE },
    );
  }
}
