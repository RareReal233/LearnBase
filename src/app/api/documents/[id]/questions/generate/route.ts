import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError, loadAIConfig, requestCompletion } from '@/lib/ai/provider';
import { listPublishedKnowledgePoints } from '@/lib/extract/knowledge';
import { BATCH_SIZE } from '@/lib/extract/types';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { buildQuestionPrompt, type QuestionTypeQuota } from '@/lib/questions/prompt';
import { insertQuestions } from '@/lib/questions/repository';
import {
  isQuestionType,
  QUESTION_TYPES,
  type QuestionDraft,
  type QuestionType,
} from '@/lib/questions/types';
import { parseQuestionsJson, QuestionParseError, validateQuestionItems } from '@/lib/questions/validate';
import { beginOrResumeTask, recordTaskBatch, recordTaskFailure } from '@/lib/tasks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

const BATCH_TIMEOUT_MS = 60_000;
const GENERATE_MAX_TOKENS = 3000;
const MAX_PER_TYPE = 20;
const MAX_PER_BATCH = 12;

type QuotaParseResult =
  | { ok: true; quotas: Record<QuestionType, number> }
  | { ok: false; error: string };

/** 解析本次生成的题型配额（总题数）；缺省时沿用每批每种题型 2 题。 */
function parseRequestedQuotas(raw: unknown, totalBatches: number): QuotaParseResult {
  const quotas = Object.fromEntries(QUESTION_TYPES.map((type) => [type, 0])) as Record<
    QuestionType,
    number
  >;
  if (raw === undefined) {
    for (const type of QUESTION_TYPES) quotas[type] = 2 * totalBatches;
    return { ok: true, quotas };
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: '请至少选择一种题型。' };
  }

  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: '题型配额格式不正确。' };
    }
    const record = item as Record<string, unknown>;
    if (!isQuestionType(record.type)) {
      return { ok: false, error: '包含不支持的题型。' };
    }
    const type = record.type;
    if (seen.has(type)) {
      return { ok: false, error: '题型不能重复选择。' };
    }
    seen.add(type);
    const count = Number(record.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_PER_TYPE) {
      return { ok: false, error: `每种题型的数量需为 1–${MAX_PER_TYPE} 的整数。` };
    }
    quotas[type] = count;
  }

  const total = QUESTION_TYPES.reduce((sum, type) => sum + quotas[type], 0);
  if (total <= 0) {
    return { ok: false, error: '总题数至少为 1 题。' };
  }
  const maxTotal = MAX_PER_BATCH * totalBatches;
  if (total > maxTotal) {
    return {
      ok: false,
      error: `本文档已发布知识点可分 ${totalBatches} 批，每批最多 ${MAX_PER_BATCH} 题，总题数上限为 ${maxTotal} 题。`,
    };
  }
  return { ok: true, quotas };
}

/** 将某题型的配额尽量平均分配到各批（余数优先给前面的批次）。 */
function batchQuotaCount(total: number, batchIndex: number, totalBatches: number): number {
  const base = Math.floor(total / totalBatches);
  const remainder = total % totalBatches;
  return base + (batchIndex < remainder ? 1 : 0);
}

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

  const body = (await request.json().catch(() => ({}))) as { batchIndex?: unknown; types?: unknown };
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

  const quotaResult = parseRequestedQuotas(body.types, totalBatches);
  if (!quotaResult.ok) {
    return NextResponse.json({ ok: false, error: quotaResult.error }, { status: 400, headers: NO_STORE });
  }

  // 任务进度落库，页面刷新后可从这里断点续跑。
  const task = beginOrResumeTask(documentId, 'generate_questions', totalBatches);

  const batchQuotas: QuestionTypeQuota[] = QUESTION_TYPES.map((type) => ({
    type,
    count: batchQuotaCount(quotaResult.quotas[type], batchIndex, totalBatches),
  })).filter((quota) => quota.count > 0);

  if (batchQuotas.length === 0) {
    recordTaskBatch(task.id, batchIndex, totalBatches, 0, 0);
    return NextResponse.json(
      { ok: true, batchIndex, totalBatches, generated: 0, skipped: 0, taskId: task.id },
      { headers: NO_STORE },
    );
  }

  const batch = published.slice(batchIndex * BATCH_SIZE, (batchIndex + 1) * BATCH_SIZE);
  const quotaByType = new Map(batchQuotas.map((quota) => [quota.type, quota.count]));
  const prompt = buildQuestionPrompt(batch, batchQuotas);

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

  const { accepted, skipped } = validateQuestionItems(items, batch, {
    allowedTypes: batchQuotas.map((quota) => quota.type),
  });
  // 按配额截断：模型多生成的题型 / 超出配额的数量不落库。
  const acceptedWithQuota: QuestionDraft[] = [];
  const usedByType = new Map<QuestionType, number>();
  let overQuota = 0;
  for (const draft of accepted) {
    const limit = quotaByType.get(draft.type) ?? 0;
    const used = usedByType.get(draft.type) ?? 0;
    if (used >= limit) {
      overQuota += 1;
      continue;
    }
    usedByType.set(draft.type, used + 1);
    acceptedWithQuota.push(draft);
  }
  const { inserted, skippedDuplicates } = insertQuestions(documentId, acceptedWithQuota);

  const skippedTotal = skipped + skippedDuplicates + overQuota;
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
