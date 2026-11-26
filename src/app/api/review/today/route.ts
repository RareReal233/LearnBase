import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { getReviewToday } from '@/lib/review/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 今日复习队列与统计；按验收要求同样做同源校验。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  try {
    return NextResponse.json({ ok: true, today: getReviewToday() }, { headers: NO_STORE });
  } catch {
    return NextResponse.json(
      { ok: false, error: '读取今日复习队列失败。' },
      { status: 500, headers: NO_STORE },
    );
  }
}
