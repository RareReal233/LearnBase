import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { getQuestionHint, QuestionTutoringError } from '@/lib/questions/tutoring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 渐进提示限流：30 次/分钟；命中缓存不调用模型但共享接口频次。 */
const hintLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = hintLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '提示请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  const questionId = Number.parseInt(id, 10);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的习题 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { level?: unknown } | null;
  if (body?.level !== 1 && body?.level !== 2) {
    return NextResponse.json(
      { ok: false, error: '提示级别只能是 1 或 2。' },
      { status: 400, headers: NO_STORE },
    );
  }
  const level = body.level;

  try {
    const result = await getQuestionHint(questionId, level);
    return NextResponse.json(
      { ok: true, level, hint: result.hint, cached: result.cached },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
    }
    if (error instanceof QuestionTutoringError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: NO_STORE },
      );
    }
    if (error instanceof AIRequestError) {
      return NextResponse.json(
        { ok: false, error: `AI 调用失败：${error.message}` },
        { status: 502, headers: NO_STORE },
      );
    }
    const message = error instanceof Error ? error.message : '未知错误';
    return NextResponse.json(
      { ok: false, error: `AI 提示失败：${message}` },
      { status: 502, headers: NO_STORE },
    );
  }
}
