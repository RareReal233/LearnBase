import { NextResponse } from 'next/server';
import { getDocumentFileInfo, setDocumentGroupAlias } from '@/lib/documents';
import { assertSameOrigin } from '@/lib/http/guard';
import { getDocumentDeleteCounts, getTrash, softDeleteDocument } from '@/lib/trash/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_ALIAS_LENGTH = 80;

/** 重命名知识库/题库中的文档分组；仅改显示名，不改原文件名。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  // 来源校验必须早于 request.json()。
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!getDocumentFileInfo(documentId)) {
    return NextResponse.json({ ok: false, error: '文档不存在。' }, { status: 404, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { groupAlias?: unknown } | null;
  if (!body || typeof body !== 'object' || !('groupAlias' in body)) {
    return NextResponse.json(
      { ok: false, error: '请求体需包含 groupAlias。' },
      { status: 400, headers: NO_STORE },
    );
  }
  if (body.groupAlias !== null && typeof body.groupAlias !== 'string') {
    return NextResponse.json(
      { ok: false, error: 'groupAlias 必须是字符串或 null。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const alias = typeof body.groupAlias === 'string' ? body.groupAlias.trim() : '';
  if (alias.length > MAX_ALIAS_LENGTH) {
    return NextResponse.json(
      { ok: false, error: `分组名不能超过 ${MAX_ALIAS_LENGTH} 个字符。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const groupAlias = alias || null;
  setDocumentGroupAlias(documentId, groupAlias);

  return NextResponse.json({ ok: true, groupAlias }, { headers: NO_STORE });
}

/** 删除确认框所需的三类关联计数。 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }
  const info = getDocumentFileInfo(documentId);
  if (!info) {
    return NextResponse.json({ ok: false, error: '文档不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json(
    { ok: true, filename: info.filename, counts: getDocumentDeleteCounts(documentId) },
    { headers: NO_STORE },
  );
}

/** 软删除文档：mode=document 仅删文档，mode=cascade 连带知识点/习题/闪卡。 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { mode?: unknown } | null;
  if (body?.mode !== 'document' && body?.mode !== 'cascade') {
    return NextResponse.json(
      { ok: false, error: 'mode 必须是 document 或 cascade。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const result = softDeleteDocument(documentId, body.mode === 'cascade');
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, trash: getTrash() }, { headers: NO_STORE });
}
