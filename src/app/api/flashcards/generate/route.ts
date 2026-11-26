import { NextResponse } from 'next/server';
import { AIConfigError } from '@/lib/ai/provider';
import { FlashcardAIError } from '@/lib/flashcards/ai';
import {
  FlashcardSourceError,
  generateKnowledgeFlashcard,
  generateKnowledgeFlashcards,
  generateWrongFlashcard,
} from '@/lib/flashcards/generate';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

function errorResponse(error: unknown) {
  if (error instanceof FlashcardSourceError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 404, headers: NO_STORE });
  }
  if (error instanceof FlashcardAIError || error instanceof AIConfigError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
  }
  return NextResponse.json({ ok: false, error: '闪卡生成失败，请稍后重试。' }, { status: 500, headers: NO_STORE });
}

/** 生成知识闪卡（单张/批量）或错题闪卡；同一 source 重复触发返回已有卡。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON 对象。' }, { status: 400, headers: NO_STORE });
  }

  try {
    if (body.target === 'wrong') {
      const wrongAnswerId = Number(body.wrongAnswerId);
      if (!Number.isInteger(wrongAnswerId) || wrongAnswerId <= 0) {
        return NextResponse.json({ ok: false, error: '无效的错题 ID。' }, { status: 400, headers: NO_STORE });
      }
      const result = generateWrongFlashcard(wrongAnswerId);
      return NextResponse.json(
        { ok: true, id: result.card.id, card: result.card, skipped: result.skipped },
        { headers: NO_STORE },
      );
    }

    if (body.target === 'knowledge') {
      if (Array.isArray(body.knowledgePointIds)) {
        const ids = body.knowledgePointIds
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value > 0);
        if (ids.length === 0) {
          return NextResponse.json({ ok: false, error: '请提供知识点 ID。' }, { status: 400, headers: NO_STORE });
        }
        const result = await generateKnowledgeFlashcards(ids);
        return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
      }

      const knowledgePointId = Number(body.knowledgePointId);
      if (!Number.isInteger(knowledgePointId) || knowledgePointId <= 0) {
        return NextResponse.json({ ok: false, error: '无效的知识点 ID。' }, { status: 400, headers: NO_STORE });
      }
      const result = await generateKnowledgeFlashcard(knowledgePointId);
      return NextResponse.json(
        { ok: true, id: result.card.id, card: result.card, skipped: result.skipped },
        { headers: NO_STORE },
      );
    }

    return NextResponse.json({ ok: false, error: 'target 必须是 knowledge 或 wrong。' }, { status: 400, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
