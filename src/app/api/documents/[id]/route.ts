import { NextResponse } from 'next/server';
import { getDocumentFileInfo, setDocumentGroupAlias } from '@/lib/documents';
import { assertSameOrigin } from '@/lib/http/guard';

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
