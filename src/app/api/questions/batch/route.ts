import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { parseBatchInput } from '@/lib/http/batch';
import { deleteQuestions, setQuestionsStatus } from '@/lib/questions/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 习题批量发布 / 退回 / 删除。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = await request.json().catch(() => null);
  const parsed = parseBatchInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: 400, headers: NO_STORE });
  }

  const { ids, action } = parsed.value;
  const affected =
    action === 'delete'
      ? deleteQuestions(ids)
      : setQuestionsStatus(ids, action === 'publish' ? 'published' : 'draft');

  return NextResponse.json({ ok: true, affected }, { headers: NO_STORE });
}
