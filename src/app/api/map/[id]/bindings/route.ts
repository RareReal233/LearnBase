import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { chapterDescendants, insertBindings } from '@/lib/map/bindings';
import { getLearningMap } from '@/lib/map/repository';
import type { BindingItemType } from '@/lib/map/progress';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_BINDINGS = 40;
const TYPES: BindingItemType[] = ['knowledge', 'question', 'flashcard'];

async function parseMapId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const mapId = Number.parseInt(id, 10);
  return Number.isInteger(mapId) && mapId > 0 ? mapId : null;
}

/** 确认写入某一章的绑定（仅允许该章下的小节/小节节点）。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }

  const map = getLearningMap(mapId);
  if (!map) {
    return NextResponse.json({ ok: false, error: '地图不存在。' }, { status: 404, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { chapterId?: unknown; bindings?: unknown }
    | null;
  const chapterId = Number(body?.chapterId);
  if (!Number.isInteger(chapterId) || chapterId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的章节点 ID。' }, { status: 400, headers: NO_STORE });
  }

  const chapter = map.nodes.find((node) => node.id === chapterId);
  if (!chapter || chapter.level !== 'chapter') {
    return NextResponse.json({ ok: false, error: '请选择一个章节点。' }, { status: 400, headers: NO_STORE });
  }

  if (
    !Array.isArray(body?.bindings) ||
    body.bindings.length === 0 ||
    body.bindings.length > MAX_BINDINGS
  ) {
    return NextResponse.json(
      { ok: false, error: `bindings 必须是 1–${MAX_BINDINGS} 条。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const allowedNodes = new Set(chapterDescendants(map.nodes, chapterId).map((node) => node.id));
  const bindings: Array<{ nodeId: number; itemType: BindingItemType; itemId: number }> = [];

  for (const entry of body.bindings) {
    if (!entry || typeof entry !== 'object') {
      return NextResponse.json({ ok: false, error: '绑定条目格式不正确。' }, { status: 400, headers: NO_STORE });
    }
    const nodeId = Number((entry as { nodeId?: unknown }).nodeId);
    const itemType = (entry as { itemType?: unknown }).itemType;
    const itemId = Number((entry as { itemId?: unknown }).itemId);

    if (!Number.isInteger(nodeId) || !allowedNodes.has(nodeId)) {
      return NextResponse.json(
        { ok: false, error: '绑定节点必须属于当前章。' },
        { status: 400, headers: NO_STORE },
      );
    }
    if (typeof itemType !== 'string' || !TYPES.includes(itemType as BindingItemType)) {
      return NextResponse.json({ ok: false, error: '无效的条目类型。' }, { status: 400, headers: NO_STORE });
    }
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return NextResponse.json({ ok: false, error: '无效的条目 ID。' }, { status: 400, headers: NO_STORE });
    }
    bindings.push({ nodeId, itemType: itemType as BindingItemType, itemId });
  }

  const added = insertBindings(mapId, bindings);
  return NextResponse.json({ ok: true, added }, { headers: NO_STORE });
}
