import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createTodo, deleteTodo, listTodos, setTodoDone } from '@/lib/todos/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** 列出全部待办（客户端再分未完成/已完成两组）。 */
export async function GET() {
  return NextResponse.json({ ok: true, todos: listTodos() }, { headers: NO_STORE });
}

/** 新建待办：{ title, note?, dueDate? }。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { title?: unknown; note?: unknown; dueDate?: unknown }
    | null;

  const result = createTodo({
    title: body?.title,
    note: body?.note,
    dueDate: body?.dueDate,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, todo: result.todo }, { headers: NO_STORE });
}

/** 勾选 / 取消勾选：{ id, done }。 */
export async function PATCH(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { id?: unknown; done?: unknown }
    | null;
  const id = parseId(body?.id);
  if (id === null) {
    return NextResponse.json({ ok: false, error: '无效的待办 ID。' }, { status: 400, headers: NO_STORE });
  }
  if (typeof body?.done !== 'boolean') {
    return NextResponse.json({ ok: false, error: 'done 必须是布尔值。' }, { status: 400, headers: NO_STORE });
  }

  const result = setTodoDone(id, body.done);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, todo: result.todo }, { headers: NO_STORE });
}

/** 删除待办：{ id }。 */
export async function DELETE(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = parseId(body?.id);
  if (id === null) {
    return NextResponse.json({ ok: false, error: '无效的待办 ID。' }, { status: 400, headers: NO_STORE });
  }

  if (!deleteTodo(id)) {
    return NextResponse.json({ ok: false, error: '待办不存在。' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
