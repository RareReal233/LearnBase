import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError, loadAIConfig, requestCompletion } from '@/lib/ai/provider';
import { listPublishedKnowledgePoints } from '@/lib/extract/knowledge';
import { BATCH_SIZE } from '@/lib/extract/types';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { buildQuestionPrompt } from '@/lib/questions/prompt';
import { insertQuestions } from '@/lib/questions/repository';
import { parseQuestionsJson, QuestionParseError, validateQuestionItems } from '@/lib/questions/validate';
import { beginOrResumeTask, recordTaskBatch, recordTaskFailure } from '@/lib/tasks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

const BATCH_TIMEOUT_MS = 60_000;
const GENERATE_MAX_TOKENS = 3000;

/** 习题生成限流：60 次/分钟（一次请求 = 一批）。 */
const generateLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

/** 调用一次 AI 生成；网络层失败（无 HTTP 状态码）重试 1 次。 */
async function generateBatchText(prompt: string): Promise<string> {
  const config = loadAIConfig();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await requestCompletion(config, prompt, {
        maxTokens: GENERATE_MAX_TOKENS,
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

/**
 * 按批为已发布知识点生成习题。
 * 请求体 { batchIndex }，前端按批循环调用并展示进度。
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = generateLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '生成请求过于频繁，请稍后再试。' },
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

  const published = listPublishedKnowledgePoints(documentId);
  if (published.length === 0) {
    return NextResponse.json(
      { ok: false, error: '请先发布至少一条知识点，再生成习题。' },
      { status: 422, headers: NO_STORE },
    );
  }

  const totalBatches = Math.ceil(published.length / BATCH_SIZE);
  if (batchIndex >= totalBatches) {
    return NextResponse.json(
      { ok: false, error: `批次超出范围（共 ${totalBatches} 批）。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const batch = published.slice(batchIndex * BATCH_SIZE, (batchIndex + 1) * BATCH_SIZE);
  const prompt = buildQuestionPrompt(batch);

  // 任务进度落库，页面刷新后可从这里断点续跑。
  const task = beginOrResumeTask(documentId, 'generate_questions', totalBatches);

  let rawText: string;
  try {
    rawText = await generateBatchText(prompt);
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
    items = parseQuestionsJson(rawText);
  } catch (error) {
    if (error instanceof QuestionParseError) {
      recordTaskFailure(task.id, batchIndex, error.message);
      return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
    }
    recordTaskFailure(task.id, batchIndex, 'AI 返回内容解析失败');
    return NextResponse.json(
      { ok: false, error: 'AI 返回内容解析失败，本批未写入任何习题。' },
      { status: 502, headers: NO_STORE },
    );
  }

  const { accepted, skipped } = validateQuestionItems(items, batch);
  const { inserted, skippedDuplicates } = insertQuestions(documentId, accepted);

  const skippedTotal = skipped + skippedDuplicates;
  recordTaskBatch(task.id, batchIndex, totalBatches, inserted, skippedTotal);

  return NextResponse.json(
    {
      ok: true,
      batchIndex,
      totalBatches,
      generated: inserted,
      skipped: skippedTotal,
      taskId: task.id,
    },
    { headers: NO_STORE },
  );
}
