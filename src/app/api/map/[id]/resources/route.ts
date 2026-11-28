import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import {
  addNodeResourceEntries,
  deleteNodeResource,
  deleteNodeResources,
  getLearningMap,
  restoreNodeResources,
  updateNodeResource,
  updateNodeResources,
} from '@/lib/map/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_ITEMS = 100;
const MAX_TITLE_LENGTH = 160;
const MAX_URL_LENGTH = 500;
const MAX_KIND_LENGTH = 80;
const MAX_NOTE_LENGTH = 240;
const SOURCES = ['search', 'manual', 'ai_pick'] as const;

function normalizeSource(value: unknown): (typeof SOURCES)[number] | null {
  const source = String(value ?? '');
  return (SOURCES as readonly string[]).includes(source)
    ? (source as (typeof SOURCES)[number])
    : null;
}

/** 资源确认写入：只接收用户在预览弹层勾选后的条目。 */
const resourceLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

async function parseMapId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const mapId = Number.parseInt(id, 10);
  return Number.isInteger(mapId) && mapId > 0 ? mapId : null;
}

function normalizeText(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 确认写入挑选后的资源候选。
 * 每条必须挂在小节级节点；URL 为空仅允许来源为 AI 推荐。
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = resourceLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '资源写入过于频繁，请稍后再试。' },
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
    | { items?: unknown; restoreItems?: unknown }
    | null;

  // 撤销删除：按原记录恢复。
  if (Array.isArray(body?.restoreItems)) {
    if (body.restoreItems.length === 0 || body.restoreItems.length > MAX_ITEMS) {
      return NextResponse.json(
        { ok: false, error: `restoreItems 必须是 1–${MAX_ITEMS} 条资源。` },
        { status: 400, headers: NO_STORE },
      );
    }
    const entries: Array<{
      id: number;
      nodeId: number;
      title: string;
      url: string;
      kind: string;
      source: (typeof SOURCES)[number];
      note: string;
      broken: boolean;
      pinned: boolean;
      createdAt: string;
    }> = [];
    let skipped = 0;
    for (const raw of body.restoreItems) {
      if (!raw || typeof raw !== 'object') {
        skipped += 1;
        continue;
      }
      const record = raw as Record<string, unknown>;
      const id = Number(record.id);
      const nodeId = Number(record.nodeId);
      const title = normalizeText(record.title, MAX_TITLE_LENGTH);
      const url = normalizeText(record.url, MAX_URL_LENGTH);
      const source = normalizeSource(record.source);
      if (
        !Number.isInteger(id) ||
        id <= 0 ||
        !Number.isInteger(nodeId) ||
        nodeId <= 0 ||
        !title ||
        !source ||
        (url && !isValidHttpUrl(url))
      ) {
        skipped += 1;
        continue;
      }
      entries.push({
        id,
        nodeId,
        title,
        url,
        kind: normalizeText(record.kind, MAX_KIND_LENGTH) || 'web',
        source,
        note: normalizeText(record.note, MAX_NOTE_LENGTH),
        broken: Boolean(record.broken),
        pinned: Boolean(record.pinned),
        createdAt:
          typeof record.createdAt === 'string' && record.createdAt
            ? record.createdAt
            : new Date().toISOString(),
      });
    }
    if (entries.length === 0) {
      return NextResponse.json(
        { ok: false, error: '没有可恢复的资源。' },
        { status: 400, headers: NO_STORE },
      );
    }
    const restored = restoreNodeResources(mapId, entries);
    return NextResponse.json({ ok: true, restored, skipped }, { headers: NO_STORE });
  }

  if (!Array.isArray(body?.items) || body.items.length === 0 || body.items.length > MAX_ITEMS) {
    return NextResponse.json(
      { ok: false, error: `items 必须是 1–${MAX_ITEMS} 条资源。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const nodeById = new Map(map.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const entries: Array<{
    nodeId: number;
    title: string;
    url: string;
    kind: string;
    source: 'search' | 'ai_pick';
    note: string;
  }> = [];
  let skipped = 0;

  for (const raw of body.items) {
    if (!raw || typeof raw !== 'object') {
      skipped += 1;
      continue;
    }
    const record = raw as Record<string, unknown>;
    const nodeId = Number(record.nodeId);
    const node = nodeById.get(nodeId);
    if (!node || node.level !== 'subsection') {
      skipped += 1;
      continue;
    }

    const title = normalizeText(record.title, MAX_TITLE_LENGTH);
    if (!title) {
      skipped += 1;
      continue;
    }

    const rawUrl = normalizeText(record.url, MAX_URL_LENGTH);
    if (rawUrl && !isValidHttpUrl(rawUrl)) {
      skipped += 1;
      continue;
    }

    const source = record.source === 'ai_pick' ? 'ai_pick' : 'search';
    const kind = normalizeText(record.kind, MAX_KIND_LENGTH) || 'web';
    const note = normalizeText(record.note, MAX_NOTE_LENGTH);
    const key = `${nodeId}:${rawUrl || title.toLowerCase()}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);

    entries.push({ nodeId, title, url: rawUrl, kind, source, note });
  }

  const added = addNodeResourceEntries(entries);
  return NextResponse.json({ ok: true, added, skipped }, { headers: NO_STORE });
}

/** 编辑外部资源：标题 / 备注 / 失效标记。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = resourceLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '资源操作过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | {
        resourceId?: unknown;
        resourceIds?: unknown;
        title?: unknown;
        note?: unknown;
        broken?: unknown;
        pinned?: unknown;
        source?: unknown;
        noteMode?: unknown;
      }
    | null;

  // 批量设置失效 / 置顶 / 来源 / 备注。
  if (Array.isArray(body?.resourceIds)) {
    const ids = body.resourceIds.map((value) => Number(value));
    if (ids.length === 0 || ids.length > MAX_ITEMS || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
      return NextResponse.json(
        { ok: false, error: `resourceIds 必须是 1–${MAX_ITEMS} 个有效资源 ID。` },
        { status: 400, headers: NO_STORE },
      );
    }
    const patch: {
      broken?: boolean;
      pinned?: boolean;
      source?: (typeof SOURCES)[number];
      note?: string;
      noteMode?: 'replace' | 'append';
    } = {};
    if (typeof body.broken === 'boolean') patch.broken = body.broken;
    if (typeof body.pinned === 'boolean') patch.pinned = body.pinned;
    if (body && Object.prototype.hasOwnProperty.call(body, 'source')) {
      const source = normalizeSource(body.source);
      if (!source) {
        return NextResponse.json(
          { ok: false, error: '来源无效。' },
          { status: 400, headers: NO_STORE },
        );
      }
      patch.source = source;
    }
    if (body && Object.prototype.hasOwnProperty.call(body, 'note')) {
      patch.note = normalizeText(body.note, MAX_NOTE_LENGTH);
    }
    if (body && Object.prototype.hasOwnProperty.call(body, 'noteMode')) {
      if (body.noteMode !== 'replace' && body.noteMode !== 'append') {
        return NextResponse.json(
          { ok: false, error: 'noteMode 只能是 replace 或 append。' },
          { status: 400, headers: NO_STORE },
        );
      }
      patch.noteMode = body.noteMode;
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json(
        { ok: false, error: '批量操作需要提供 broken、pinned、source 或 note。' },
        { status: 400, headers: NO_STORE },
      );
    }
    const updated = updateNodeResources(mapId, ids, patch);
    if (updated === 0) {
      return NextResponse.json(
        { ok: false, error: '没有可更新的资源。' },
        { status: 404, headers: NO_STORE },
      );
    }
    return NextResponse.json({ ok: true, updated }, { headers: NO_STORE });
  }

  const resourceId = Number(body?.resourceId);
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的资源 ID。' }, { status: 400, headers: NO_STORE });
  }

  const patch: {
    title?: string;
    note?: string;
    broken?: boolean;
    pinned?: boolean;
    source?: (typeof SOURCES)[number];
  } = {};
  if (body && Object.prototype.hasOwnProperty.call(body, 'title')) {
    const title = normalizeText(body.title, MAX_TITLE_LENGTH);
    if (!title) {
      return NextResponse.json({ ok: false, error: '标题不能为空。' }, { status: 400, headers: NO_STORE });
    }
    patch.title = title;
  }
  if (body && Object.prototype.hasOwnProperty.call(body, 'note')) {
    patch.note = normalizeText(body.note, MAX_NOTE_LENGTH);
  }
  if (body && Object.prototype.hasOwnProperty.call(body, 'broken')) {
    patch.broken = Boolean(body.broken);
  }
  if (body && Object.prototype.hasOwnProperty.call(body, 'pinned')) {
    patch.pinned = Boolean(body.pinned);
  }
  if (body && Object.prototype.hasOwnProperty.call(body, 'source')) {
    const source = normalizeSource(body.source);
    if (!source) {
      return NextResponse.json({ ok: false, error: '来源无效。' }, { status: 400, headers: NO_STORE });
    }
    patch.source = source;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ ok: false, error: '没有需要保存的修改。' }, { status: 400, headers: NO_STORE });
  }

  if (!updateNodeResource(mapId, resourceId, patch)) {
    return NextResponse.json(
      { ok: false, error: '资源不存在或不属于该地图。' },
      { status: 404, headers: NO_STORE },
    );
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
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

  const body = (await request.json().catch(() => null)) as
    | { resourceId?: unknown; resourceIds?: unknown }
    | null;

  if (Array.isArray(body?.resourceIds)) {
    const ids = body.resourceIds.map((value) => Number(value));
    if (ids.length === 0 || ids.length > MAX_ITEMS || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
      return NextResponse.json(
        { ok: false, error: `resourceIds 必须是 1–${MAX_ITEMS} 个有效资源 ID。` },
        { status: 400, headers: NO_STORE },
      );
    }
    const deleted = deleteNodeResources(mapId, ids);
    if (deleted === 0) {
      return NextResponse.json(
        { ok: false, error: '没有可删除的资源。' },
        { status: 404, headers: NO_STORE },
      );
    }
    return NextResponse.json({ ok: true, deleted }, { headers: NO_STORE });
  }

  const resourceId = Number(body?.resourceId);
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的资源 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteNodeResource(mapId, resourceId)) {
    return NextResponse.json({ ok: false, error: '资源不存在或不属于该地图。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
