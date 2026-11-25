import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { deleteWrongAnswer } from '@/lib/practice/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 从错题本移除一条（作答历史仍保留在 attempts 表）。 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const wrongId = Number.parseInt(id, 10);
  if (!Number.isInteger(wrongId) || wrongId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的错题 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteWrongAnswer(wrongId)) {
    return NextResponse.json({ ok: false, error: '错题记录不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
