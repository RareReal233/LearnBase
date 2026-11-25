import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { getLatestTask, type TaskKind } from '@/lib/tasks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

const TASK_KINDS: TaskKind[] = ['extract', 'generate_questions'];

/** 查询某文档最近一次抽取/生成任务，供前端断点续跑。 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const kind = new URL(request.url).searchParams.get('kind') as TaskKind | null;
  if (!kind || !TASK_KINDS.includes(kind)) {
    return NextResponse.json(
      { ok: false, error: 'kind 只接受 extract 或 generate_questions。' },
      { status: 400, headers: NO_STORE },
    );
  }

  return NextResponse.json({ ok: true, task: getLatestTask(documentId, kind) }, { headers: NO_STORE });
}
