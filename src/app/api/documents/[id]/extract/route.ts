import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError, loadAIConfig, requestCompletion } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { getExtractionSource, insertKnowledgePoints } from '@/lib/extract/knowledge';
import { buildExtractionPrompt } from '@/lib/extract/prompt';
import { BATCH_SIZE, ExtractionParseError } from '@/lib/extract/types';
import { parseExtractionJson, validateExtractedItems } from '@/lib/extract/validate';
import { beginOrResumeTask, recordTaskBatch, recordTaskFailure } from '@/lib/tasks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 单批超时 60s；单次请求只处理一批，前端按批循环调用。 */
const BATCH_TIMEOUT_MS = 60_000;
const EXTRACT_MAX_TOKENS = 3000;

/** 抽取接口限流：60 次/分钟（一次请求 = 一批），避免前端循环被测试接口的额度误伤。 */
const extractLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

/**
 * 调用一次 AI 抽取；网络层失败（无 HTTP 状态码）重试 1 次。
 * 所有 AI 调用复用 provider.requestCompletion，不另起实现。
 */
async function extractBatchText(prompt: string): Promise<string> {
  const config = loadAIConfig();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await requestCompletion(config, prompt, {
        maxTokens: EXTRACT_MAX_TOKENS,
        timeoutMs: BATCH_TIMEOUT_MS,
      });
      return result.text;
    } catch (error) {
      const retryable = error instanceof AIRequestError && error.status === undefined;
      if (attempt === 0 && retryable) continue;
      throw error;
    }
  }

  throw new AIRequestError('AI 调用失败。');
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  // 写路由：同源校验必须最先执行。
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = extractLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '抽取请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => ({}))) as { batchIndex?: unknown };
  const batchIndex = body.batchIndex === undefined ? 0 : Number(body.batchIndex);
  if (!Number.isInteger(batchIndex) || batchIndex < 0) {
    return NextResponse.json({ ok: false, error: '无效的批次序号。' }, { status: 400, headers: NO_STORE });
  }

  const source = getExtractionSource(documentId);
  if (!source) {
    return NextResponse.json({ ok: false, error: '文档不存在。' }, { status: 404, headers: NO_STORE });
  }
  if (source.passages.length === 0) {
    return NextResponse.json(
      { ok: false, error: '该文档没有可抽取的原文段落。' },
      { status: 422, headers: NO_STORE },
    );
  }

  const totalBatches = Math.ceil(source.passages.length / BATCH_SIZE);
  if (batchIndex >= totalBatches) {
    return NextResponse.json(
      { ok: false, error: `批次超出范围（共 ${totalBatches} 批）。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const batch = source.passages.slice(batchIndex * BATCH_SIZE, (batchIndex + 1) * BATCH_SIZE);
  const prompt = buildExtractionPrompt(batch);

  // 任务进度落库，页面刷新后可从这里断点续跑。
  const task = beginOrResumeTask(documentId, 'extract', totalBatches);

  let rawText: string;
  try {
    rawText = await extractBatchText(prompt);
  } catch (error) {
    if (error instanceof AIConfigError) {
      recordTaskFailure(task.id, batchIndex, error.message);
      return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
    }
    const message = error instanceof Error ? error.message : '未知错误';
    recordTaskFailure(task.id, batchIndex, message);
    return NextResponse.json(
      { ok: false, error: `AI 调用失败：${message}` },
      { status: 502, headers: NO_STORE },
    );
  }

  let items: unknown[];
  try {
    items = parseExtractionJson(rawText);
  } catch (error) {
    if (error instanceof ExtractionParseError) {
      recordTaskFailure(task.id, batchIndex, error.message);
      return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
    }
    recordTaskFailure(task.id, batchIndex, 'AI 返回内容解析失败');
    return NextResponse.json(
      { ok: false, error: 'AI 返回内容解析失败，本批未写入任何知识点。' },
      { status: 502, headers: NO_STORE },
    );
  }

  const allowedLocations = new Set(batch.map((passage) => passage.location));
  const { accepted, skipped } = validateExtractedItems(items, allowedLocations);
  const { inserted, skippedDuplicates } = insertKnowledgePoints(documentId, accepted);

  const skippedTotal = skipped + skippedDuplicates;
  recordTaskBatch(task.id, batchIndex, totalBatches, inserted, skippedTotal);

  return NextResponse.json(
    {
      ok: true,
      batchIndex,
      totalBatches,
      extracted: inserted,
      skipped: skippedTotal,
      taskId: task.id,
    },
    { headers: NO_STORE },
  );
}
