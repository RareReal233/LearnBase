import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { getTrash, purgeTrash, purgeTrashItems, type TrashItemType } from '@/lib/trash/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const TYPES: TrashItemType[] = [
  'document',
  'knowledge_point',
  'question',
  'flashcard',
  'map_node',
  'map_note',
  'reader_note',
];
const MAX_ITEMS = 200;

/**
 * 清空回收站或彻底删除选中条目（物理删除记录、依赖数据与磁盘文件）。
 * 两种模式都要求显式确认字段 `confirm: "purge"`。
 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { confirm?: unknown; items?: unknown }
    | null;
  if (body?.confirm !== 'purge') {
    return NextResponse.json(
      { ok: false, error: '彻底删除需要显式确认（confirm: "purge"）。' },
      { status: 400, headers: NO_STORE },
    );
  }

  let counts;
  if (body.items !== undefined) {
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_ITEMS) {
      return NextResponse.json(
        { ok: false, error: `items 必须是 1–${MAX_ITEMS} 个条目。` },
        { status: 400, headers: NO_STORE },
      );
    }

    const items: Array<{ type: TrashItemType; id: number }> = [];
    for (const entry of body.items) {
      const type = (entry as { type?: unknown } | null)?.type;
      const id = Number((entry as { id?: unknown } | null)?.id);
      if (typeof type !== 'string' || !TYPES.includes(type as TrashItemType)) {
        return NextResponse.json({ ok: false, error: '无效的回收站类型。' }, { status: 400, headers: NO_STORE });
      }
      if (!Number.isInteger(id) || id <= 0) {
        return NextResponse.json({ ok: false, error: '无效的条目 ID。' }, { status: 400, headers: NO_STORE });
      }
      items.push({ type: type as TrashItemType, id });
    }
    counts = purgeTrashItems(items);
  } else {
    counts = purgeTrash();
  }

  return NextResponse.json({ ok: true, counts, trash: getTrash() }, { headers: NO_STORE });
}
