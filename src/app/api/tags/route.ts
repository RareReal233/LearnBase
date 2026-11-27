import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { isTagItemType, normalizeTags } from '@/lib/tags/constants';
import { getItemTags, listTagsForItems, setItemTags } from '@/lib/tags/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 读取单个条目的认知标签。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const url = new URL(request.url);
  const itemType = url.searchParams.get('itemType');
  if (!isTagItemType(itemType)) {
    return NextResponse.json(
      { ok: false, error: 'itemType 必须是 knowledge_point / question / flashcard。' },
      { status: 400, headers: NO_STORE },
    );
  }

  // 批量读取：?itemType=question&ids=1,2,3
  const idsParam = url.searchParams.get('ids');
  if (idsParam !== null) {
    const ids = idsParam
      .split(',')
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isInteger(value) && value > 0);
    const map = listTagsForItems(itemType, ids);
    return NextResponse.json(
      { ok: true, tagsByItem: Object.fromEntries(map) },
      { headers: NO_STORE },
    );
  }

  const itemId = Number(url.searchParams.get('itemId'));
  if (!Number.isInteger(itemId) || itemId <= 0) {
    return NextResponse.json(
      { ok: false, error: 'itemId 必须为正整数。' },
      { status: 400, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    { ok: true, tags: getItemTags(itemType, itemId) },
    { headers: NO_STORE },
  );
}

/** 覆盖保存单个条目的认知标签。 */
export async function PUT(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { itemType?: unknown; itemId?: unknown; tags?: unknown }
    | null;
  if (!body || !isTagItemType(body.itemType)) {
    return NextResponse.json(
      { ok: false, error: 'itemType 必须是 knowledge_point / question / flashcard。' },
      { status: 400, headers: NO_STORE },
    );
  }
  const itemId = Number(body.itemId);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的条目 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!Array.isArray(body.tags)) {
    return NextResponse.json({ ok: false, error: 'tags 必须是数组。' }, { status: 400, headers: NO_STORE });
  }
  if (normalizeTags(body.tags).length !== body.tags.length) {
    return NextResponse.json(
      { ok: false, error: '标签只能取「记忆 / 理解 / 应用」，且不允许重复。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const result = setItemTags(body.itemType, itemId, body.tags);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 404, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, tags: result.tags }, { headers: NO_STORE });
}
