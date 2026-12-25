import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { overrideQuizReviewGrade, QuizReviewError } from '@/lib/review/quiz';
import { isReviewGrade } from '@/lib/review/sm2';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 改判限流：60 次/分钟。 */
const overrideLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

/** 改判提问式复习简答/计算题的 AI 评分（回滚旧判分并重算复习调度与错题本）。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = overrideLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '改判过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { attemptId?: unknown; questionId?: unknown; grade?: unknown }
    | null;

  const attemptId = Number(body?.attemptId);
  if (!body || !Number.isInteger(attemptId) || attemptId <= 0) {
    return NextResponse.json(
      { ok: false, error: '无效的作答记录 ID。' },
      { status: 400, headers: NO_STORE },
    );
  }
  const questionId = Number(body.questionId);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的习题 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!isReviewGrade(body.grade)) {
    return NextResponse.json(
      { ok: false, error: '评分只能是 2 / 3 / 4 / 5。' },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const result = overrideQuizReviewGrade({
      attemptId,
      questionId,
      grade: body.grade,
    });
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof QuizReviewError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: NO_STORE },
      );
    }
    const message = error instanceof Error ? error.message : '未知错误';
    return NextResponse.json(
      { ok: false, error: `改判失败：${message}` },
      { status: 500, headers: NO_STORE },
    );
  }
}
