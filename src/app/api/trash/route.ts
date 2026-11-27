import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { getTrash } from '@/lib/trash/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 回收站分类列表。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true, trash: getTrash() }, { headers: NO_STORE });
}
