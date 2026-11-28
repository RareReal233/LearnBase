import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { startExam } from '@/lib/exam/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 开始考试：写入 started_at（计时起点）。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const examId = Number.parseInt(id, 10);
  if (!Number.isInteger(examId) || examId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的考试 ID。' }, { status: 400, headers: NO_STORE });
  }

  const result = startExam(examId);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, startedAt: result.startedAt }, { headers: NO_STORE });
}
