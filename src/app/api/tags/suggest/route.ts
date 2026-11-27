import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { suggestTags, TagSuggestionError } from '@/lib/tags/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_ITEMS = 20;

/** 标签建议接口限流：20 次/分钟；一次请求最多 20 条。 */
const suggestLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });

/** 显式触发的 AI 标签建议：只返回建议，不写库。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = suggestLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '标签建议请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { itemType?: unknown; ids?: unknown }
    | null;
  const itemType = body?.itemType;
  if (itemType !== 'knowledge_point' && itemType !== 'question' && itemType !== 'flashcard') {
    return NextResponse.json(
      { ok: false, error: 'itemType 只支持 knowledge_point / question / flashcard。' },
      { status: 400, headers: NO_STORE },
    );
  }
  if (!Array.isArray(body?.ids) || body.ids.length === 0 || body.ids.length > MAX_ITEMS) {
    return NextResponse.json(
      { ok: false, error: `ids 必须是 1–${MAX_ITEMS} 个条目 ID。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const ids = [...new Set(body.ids.map((value) => Number(value)))].filter(
    (value) => Number.isInteger(value) && value > 0,
  );
  if (ids.length === 0) {
    return NextResponse.json({ ok: false, error: '无效的条目 ID。' }, { status: 400, headers: NO_STORE });
  }

  try {
    const suggestions = await suggestTags(itemType, ids);
    if (suggestions.length === 0) {
      return NextResponse.json(
        { ok: false, error: '条目不存在、已删除或 AI 未返回有效标签。' },
        { status: 422, headers: NO_STORE },
      );
    }
    return NextResponse.json({ ok: true, suggestions }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
    }
    if (error instanceof TagSuggestionError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
    }
    const message = error instanceof AIRequestError || error instanceof Error ? error.message : '未知错误';
    return NextResponse.json(
      { ok: false, error: `AI 调用失败：${message}` },
      { status: 502, headers: NO_STORE },
    );
  }
}
