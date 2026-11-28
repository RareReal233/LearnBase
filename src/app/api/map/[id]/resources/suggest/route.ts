import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { getLearningMap, type MapLevel } from '@/lib/map/repository';
import {
  MAX_BATCH_NODES,
  ResourceAIError,
  chunkGroupNodes,
  groupTargetsByChapter,
  suggestChapterResources,
  type ResourceCandidate,
  type ResourceNodeInput,
} from '@/lib/map/resource-ai';
import { SEARCH_CHANNEL_HINT } from '@/lib/search/channel';
import { isSearchConfigured, searchWeb, SearchError } from '@/lib/search/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const LEVELS: MapLevel[] = ['chapter', 'section', 'subsection'];
const MAX_TARGETS = 40;
const MAX_SELECTED_NODES = 20;

const suggestLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });

async function parseMapId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const mapId = Number.parseInt(id, 10);
  return Number.isInteger(mapId) && mapId > 0 ? mapId : null;
}

function toHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '') || 'web';
  } catch {
    return 'web';
  }
}

function dedupeCandidates(candidates: ResourceCandidate[]): ResourceCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.nodeId}:${candidate.url || candidate.title.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * 生成资源候选草稿（不写库）：
 * - search：按节点调用联网检索；
 * - ai_pick：按章分组、每批 ≤ 12 个节点调用模型推荐。
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = suggestLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '候选生成过于频繁，请稍后再试。' },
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
    | { mode?: unknown; level?: unknown; nodeIds?: unknown }
    | null;
  const mode = body?.mode;
  if (mode !== 'search' && mode !== 'ai_pick') {
    return NextResponse.json(
      { ok: false, error: 'mode 只支持 search 或 ai_pick。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const allNodes: ResourceNodeInput[] = map.nodes.map((node) => ({
    id: node.id,
    parentId: node.parentId,
    level: node.level,
    title: node.title,
  }));
  const nodeById = new Map(allNodes.map((node) => [node.id, node]));

  let targets: ResourceNodeInput[] = [];
  if (Array.isArray(body?.nodeIds)) {
    if (body.nodeIds.length === 0 || body.nodeIds.length > MAX_SELECTED_NODES) {
      return NextResponse.json(
        { ok: false, error: `nodeIds 必须是 1–${MAX_SELECTED_NODES} 个节点 ID。` },
        { status: 400, headers: NO_STORE },
      );
    }
    const ids = [...new Set(body.nodeIds.map((value) => Number(value)))].filter(
      (value) => Number.isInteger(value) && value > 0,
    );
    for (const id of ids) {
      const node = nodeById.get(id);
      if (!node) {
        return NextResponse.json(
          { ok: false, error: '节点不属于该地图。' },
          { status: 404, headers: NO_STORE },
        );
      }
      targets.push(node);
    }
  } else {
    const level = body?.level;
    if (typeof level !== 'string' || !LEVELS.includes(level as MapLevel)) {
      return NextResponse.json(
        { ok: false, error: 'level 只支持 chapter / section / subsection。' },
        { status: 400, headers: NO_STORE },
      );
    }
    targets = allNodes.filter((node) => node.level === level);
    if (targets.length === 0) {
      return NextResponse.json(
        { ok: false, error: '当前层级没有可生成候选的节点。' },
        { status: 400, headers: NO_STORE },
      );
    }
    if (targets.length > MAX_TARGETS) {
      return NextResponse.json(
        { ok: false, error: `当前层级节点过多（${targets.length}），请改选更高的层级分批生成。` },
        { status: 400, headers: NO_STORE },
      );
    }
  }

  if (mode === 'search') {
    if (!isSearchConfigured()) {
      return NextResponse.json(
        { ok: false, error: `联网检索未配置：${SEARCH_CHANNEL_HINT}。` },
        { status: 400, headers: NO_STORE },
      );
    }

    const candidates: ResourceCandidate[] = [];
    let failed = 0;
    let lastError: string | null = null;

    for (const node of targets) {
      try {
        // 只发送学科与节点标题，不包含原文段落。
        const results = await searchWeb(`${map.subject} ${node.title} 网课 资料`, {
          maxResults: 3,
        });
        for (const result of results) {
          candidates.push({
            nodeId: node.id,
            title: result.title,
            url: result.url,
            kind: toHostname(result.url),
            source: 'search',
            note: '',
          });
        }
      } catch (error) {
        failed += 1;
        lastError = error instanceof SearchError ? error.message : '未知错误';
      }
    }

    if (candidates.length === 0 && failed > 0) {
      return NextResponse.json(
        { ok: false, error: `联网检索失败，未生成候选：${lastError ?? '未知错误'}` },
        { status: 502, headers: NO_STORE },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        candidates: dedupeCandidates(candidates),
        failed,
        batchCount: targets.length,
        maxBatchNodes: 1,
      },
      { headers: NO_STORE },
    );
  }

  const groups = groupTargetsByChapter(allNodes, targets);
  const candidates: ResourceCandidate[] = [];
  let failed = 0;
  let lastError: string | null = null;
  let batchCount = 0;
  let maxBatchNodes = 0;

  for (const group of groups) {
    for (const chunk of chunkGroupNodes(group.nodes)) {
      batchCount += 1;
      maxBatchNodes = Math.max(maxBatchNodes, chunk.length);
      try {
        const result = await suggestChapterResources({
          subject: map.subject,
          chapterTitle: group.chapterTitle,
          nodes: chunk,
        });
        candidates.push(...result);
      } catch (error) {
        failed += 1;
        lastError = error instanceof Error ? error.message : '未知错误';
      }
    }
  }

  if (candidates.length === 0 && failed > 0) {
    const isConfigError = lastError?.includes('AI 配置') || lastError?.includes('模型配置');
    return NextResponse.json(
      { ok: false, error: `AI 挑资源失败：${lastError ?? '未知错误'}` },
      { status: isConfigError ? 400 : 502, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      candidates: dedupeCandidates(candidates),
      failed,
      batchCount,
      maxBatchNodes: Math.min(maxBatchNodes, MAX_BATCH_NODES),
    },
    { headers: NO_STORE },
  );
}
