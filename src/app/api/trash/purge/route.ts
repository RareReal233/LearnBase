import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { getTrash, purgeTrash } from '@/lib/trash/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 清空回收站：物理删除记录、依赖数据与磁盘文件；需要二次确认字段。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
  if (body?.confirm !== 'purge') {
    return NextResponse.json(
      { ok: false, error: '清空回收站需要显式确认（confirm: "purge"）。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const counts = purgeTrash();
  return NextResponse.json({ ok: true, counts, trash: getTrash() }, { headers: NO_STORE });
}
