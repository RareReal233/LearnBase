import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { deleteFlashcard, updateFlashcard } from '@/lib/flashcards/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_FRONT_BACK = 4000;
const MAX_NOTE = 2000;

async function readId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const value = Number.parseInt(id, 10);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** 编辑闪卡正面/背面/备注；不改来源与类型。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const id = await readId(context);
  if (id === null) {
    return NextResponse.json({ ok: false, error: '无效的闪卡 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON 对象。' }, { status: 400, headers: NO_STORE });
  }

  const front = typeof body.front === 'string' ? body.front.trim() : '';
  const back = typeof body.back === 'string' ? body.back.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';

  if (!front || !back) {
    return NextResponse.json({ ok: false, error: '正面和背面不能为空。' }, { status: 400, headers: NO_STORE });
  }
  if (front.length > MAX_FRONT_BACK || back.length > MAX_FRONT_BACK) {
    return NextResponse.json(
      { ok: false, error: `正面/背面不能超过 ${MAX_FRONT_BACK} 字。` },
      { status: 400, headers: NO_STORE },
    );
  }
  if (note.length > MAX_NOTE) {
    return NextResponse.json(
      { ok: false, error: `备注不能超过 ${MAX_NOTE} 字。` },
      { status: 400, headers: NO_STORE },
    );
  }

  if (!updateFlashcard(id, { front, back, note: note || null })) {
    return NextResponse.json({ ok: false, error: '闪卡不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const id = await readId(context);
  if (id === null) {
    return NextResponse.json({ ok: false, error: '无效的闪卡 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteFlashcard(id)) {
    return NextResponse.json({ ok: false, error: '闪卡不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
