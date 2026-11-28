import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import {
  addNodeResources,
  deleteNodeResource,
  getLearningMap,
  type MapLevel,
} from '@/lib/map/repository';
import { isSearchConfigured, searchWeb, SearchError } from '@/lib/search/client';
import { SEARCH_CHANNEL_HINT } from '@/lib/search/channel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const LEVELS: MapLevel[] = ['chapter', 'section', 'subsection'];
const MAX_NODES = 20;

/** 外部资源检索：按章节分批请求，避免一次调用过多检索。 */
const resourceLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

async function parseMapId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const mapId = Number.parseInt(id, 10);
  return Number.isInteger(mapId) && mapId > 0 ? mapId : null;
}

function toHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return 'web';
  }
}

/**
 * 为指定层级的节点搜索外部资源（只发送「学科 + 节点标题」等派生文本）。
 * 检索失败不写入任何资源，也不影响已有地图。
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = resourceLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '外部资源请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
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
    | { level?: unknown; nodeIds?: unknown }
    | null;
  const level = body?.level;
  if (typeof level !== 'string' || !LEVELS.includes(level as MapLevel)) {
    return NextResponse.json(
      { ok: false, error: 'level 只支持 chapter / section / subsection。' },
      { status: 400, headers: NO_STORE },
    );
  }
  if (!Array.isArray(body?.nodeIds) || body.nodeIds.length === 0 || body.nodeIds.length > MAX_NODES) {
    return NextResponse.json(
      { ok: false, error: `nodeIds 必须是 1–${MAX_NODES} 个节点 ID。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const nodeIds = [...new Set(body.nodeIds.map((value) => Number(value)))].filter(
    (value) => Number.isInteger(value) && value > 0,
  );
  const nodeMap = new Map(map.nodes.map((node) => [node.id, node]));
  for (const nodeId of nodeIds) {
    const node = nodeMap.get(nodeId);
    if (!node) {
      return NextResponse.json({ ok: false, error: '节点不属于该地图。' }, { status: 404, headers: NO_STORE });
    }
    if (node.level !== level) {
      return NextResponse.json(
        { ok: false, error: '节点层级与请求层级不一致。' },
        { status: 400, headers: NO_STORE },
      );
    }
  }

  if (!isSearchConfigured()) {
    return NextResponse.json(
      { ok: false, error: `联网检索未配置：${SEARCH_CHANNEL_HINT}。` },
      { status: 400, headers: NO_STORE },
    );
  }

  let added = 0;
  let failed = 0;
  let lastError: string | null = null;

  for (const nodeId of nodeIds) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;
    try {
      // 只发送学科与节点标题，不包含原文段落。
      const results = await searchWeb(`${map.subject} ${node.title} 网课 资料`, { maxResults: 3 });
      const resources = results.map((result) => ({
        title: result.title,
        url: result.url,
        kind: toHostname(result.url),
      }));
      added += addNodeResources(nodeId, resources);
    } catch (error) {
      failed += 1;
      lastError = error instanceof SearchError ? error.message : '未知错误';
    }
  }

  if (added === 0 && failed > 0) {
    return NextResponse.json(
      { ok: false, error: `联网检索失败，未保存任何资源：${lastError ?? '未知错误'}` },
      { status: 502, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    { ok: true, added, failed, total: nodeIds.length },
    { headers: NO_STORE },
  );
}

/** 删除单条外部资源。 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { resourceId?: unknown } | null;
  const resourceId = Number(body?.resourceId);
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的资源 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteNodeResource(mapId, resourceId)) {
    return NextResponse.json({ ok: false, error: '资源不存在或不属于该地图。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
