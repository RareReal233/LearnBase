import { NextResponse } from 'next/server';
import { buildLearningBackup } from '@/lib/export/backup';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 学习数据全量 JSON 备份（不含 API Key / MinerU Token / 原文件二进制）。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status });
  }

  const backup = buildLearningBackup();
  const date = backup.exportedAt.slice(0, 10);

  return new NextResponse(JSON.stringify(backup, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="learnbase-backup-${date}.json"`,
      'cache-control': 'no-store',
    },
  });
}
