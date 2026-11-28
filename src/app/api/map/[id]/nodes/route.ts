import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import {
  createNode,
  documentHasLocation,
  getMapDocumentId,
  getNodeMapId,
  mapExists,
  renameNode,
  reorderNodes,
  resetMapNodePositions,
  resetNodeSubtreePositions,
  setNodeDone,
  setNodeLocation,
  setNodePosition,
  setNodePositions,
  softDeleteNode,
  softDeleteNodes,
  type MapLevel,
} from '@/lib/map/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const LEVELS: MapLevel[] = ['chapter', 'section', 'subsection'];

async function parseMapId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const mapId = Number.parseInt(id, 10);
  return Number.isInteger(mapId) && mapId > 0 ? mapId : null;
}

/** 新建节点（章/节/小节）。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!mapExists(mapId)) {
    return NextResponse.json({ ok: false, error: '地图不存在。' }, { status: 404, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { parentId?: unknown; level?: unknown; title?: unknown; difficulty?: unknown }
    | null;
  const level = body?.level;
  if (typeof level !== 'string' || !LEVELS.includes(level as MapLevel)) {
    return NextResponse.json(
      { ok: false, error: 'level 只支持 chapter / section / subsection。' },
      { status: 400, headers: NO_STORE },
    );
  }
  if (typeof body?.title !== 'string') {
    return NextResponse.json({ ok: false, error: '请填写节点名称。' }, { status: 400, headers: NO_STORE });
  }

  let parentId: number | null = null;
  if (body.parentId !== undefined && body.parentId !== null) {
    parentId = Number(body.parentId);
    if (!Number.isInteger(parentId) || parentId <= 0) {
      return NextResponse.json({ ok: false, error: '无效的父节点 ID。' }, { status: 400, headers: NO_STORE });
    }
  }

  const difficulty = body.difficulty === undefined ? undefined : Number(body.difficulty);
  const result = createNode({
    mapId,
    parentId,
    level: level as MapLevel,
    title: body.title,
    difficulty,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, id: result.id }, { headers: NO_STORE });
}

/** 重命名 / 勾选完成 / 同父级重排。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!mapExists(mapId)) {
    return NextResponse.json({ ok: false, error: '地图不存在。' }, { status: 404, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | {
        nodeId?: unknown;
        title?: unknown;
        doneByUser?: unknown;
        location?: unknown;
        parentId?: unknown;
        orderedIds?: unknown;
        posX?: unknown;
        posY?: unknown;
        positions?: unknown;
        resetPositions?: unknown;
        resetSubtreePositions?: unknown;
      }
    | null;

  // 子树回到自动布局：{ resetSubtreePositions: nodeId }
  if (body?.resetSubtreePositions !== undefined) {
    const nodeId = Number(body.resetSubtreePositions);
    if (!Number.isInteger(nodeId) || nodeId <= 0) {
      return NextResponse.json({ ok: false, error: '无效的节点 ID。' }, { status: 400, headers: NO_STORE });
    }
    const result = resetNodeSubtreePositions(mapId, nodeId);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 404, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true, reset: result.reset }, { headers: NO_STORE });
  }
  // 批量写入坐标（拖动子树 / 多选移动）。
  if (Array.isArray(body?.positions)) {
    const items = body.positions.map((entry) => {
      const item = entry as { id?: unknown; x?: unknown; y?: unknown };
      return { id: Number(item.id), x: Number(item.x), y: Number(item.y) };
    });
    if (
      items.length === 0 ||
      items.some(
        (item) =>
          !Number.isInteger(item.id) ||
          item.id <= 0 ||
          !Number.isFinite(item.x) ||
          !Number.isFinite(item.y),
      )
    ) {
      return NextResponse.json({ ok: false, error: '无效的坐标列表。' }, { status: 400, headers: NO_STORE });
    }
    const result = setNodePositions(mapId, items);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  // 重排 / 清空自定义坐标。
  if (body?.resetPositions === true) {
    const changed = resetMapNodePositions(mapId);
    return NextResponse.json({ ok: true, reset: changed }, { headers: NO_STORE });
  }
  // 重排：{ parentId: number|null, orderedIds: number[] }
  if (Array.isArray(body?.orderedIds)) {
    let parentId: number | null = null;
    if (body?.parentId !== undefined && body?.parentId !== null) {
      parentId = Number(body.parentId);
      if (!Number.isInteger(parentId) || parentId <= 0) {
        return NextResponse.json({ ok: false, error: '无效的父节点 ID。' }, { status: 400, headers: NO_STORE });
      }
    }

    const orderedIds = body.orderedIds.map((value) => Number(value));
    if (
      orderedIds.length === 0 ||
      orderedIds.some((value) => !Number.isInteger(value) || value <= 0)
    ) {
      return NextResponse.json({ ok: false, error: '无效的排序列表。' }, { status: 400, headers: NO_STORE });
    }

    const result = reorderNodes(mapId, parentId, orderedIds);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  const nodeId = Number(body?.nodeId);
  if (!Number.isInteger(nodeId) || nodeId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的节点 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (getNodeMapId(nodeId) !== mapId) {
    return NextResponse.json({ ok: false, error: '节点不属于该地图。' }, { status: 404, headers: NO_STORE });
  }

  if (typeof body?.title === 'string') {
    if (!renameNode(nodeId, body.title)) {
      return NextResponse.json({ ok: false, error: '节点不存在或名称无效。' }, { status: 400, headers: NO_STORE });
    }
  }

  if (body?.doneByUser !== undefined) {
    if (typeof body.doneByUser !== 'boolean') {
      return NextResponse.json({ ok: false, error: 'doneByUser 必须是布尔值。' }, { status: 400, headers: NO_STORE });
    }
    if (!setNodeDone(nodeId, body.doneByUser)) {
      return NextResponse.json({ ok: false, error: '节点不存在。' }, { status: 404, headers: NO_STORE });
    }
  }

  // 手工绑定原文位置：只允许该地图所属文档下的 location；传空字符串表示清除绑定。
  if (body?.location !== undefined) {
    if (body.location !== null && typeof body.location !== 'string') {
      return NextResponse.json({ ok: false, error: 'location 必须是字符串或 null。' }, { status: 400, headers: NO_STORE });
    }
    const location = typeof body.location === 'string' ? body.location.trim() : '';
    if (location) {
      const documentId = getMapDocumentId(mapId);
      if (documentId === null || !documentHasLocation(documentId, location)) {
        return NextResponse.json(
          { ok: false, error: '该原文位置不属于当前地图的资料。' },
          { status: 400, headers: NO_STORE },
        );
      }
      setNodeLocation(nodeId, documentId, location);
    } else {
      setNodeLocation(nodeId, null, null);
    }
  }

  // 画布坐标：{ posX: number|null, posY: number|null }，null 表示回到自动布局。
  if (body?.posX !== undefined || body?.posY !== undefined) {
    if (body.posX === null && body.posY === null) {
      setNodePosition(nodeId, null, null);
    } else {
      const x = Number(body.posX);
      const y = Number(body.posY);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return NextResponse.json({ ok: false, error: '节点坐标无效。' }, { status: 400, headers: NO_STORE });
      }
      if (!setNodePosition(nodeId, x, y)) {
        return NextResponse.json({ ok: false, error: '节点不存在。' }, { status: 404, headers: NO_STORE });
      }
    }
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

/** 软删除节点及其后代（进回收站，类型 map_node）。 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!mapExists(mapId)) {
    return NextResponse.json({ ok: false, error: '地图不存在。' }, { status: 404, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { nodeId?: unknown; nodeIds?: unknown }
    | null;

  // 批量删除（框选后删除）：{ nodeIds: number[] }
  if (Array.isArray(body?.nodeIds)) {
    const nodeIds = body.nodeIds.map((value) => Number(value));
    if (
      nodeIds.length === 0 ||
      nodeIds.some((value) => !Number.isInteger(value) || value <= 0)
    ) {
      return NextResponse.json({ ok: false, error: '无效的节点列表。' }, { status: 400, headers: NO_STORE });
    }
    const result = softDeleteNodes(mapId, nodeIds);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true, deleted: result.deleted }, { headers: NO_STORE });
  }

  const nodeId = Number(body?.nodeId);
  if (!Number.isInteger(nodeId) || nodeId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的节点 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (getNodeMapId(nodeId) !== mapId) {
    return NextResponse.json({ ok: false, error: '节点不属于该地图。' }, { status: 404, headers: NO_STORE });
  }

  const result = softDeleteNode(nodeId);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, deleted: result.deleted }, { headers: NO_STORE });
}
