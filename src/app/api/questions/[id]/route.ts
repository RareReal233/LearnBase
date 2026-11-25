import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { deleteQuestion, setQuestionStatus } from '@/lib/questions/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 习题审核：发布 / 退回草稿。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const questionId = Number.parseInt(id, 10);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的习题 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || (body.status !== 'draft' && body.status !== 'published')) {
    return NextResponse.json(
      { ok: false, error: 'status 只接受 draft 或 published。' },
      { status: 400, headers: NO_STORE },
    );
  }

  if (!setQuestionStatus(questionId, body.status)) {
    return NextResponse.json({ ok: false, error: '习题不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const questionId = Number.parseInt(id, 10);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的习题 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteQuestion(questionId)) {
    return NextResponse.json({ ok: false, error: '习题不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
