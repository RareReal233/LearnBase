import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError } from '@/lib/ai/provider';
import { getExtractionSource } from '@/lib/extract/knowledge';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { attachNodeLocations, detectSubject, MapPlanError, planMap } from '@/lib/map/ai';
import { detectCatalog } from '@/lib/map/catalog';
import { saveGeneratedMap, type GeneratedNode } from '@/lib/map/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_SUBJECT_LENGTH = 80;
const MAX_EDITION_LENGTH = 80;

/** 建图接口限流：10 次/分钟（一次建图最多两次请求）。 */
const generateLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

function countNodes(nodes: GeneratedNode[]): number {
  return nodes.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);
}

/**
 * 两步建图：
 * - action=detect：识别目录并判断学科（无目录时返回 hasCatalog=false，由用户填写）；
 * - action=plan：按目录/原文与学科规划路线，严格限制在资料范围内。
 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = generateLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '建图请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { action?: unknown; documentId?: unknown; subject?: unknown; edition?: unknown }
    | null;

  const action = body?.action;
  if (action !== 'detect' && action !== 'plan') {
    return NextResponse.json(
      { ok: false, error: 'action 只支持 detect 或 plan。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const documentId = Number(body?.documentId);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const source = getExtractionSource(documentId);
  if (!source) {
    return NextResponse.json({ ok: false, error: '文档不存在或已删除。' }, { status: 404, headers: NO_STORE });
  }
  if (source.passages.length === 0) {
    return NextResponse.json(
      { ok: false, error: '该文档没有可用于建图的原文段落。' },
      { status: 422, headers: NO_STORE },
    );
  }

  const catalog = detectCatalog(source.passages);

  if (action === 'detect') {
    if (!catalog.hasCatalog) {
      return NextResponse.json(
        { ok: true, hasCatalog: false, documentId, filename: source.filename },
        { headers: NO_STORE },
      );
    }

    try {
      const { subject, edition } = await detectSubject({
        filename: source.filename,
        catalogText: catalog.text,
      });
      return NextResponse.json(
        {
          ok: true,
          hasCatalog: true,
          documentId,
          filename: source.filename,
          subject,
          edition,
          chapters: catalog.chapters,
        },
        { headers: NO_STORE },
      );
    } catch (error) {
      return mapErrorResponse(error);
    }
  }

  const subject = typeof body?.subject === 'string' ? body.subject.trim() : '';
  if (!subject) {
    return NextResponse.json({ ok: false, error: '请先填写资料所属学科。' }, { status: 400, headers: NO_STORE });
  }
  if (subject.length > MAX_SUBJECT_LENGTH) {
    return NextResponse.json(
      { ok: false, error: `学科名称不能超过 ${MAX_SUBJECT_LENGTH} 个字符。` },
      { status: 400, headers: NO_STORE },
    );
  }
  const editionRaw = typeof body?.edition === 'string' ? body.edition.trim() : '';
  if (editionRaw.length > MAX_EDITION_LENGTH) {
    return NextResponse.json(
      { ok: false, error: `版本不能超过 ${MAX_EDITION_LENGTH} 个字符。` },
      { status: 400, headers: NO_STORE },
    );
  }
  const edition = editionRaw || null;

  try {
    const plan = await planMap({
      filename: source.filename,
      subject,
      edition,
      hasCatalog: catalog.hasCatalog,
      chapters: catalog.chapters,
      passages: source.passages,
    });

    attachNodeLocations(plan.nodes, source.passages, documentId);

    const mapId = saveGeneratedMap({
      documentId,
      subject,
      edition,
      hasCatalog: catalog.hasCatalog,
      outOfScope: plan.outOfScope,
      nodes: plan.nodes,
    });

    return NextResponse.json(
      {
        ok: true,
        mapId,
        hasCatalog: catalog.hasCatalog,
        nodeCount: countNodes(plan.nodes),
        outOfScope: plan.outOfScope,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    return mapErrorResponse(error);
  }
}

function mapErrorResponse(error: unknown): NextResponse {
  if (error instanceof AIConfigError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
  }
  if (error instanceof MapPlanError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
  }
  const message =
    error instanceof AIRequestError || error instanceof Error ? error.message : '未知错误';
  return NextResponse.json(
    { ok: false, error: `AI 调用失败：${message}` },
    { status: 502, headers: NO_STORE },
  );
}
