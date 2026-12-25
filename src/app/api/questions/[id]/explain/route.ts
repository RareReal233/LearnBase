import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { explainQuestion, QuestionExplainError } from '@/lib/questions/explain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** AI 讲解限流：20 次/分钟；命中缓存不消耗模型调用但共享接口频次。 */
const explainLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = explainLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'AI 讲解请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  const questionId = Number.parseInt(id, 10);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的习题 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { userAnswer?: unknown; source?: unknown }
    | null;
  const userAnswer = body?.userAnswer ?? null;
  const rawSource = body?.source;
  if (rawSource !== undefined && rawSource !== null && rawSource !== 'practice' && rawSource !== 'quiz') {
    return NextResponse.json(
      { ok: false, error: 'source 只能是 practice 或 quiz。' },
      { status: 400, headers: NO_STORE },
    );
  }
  const source = rawSource === 'quiz' ? 'quiz' : 'practice';

  try {
    const result = await explainQuestion(questionId, userAnswer, source);
    return NextResponse.json(
      { ok: true, explanation: result.explanation, cached: result.cached },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
    }
    if (error instanceof QuestionExplainError) {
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
      { ok: false, error: `AI 讲解失败：${message}` },
      { status: 502, headers: NO_STORE },
    );
  }
}
