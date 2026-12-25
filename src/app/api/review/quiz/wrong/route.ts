import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { ensureQuestionsInWrongBook } from '@/lib/review/quiz';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const wrongLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

/** 小结页「一键把错题加入错题本」：幂等补齐，不重复累加错误次数。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }
  const limit = wrongLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '操作过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => null)) as { questionIds?: unknown } | null;
  if (!Array.isArray(body?.questionIds) || body.questionIds.length === 0 || body.questionIds.length > 50) {
    return NextResponse.json(
      { ok: false, error: 'questionIds 必须是 1–50 个题目 ID。' },
      { status: 400, headers: NO_STORE },
    );
  }
  const questionIds = [...new Set(body.questionIds.map((value) => Number(value)))].filter(
    (value) => Number.isInteger(value) && value > 0,
  );
  if (questionIds.length === 0) {
    return NextResponse.json({ ok: false, error: '无效的题目 ID。' }, { status: 400, headers: NO_STORE });
  }

  const result = ensureQuestionsInWrongBook(questionIds);
  return NextResponse.json(
    { ok: true, added: result.added.length, existing: result.existing.length },
    { headers: NO_STORE },
  );
}
