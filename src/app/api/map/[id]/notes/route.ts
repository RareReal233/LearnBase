import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import {
  createMapNote,
  deleteMapNote,
  listMapNotes,
  mapExists,
  restoreMapNote,
  updateMapNote,
} from '@/lib/map/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

async function parseMapId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const mapId = Number.parseInt(id, 10);
  return Number.isInteger(mapId) && mapId > 0 ? mapId : null;
}

/** 列出画布便签（空白便签与节点备注）。 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!mapExists(mapId)) {
    return NextResponse.json({ ok: false, error: '地图不存在。' }, { status: 404, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, notes: listMapNotes(mapId) }, { headers: NO_STORE });
}

/** 新建便签：{ nodeId: number|null, x, y, text }。nodeId 非空表示挂在节点上。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { nodeId?: unknown; x?: unknown; y?: unknown; text?: unknown }
    | null;

  let nodeId: number | null = null;
  if (body?.nodeId !== undefined && body?.nodeId !== null) {
    nodeId = Number(body.nodeId);
    if (!Number.isInteger(nodeId) || nodeId <= 0) {
      return NextResponse.json({ ok: false, error: '无效的节点 ID。' }, { status: 400, headers: NO_STORE });
    }
  }

  const result = createMapNote({
    mapId,
    nodeId,
    x: Number(body?.x),
    y: Number(body?.y),
    text: typeof body?.text === 'string' ? body.text : '',
  });
  if (!result.ok) {
    const status = result.error === '地图不存在。' ? 404 : 400;
    return NextResponse.json({ ok: false, error: result.error }, { status, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, id: result.id }, { headers: NO_STORE });
}

/** 编辑便签内容或移动位置：{ noteId, text?, x?, y? }。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { noteId?: unknown; text?: unknown; x?: unknown; y?: unknown; restore?: unknown }
    | null;
  const noteId = Number(body?.noteId);
  if (!Number.isInteger(noteId) || noteId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的便签 ID。' }, { status: 400, headers: NO_STORE });
  }

  // 撤销删除：复用原 id 恢复软删的便签。
  if (body?.restore === true) {
    if (!restoreMapNote(mapId, noteId)) {
      return NextResponse.json({ ok: false, error: '便签不存在或未删除。' }, { status: 404, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  const result = updateMapNote(mapId, noteId, {
    text: typeof body?.text === 'string' ? body.text : undefined,
    x: body?.x === undefined ? undefined : Number(body.x),
    y: body?.y === undefined ? undefined : Number(body.y),
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

/** 删除便签（软删）：{ noteId }。 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { noteId?: unknown } | null;
  const noteId = Number(body?.noteId);
  if (!Number.isInteger(noteId) || noteId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的便签 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!deleteMapNote(mapId, noteId)) {
    return NextResponse.json({ ok: false, error: '便签不存在。' }, { status: 404, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
