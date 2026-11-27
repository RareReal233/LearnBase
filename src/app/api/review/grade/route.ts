import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { gradeReview, ReviewError, type ReviewItemType } from '@/lib/review/repository';
import { isReviewGrade } from '@/lib/review/sm2';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 评分并推进 SM-2 调度，返回更新后的今日队列与统计。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON 对象。' }, { status: 400, headers: NO_STORE });
  }

  const itemType = body.itemType;
  if (itemType !== 'flashcard' && itemType !== 'question') {
    return NextResponse.json(
      { ok: false, error: 'itemType 必须是 flashcard 或 question。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const itemId = Number(body.itemId);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的复习项 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!isReviewGrade(body.grade)) {
    return NextResponse.json(
      { ok: false, error: 'grade 必须是 2（忘记）、3（模糊）、4（记得）或 5（简单）。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const rawKey = body.idempotencyKey;
  if (rawKey !== undefined && (typeof rawKey !== 'string' || rawKey.length > 200)) {
    return NextResponse.json(
      { ok: false, error: 'idempotencyKey 必须是不超过 200 字的字符串。' },
      { status: 400, headers: NO_STORE },
    );
  }
  const idempotencyKey = typeof rawKey === 'string' ? rawKey : null;

  try {
    const result = gradeReview({
      itemType: itemType as ReviewItemType,
      itemId,
      grade: body.grade,
      idempotencyKey,
    });
    return NextResponse.json(
      { ok: true, today: result.today, alreadyProcessed: result.alreadyProcessed },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof ReviewError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      { ok: false, error: '评分失败，请稍后重试。' },
      { status: 500, headers: NO_STORE },
    );
  }
}
