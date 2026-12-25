import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { askQuestionAI, QuestionTutoringError } from '@/lib/questions/tutoring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 看懂答案后的 AI 追问限流：20 次/分钟。 */
const askLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = askLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '追问过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  const questionId = Number.parseInt(id, 10);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的习题 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { userAnswer?: unknown; confusion?: unknown; source?: unknown }
    | null;

  let confusion = '';
  if (body?.confusion !== undefined && body?.confusion !== null) {
    if (typeof body.confusion !== 'string') {
      return NextResponse.json({ ok: false, error: '哪里没懂必须是文字。' }, { status: 400, headers: NO_STORE });
    }
    confusion = body.confusion.trim();
    if (confusion.length > 500) {
      return NextResponse.json(
        { ok: false, error: '哪里没懂最多 500 字。' },
        { status: 400, headers: NO_STORE },
      );
    }
  }

  const rawSource = body?.source;
  if (rawSource !== undefined && rawSource !== null && rawSource !== 'practice' && rawSource !== 'quiz') {
    return NextResponse.json(
      { ok: false, error: 'source 只能是 practice 或 quiz。' },
      { status: 400, headers: NO_STORE },
    );
  }
  const source = rawSource === 'quiz' ? 'quiz' : 'practice';

  try {
    const result = await askQuestionAI({
      questionId,
      userAnswer: body?.userAnswer ?? null,
      confusion,
      source,
    });
    return NextResponse.json(
      { ok: true, answer: result.answer, recordId: result.recordId, createdAt: result.createdAt },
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
      { ok: false, error: `AI 回答失败：${message}` },
      { status: 502, headers: NO_STORE },
    );
  }
}
