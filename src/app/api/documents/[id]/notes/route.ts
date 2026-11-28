import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import {
  createReaderNote,
  deleteReaderNote,
  documentExists,
  listReaderNotes,
  READER_NOTE_KINDS,
  updateReaderNote,
  type ReaderNoteKind,
} from '@/lib/reader-notes/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_PAGE = 100000;

async function parseDocumentId(context: { params: Promise<{ id: string }> }): Promise<number | null> {
  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  return Number.isInteger(documentId) && documentId > 0 ? documentId : null;
}

function parsePage(value: unknown): number | null {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : null;
}

/** 列出某份资料的全部笔记（可选 ?page=N 只看某一页）。 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const documentId = await parseDocumentId(context);
  if (documentId === null) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (!documentExists(documentId)) {
    return NextResponse.json({ ok: false, error: '文档不存在。' }, { status: 404, headers: NO_STORE });
  }

  const pageParam = new URL(request.url).searchParams.get('page');
  let page: number | undefined;
  if (pageParam !== null) {
    const parsed = parsePage(pageParam);
    if (parsed === null) {
      return NextResponse.json({ ok: false, error: '无效的页码。' }, { status: 400, headers: NO_STORE });
    }
    page = parsed;
  }

  return NextResponse.json(
    { ok: true, notes: listReaderNotes(documentId, page) },
    { headers: NO_STORE },
  );
}

/** 新建笔记：{ page, kind: 'text'|'highlight'|'draw', payload }。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const documentId = await parseDocumentId(context);
  if (documentId === null) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { page?: unknown; kind?: unknown; payload?: unknown }
    | null;

  const page = parsePage(body?.page);
  if (page === null) {
    return NextResponse.json({ ok: false, error: '无效的页码。' }, { status: 400, headers: NO_STORE });
  }

  const kind = body?.kind;
  if (typeof kind !== 'string' || !READER_NOTE_KINDS.includes(kind as ReaderNoteKind)) {
    return NextResponse.json({ ok: false, error: '无效的笔记类型。' }, { status: 400, headers: NO_STORE });
  }

  const result = createReaderNote({
    documentId,
    page,
    kind: kind as ReaderNoteKind,
    payload: body?.payload,
  });
  if (!result.ok) {
    const status = result.error === '文档不存在。' ? 404 : 400;
    return NextResponse.json({ ok: false, error: result.error }, { status, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, note: result.note }, { headers: NO_STORE });
}

/** 编辑笔记 payload：{ noteId, payload }。 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const documentId = await parseDocumentId(context);
  if (documentId === null) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { noteId?: unknown; payload?: unknown }
    | null;
  const noteId = Number(body?.noteId);
  if (!Number.isInteger(noteId) || noteId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的笔记 ID。' }, { status: 400, headers: NO_STORE });
  }

  const result = updateReaderNote(documentId, noteId, body?.payload);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, note: result.note }, { headers: NO_STORE });
}

/** 删除笔记（软删，进回收站）：{ noteId }。 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const documentId = await parseDocumentId(context);
  if (documentId === null) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { noteId?: unknown } | null;
  const noteId = Number(body?.noteId);
  if (!Number.isInteger(noteId) || noteId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的笔记 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteReaderNote(documentId, noteId)) {
    return NextResponse.json({ ok: false, error: '笔记不存在或已删除。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
