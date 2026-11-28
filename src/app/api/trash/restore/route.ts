import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { getTrash, restoreItem, restoreType, type TrashItemType } from '@/lib/trash/repository';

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

/** 恢复单条或按类型整批恢复。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { type?: unknown; id?: unknown; all?: unknown }
    | null;
  const type = body?.type;
  if (typeof type !== 'string' || !TYPES.includes(type as TrashItemType)) {
    return NextResponse.json({ ok: false, error: '无效的回收站类型。' }, { status: 400, headers: NO_STORE });
  }

  if (body?.all === true) {
    const restored = restoreType(type as TrashItemType);
    return NextResponse.json({ ok: true, restored, trash: getTrash() }, { headers: NO_STORE });
  }

  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: '无效的条目 ID。' }, { status: 400, headers: NO_STORE });
  }

  const result = restoreItem(type as TrashItemType, id);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 409, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, restored: 1, trash: getTrash() }, { headers: NO_STORE });
}
