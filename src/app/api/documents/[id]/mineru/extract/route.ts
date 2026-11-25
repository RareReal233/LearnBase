import fs from 'node:fs';
import { NextResponse } from 'next/server';
import { getDocumentFileInfo } from '@/lib/documents';
import { resolveStoredPath } from '@/lib/files';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import {
  MineruError,
  MINERU_MAX_FILE_SIZE,
  MINERU_MAX_PAGES,
  requestMineruUpload,
  uploadFileToMineru,
} from '@/lib/mineru/client';
import { getPdfPageCount } from '@/lib/mineru/ingest';
import { readMineruJob, writeMineruJob } from '@/lib/mineru/jobs';
import { readMineruSettings } from '@/lib/mineru/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const submitLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

/** 提交扫描版 PDF 到 MinerU：申请上传链接 -> PUT 直传 -> 记录 batchId。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = submitLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '云端解析请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const document = getDocumentFileInfo(documentId);
  if (!document) {
    return NextResponse.json({ ok: false, error: '文档不存在。' }, { status: 404, headers: NO_STORE });
  }
  if (!document.filename.toLowerCase().endsWith('.pdf') || document.status !== 'original_only') {
    return NextResponse.json(
      { ok: false, error: '只有扫描版（仅原文）PDF 需要云端解析。' },
      { status: 400, headers: NO_STORE },
    );
  }
  if (!document.filePath) {
    return NextResponse.json({ ok: false, error: '原始文件不存在。' }, { status: 400, headers: NO_STORE });
  }
  if (document.size > MINERU_MAX_FILE_SIZE) {
    return NextResponse.json(
      { ok: false, error: '文件超过 MinerU 200MB 上限，无法云端解析。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const settings = readMineruSettings();
  if (!settings.enabled || !settings.token) {
    return NextResponse.json(
      { ok: false, error: '云端解析未开启或缺少 MinerU Token，请先到设置页配置。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const existing = readMineruJob(documentId);
  if (existing && ['pending', 'running', 'converting'].includes(existing.state) && !existing.ingested) {
    return NextResponse.json(
      { ok: false, error: '已有进行中的云端解析任务，请等待完成。' },
      { status: 409, headers: NO_STORE },
    );
  }

  const absolute = resolveStoredPath(document.filePath);
  if (!absolute || !fs.existsSync(absolute)) {
    return NextResponse.json({ ok: false, error: '原始文件已丢失。' }, { status: 400, headers: NO_STORE });
  }

  const buffer = fs.readFileSync(absolute);

  let pages: number;
  try {
    pages = await getPdfPageCount(buffer);
  } catch {
    pages = 0;
  }
  if (pages > MINERU_MAX_PAGES) {
    return NextResponse.json(
      { ok: false, error: `页数（${pages}）超过 MinerU 600 页上限，无法云端解析。` },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const { batchId, uploadUrl } = await requestMineruUpload(
      settings.token,
      document.filename,
      `learnbase-${documentId}-${Date.now()}`,
    );
    await uploadFileToMineru(uploadUrl, buffer, settings.token);

    const now = new Date().toISOString();
    writeMineruJob(documentId, {
      batchId,
      state: 'pending',
      extracted: 0,
      total: pages,
      pages,
      ingested: false,
      createdAt: now,
      updatedAt: now,
    });

    return NextResponse.json({ ok: true, batchId, pages }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof MineruError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
    }
    console.error('[api/mineru/extract] 提交失败', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ ok: false, error: '提交云端解析失败。' }, { status: 502, headers: NO_STORE });
  }
}
