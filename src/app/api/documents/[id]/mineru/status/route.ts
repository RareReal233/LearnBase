import fs from 'node:fs';
import { NextResponse } from 'next/server';
import { getDocumentFileInfo } from '@/lib/documents';
import { resolveStoredPath } from '@/lib/files';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { downloadMineruZip, getMineruBatchStatus, MineruError } from '@/lib/mineru/client';
import { getPdfPageCount, ingestMineruZip } from '@/lib/mineru/ingest';
import { readMineruJob, writeMineruJob } from '@/lib/mineru/jobs';
import { readMineruSettings } from '@/lib/mineru/settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const statusLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });

/** 防止并发轮询重复落库。 */
const ingesting = new Set<number>();

/** 轮询 MinerU 状态；done 时下载 zip 并一次性落库。 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = statusLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '查询过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const job = readMineruJob(documentId);
  if (!job) {
    return NextResponse.json({ ok: false, error: '没有云端解析任务。' }, { status: 404, headers: NO_STORE });
  }

  if (job.ingested) {
    return NextResponse.json(
      {
        ok: true,
        state: 'done',
        progress: { extracted: job.pages ?? 0, total: job.pages ?? 0 },
        ingested: true,
      },
      { headers: NO_STORE },
    );
  }

  const settings = readMineruSettings();
  if (!settings.enabled || !settings.token) {
    return NextResponse.json(
      { ok: false, error: '云端解析未开启或缺少 MinerU Token。' },
      { status: 400, headers: NO_STORE },
    );
  }

  let remote;
  try {
    remote = await getMineruBatchStatus(settings.token, job.batchId);
  } catch (error) {
    if (error instanceof MineruError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
    }
    return NextResponse.json({ ok: false, error: '查询 MinerU 任务失败。' }, { status: 502, headers: NO_STORE });
  }

  const progress = {
    extracted: remote.extracted ?? job.extracted ?? 0,
    total: remote.total ?? job.total ?? job.pages ?? 0,
  };

  if (remote.state === 'failed') {
    const failed = {
      ...job,
      state: 'failed' as const,
      error: remote.errMsg ?? 'MinerU 解析失败。',
      ...progress,
      updatedAt: new Date().toISOString(),
    };
    writeMineruJob(documentId, failed);
    return NextResponse.json(
      { ok: true, state: 'failed', progress, error: failed.error },
      { headers: NO_STORE },
    );
  }

  if (remote.state !== 'done') {
    writeMineruJob(documentId, {
      ...job,
      state: remote.state,
      extracted: progress.extracted,
      total: progress.total,
      error: undefined,
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json({ ok: true, state: remote.state, progress }, { headers: NO_STORE });
  }

  if (!remote.zipUrl) {
    return NextResponse.json(
      { ok: false, error: 'MinerU 已完成但未返回结果下载地址。' },
      { status: 502, headers: NO_STORE },
    );
  }

  if (ingesting.has(documentId)) {
    return NextResponse.json({ ok: true, state: 'converting', progress }, { headers: NO_STORE });
  }
  ingesting.add(documentId);

  try {
    const document = getDocumentFileInfo(documentId);
    let expectedPages = job.pages && job.pages > 0 ? job.pages : 0;

    if (expectedPages === 0 && document?.filePath) {
      const absolute = resolveStoredPath(document.filePath);
      if (absolute && fs.existsSync(absolute)) {
        expectedPages = await getPdfPageCount(fs.readFileSync(absolute));
      }
    }
    if (expectedPages === 0) {
      throw new Error('无法确定原 PDF 页数。');
    }

    const zipBuffer = await downloadMineruZip(remote.zipUrl, settings.token);
    const result = await ingestMineruZip(documentId, zipBuffer, expectedPages);

    writeMineruJob(documentId, {
      ...job,
      state: 'done',
      extracted: result.pages,
      total: result.pages,
      pages: result.pages,
      ingested: true,
      error: undefined,
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json(
      {
        ok: true,
        state: 'done',
        progress: { extracted: result.pages, total: result.pages },
        ingested: true,
        pages: result.pages,
        passages: result.passages,
        images: result.images,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : '云端解析结果落库失败。';
    writeMineruJob(documentId, {
      ...job,
      state: 'failed',
      error: message,
      extracted: progress.extracted,
      total: progress.total,
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json(
      { ok: true, state: 'failed', progress, error: message },
      { headers: NO_STORE },
    );
  } finally {
    ingesting.delete(documentId);
  }
}
