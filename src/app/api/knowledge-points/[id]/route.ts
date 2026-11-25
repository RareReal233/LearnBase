import { NextResponse } from 'next/server';
import {
  deleteKnowledgePoint,
  setKnowledgePointStatus,
  updateKnowledgePoint,
} from '@/lib/extract/knowledge';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

const MAX_CONTENT_LENGTH = 300;

/** 审核操作：编辑标题/内容、发布、退回草稿。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const pointId = Number.parseInt(id, 10);
  if (!Number.isInteger(pointId) || pointId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的知识点 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON 对象。' }, { status: 400, headers: NO_STORE });
  }

  const hasStatus = 'status' in body;
  const hasContent = 'title' in body || 'content' in body;
  if (!hasStatus && !hasContent) {
    return NextResponse.json({ ok: false, error: '没有需要更新的字段。' }, { status: 400, headers: NO_STORE });
  }

  if (hasStatus && body.status !== 'draft' && body.status !== 'published') {
    return NextResponse.json(
      { ok: false, error: 'status 只接受 draft 或 published。' },
      { status: 400, headers: NO_STORE },
    );
  }

  let title = '';
  let content = '';
  if (hasContent) {
    if (typeof body.title !== 'string' || typeof body.content !== 'string') {
      return NextResponse.json(
        { ok: false, error: '编辑时标题与内容必须同时提供。' },
        { status: 400, headers: NO_STORE },
      );
    }
    title = body.title.trim();
    content = body.content.trim();
    if (!title) {
      return NextResponse.json({ ok: false, error: '标题不能为空。' }, { status: 400, headers: NO_STORE });
    }
    if (!content) {
      return NextResponse.json({ ok: false, error: '内容不能为空。' }, { status: 400, headers: NO_STORE });
    }
    if (content.length > MAX_CONTENT_LENGTH) {
      return NextResponse.json(
        { ok: false, error: `内容不能超过 ${MAX_CONTENT_LENGTH} 字。` },
        { status: 400, headers: NO_STORE },
      );
    }
  }

  if (hasStatus) {
    const updated = setKnowledgePointStatus(pointId, body.status as 'draft' | 'published');
    if (!updated) {
      return NextResponse.json({ ok: false, error: '知识点不存在。' }, { status: 404, headers: NO_STORE });
    }
  }

  if (hasContent) {
    const updated = updateKnowledgePoint(pointId, { title, content });
    if (!updated) {
      return NextResponse.json({ ok: false, error: '知识点不存在。' }, { status: 404, headers: NO_STORE });
    }
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const pointId = Number.parseInt(id, 10);
  if (!Number.isInteger(pointId) || pointId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的知识点 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteKnowledgePoint(pointId)) {
    return NextResponse.json({ ok: false, error: '知识点不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
