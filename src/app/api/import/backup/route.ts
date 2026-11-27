import { NextResponse } from 'next/server';
import {
  BackupValidationError,
  mergeBackup,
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
 * - { backup, dryRun: true, mode } 只校验并返回预览（mode: replace | merge）；
 * - { backup, confirm: 'replace' } 覆盖恢复学习数据（保留本机密钥配置）；
 * - { backup, confirm: 'merge' } 只追加当前库中不存在的新资料。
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
    | { backup?: unknown; dryRun?: unknown; confirm?: unknown; mode?: unknown }
    | null;
  if (!body || typeof body !== 'object' || !('backup' in body)) {
    return NextResponse.json(
      { ok: false, error: '请求体必须包含 backup 字段。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const mode = body.mode === 'merge' ? 'merge' : 'replace';

  try {
    if (body.dryRun) {
      return NextResponse.json(
        { ok: true, preview: previewBackup(body.backup, mode) },
        { headers: NO_STORE },
      );
    }

    if (body.confirm !== 'replace' && body.confirm !== 'merge') {
      return NextResponse.json(
        { ok: false, error: '恢复需要显式确认（confirm: "replace" 或 "merge"）。' },
        { status: 400, headers: NO_STORE },
      );
    }

    if (body.confirm === 'merge') {
      const result = mergeBackup(body.backup);
      return NextResponse.json(
        { ok: true, mode: 'merge', ...result },
        { headers: NO_STORE },
      );
    }

    const result = restoreBackup(body.backup);
    return NextResponse.json(
      { ok: true, mode: 'replace', ...result },
      { headers: NO_STORE },
    );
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
