import { NextResponse } from 'next/server';
import { AIConfigError } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { draftMemoryFlashcard, FlashcardAIError } from '@/lib/flashcards/ai';
import { createFlashcard } from '@/lib/flashcards/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_FRONT_BACK = 4000;
const MAX_NOTE = 2000;

/** 手写记忆闪卡，或生成 AI 代写草稿（草稿不落库）。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON 对象。' }, { status: 400, headers: NO_STORE });
  }

  if (body.mode === 'ai-draft') {
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const points = typeof body.points === 'string' ? body.points.trim() : '';

    if (!topic) {
      return NextResponse.json({ ok: false, error: '请填写主题。' }, { status: 400, headers: NO_STORE });
    }
    if (topic.length > 500 || points.length > 2000) {
      return NextResponse.json(
        { ok: false, error: '主题或要点过长。' },
        { status: 400, headers: NO_STORE },
      );
    }

    try {
      const draft = await draftMemoryFlashcard(topic, points);
      return NextResponse.json({ ok: true, draft }, { headers: NO_STORE });
    } catch (error) {
      const message =
        error instanceof FlashcardAIError || error instanceof AIConfigError
          ? error.message
          : 'AI 代写失败，请检查模型配置。';
      return NextResponse.json({ ok: false, error: message }, { status: 502, headers: NO_STORE });
    }
  }

  const type = body.type === undefined ? 'memory' : body.type;
  if (type !== 'memory') {
    return NextResponse.json(
      { ok: false, error: '手写保存仅支持记忆闪卡。' },
      { status: 400, headers: NO_STORE },
    );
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

  const id = createFlashcard({
    type: 'memory',
    sourceKind: 'memory',
    sourceId: null,
    front,
    back,
    note: note || null,
  });

  return NextResponse.json({ ok: true, id }, { headers: NO_STORE });
}
