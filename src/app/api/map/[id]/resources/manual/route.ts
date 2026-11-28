import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { addManualNodeResource, getLearningMap } from '@/lib/map/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_URL_LENGTH = 500;
const MAX_TITLE_LENGTH = 160;
const MAX_NOTE_LENGTH = 240;

const manualLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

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

/** 手动添加外部资源：URL 必填，标题缺省用域名，备注可选。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = manualLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '添加资源过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const mapId = await parseMapId(context);
  if (mapId === null) {
    return NextResponse.json({ ok: false, error: '无效的地图 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { nodeId?: unknown; url?: unknown; title?: unknown; note?: unknown }
    | null;

  const nodeId = Number(body?.nodeId);
  if (!Number.isInteger(nodeId) || nodeId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的节点 ID。' }, { status: 400, headers: NO_STORE });
  }

  const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!rawUrl) {
    return NextResponse.json({ ok: false, error: 'URL 不能为空。' }, { status: 400, headers: NO_STORE });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return NextResponse.json({ ok: false, error: 'URL 不是合法地址。' }, { status: 400, headers: NO_STORE });
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return NextResponse.json(
      { ok: false, error: 'URL 只支持 http:// 或 https://。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const map = getLearningMap(mapId);
  if (!map) {
    return NextResponse.json({ ok: false, error: '地图不存在。' }, { status: 404, headers: NO_STORE });
  }
  const node = map.nodes.find((item) => item.id === nodeId);
  if (!node) {
    return NextResponse.json(
      { ok: false, error: '节点不存在或已删除。' },
      { status: 404, headers: NO_STORE },
    );
  }

  const host = parsedUrl.hostname.replace(/^www\./i, '') || 'web';
  const title = normalizeText(body?.title, MAX_TITLE_LENGTH) || host;
  const note = normalizeText(body?.note, MAX_NOTE_LENGTH);
  const url = rawUrl.slice(0, MAX_URL_LENGTH);

  const resource = addManualNodeResource(nodeId, { title, url, kind: host, note });
  if (!resource) {
    return NextResponse.json({ ok: false, error: '该资源已存在。' }, { status: 409, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, resource }, { headers: NO_STORE });
}
