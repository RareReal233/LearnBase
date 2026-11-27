import { NextResponse } from 'next/server';
import { cleanupPreRestoreSnapshots, listPreRestoreSnapshots } from '@/lib/export/restore';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 查看恢复前快照列表。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const snapshots = listPreRestoreSnapshots();
  return NextResponse.json({ ok: true, snapshots }, { headers: NO_STORE });
}

/** 清理旧快照，仅保留最近 keep 份（默认 10，范围 1–50）。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { keep?: unknown } | null;
  const rawKeep = Number(body?.keep ?? 10);
  if (!Number.isInteger(rawKeep) || rawKeep < 1 || rawKeep > 50) {
    return NextResponse.json(
      { ok: false, error: 'keep 必须是 1–50 的整数。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const result = cleanupPreRestoreSnapshots(rawKeep);
  return NextResponse.json(
    { ok: true, ...result, snapshots: listPreRestoreSnapshots() },
    { headers: NO_STORE },
  );
}
