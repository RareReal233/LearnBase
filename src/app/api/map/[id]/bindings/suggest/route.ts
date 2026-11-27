import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import {
  BindingError,
  chapterDescendants,
  loadBindingCandidates,
  suggestBindings,
} from '@/lib/map/bindings';
import { getLearningMap } from '@/lib/map/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 单章绑定建议限流：10 次/分钟。 */
const suggestLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

async function parseMapId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const mapId = Number.parseInt(id, 10);
  return Number.isInteger(mapId) && mapId > 0 ? mapId : null;
}

/** 针对单个章节点生成绑定建议（只返回草稿，不写库）。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = suggestLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '绑定建议请求过于频繁，请稍后再试。' },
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

  const body = (await request.json().catch(() => null)) as { chapterId?: unknown } | null;
  const chapterId = Number(body?.chapterId);
  if (!Number.isInteger(chapterId) || chapterId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的章节点 ID。' }, { status: 400, headers: NO_STORE });
  }

  const chapter = map.nodes.find((node) => node.id === chapterId);
  if (!chapter || chapter.level !== 'chapter') {
    return NextResponse.json({ ok: false, error: '请选择一个章节点。' }, { status: 400, headers: NO_STORE });
  }

  const nodes = chapterDescendants(map.nodes, chapterId);
  if (nodes.length === 0) {
    return NextResponse.json(
      { ok: false, error: '该章下没有可绑定的小节，请先补充节点。' },
      { status: 422, headers: NO_STORE },
    );
  }

  const candidates = loadBindingCandidates();
  if (candidates.length === 0) {
    return NextResponse.json(
      { ok: false, error: '库中没有可绑定的知识点/题目/闪卡（或都已绑定）。' },
      { status: 422, headers: NO_STORE },
    );
  }

  try {
    const suggestions = await suggestBindings({
      subject: map.subject,
      chapterTitle: chapter.title,
      nodes,
      candidates,
    });
    return NextResponse.json({ ok: true, chapterId, suggestions }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
    }
    if (error instanceof BindingError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
    }
    const message =
      error instanceof AIRequestError || error instanceof Error ? error.message : '未知错误';
    return NextResponse.json(
      { ok: false, error: `AI 调用失败：${message}` },
      { status: 502, headers: NO_STORE },
    );
  }
}
