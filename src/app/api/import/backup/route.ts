import { NextResponse } from 'next/server';
import {
  BackupValidationError,
  previewBackup,
  restoreBackup,
} from '@/lib/export/restore';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_BODY_BYTES = 20 * 1024 * 1024;

/**
 * 备份导入：
 * - { backup, dryRun: true } 只校验并返回预览；
 * - { backup, confirm: 'replace' } 覆盖恢复学习数据（保留本机密钥配置）。
 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, error: '备份文件超过 20MB 限制。' },
      { status: 413, headers: NO_STORE },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { backup?: unknown; dryRun?: unknown; confirm?: unknown }
    | null;
  if (!body || typeof body !== 'object' || !('backup' in body)) {
    return NextResponse.json(
      { ok: false, error: '请求体必须包含 backup 字段。' },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    if (body.dryRun) {
      return NextResponse.json({ ok: true, preview: previewBackup(body.backup) }, { headers: NO_STORE });
    }

    if (body.confirm !== 'replace') {
      return NextResponse.json(
        { ok: false, error: '覆盖恢复需要显式确认（confirm: "replace"）。' },
        { status: 400, headers: NO_STORE },
      );
    }

    const result = restoreBackup(body.backup);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof BackupValidationError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
    }
    return NextResponse.json(
      { ok: false, error: '恢复失败，数据已回滚。' },
      { status: 500, headers: NO_STORE },
    );
  }
}
