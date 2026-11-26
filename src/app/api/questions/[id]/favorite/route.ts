import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { setQuestionFavorited } from '@/lib/questions/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 收藏 / 取消收藏单道题目（收藏属题目属性，题库与错题本共享）。 */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const questionId = Number.parseInt(id, 10);
  if (!Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的题目 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { favorited?: unknown } | null;
  if (!body || typeof body !== 'object' || typeof body.favorited !== 'boolean') {
    return NextResponse.json(
      { ok: false, error: '请求体需包含布尔值 favorited。' },
      { status: 400, headers: NO_STORE },
    );
  }

  if (!setQuestionFavorited(questionId, body.favorited)) {
    return NextResponse.json({ ok: false, error: '题目不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, favorited: body.favorited }, { headers: NO_STORE });
}
