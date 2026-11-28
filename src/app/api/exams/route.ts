import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { pickQuestionsWithAI } from '@/lib/exam/ai';
import { createExam, listExamCandidates } from '@/lib/exam/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

const createLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

const MAX_QUESTIONS = 100;
const MAX_AI_COUNT = 50;
const MAX_TITLE = 80;
const MIN_DURATION = 60;
const MAX_DURATION = 4 * 60 * 60;

function parseOptionalDocumentId(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

function parseDuration(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const seconds = Number(value);
  if (!Number.isInteger(seconds)) return undefined;
  if (seconds < MIN_DURATION || seconds > MAX_DURATION) return undefined;
  return seconds;
}

/** 新建考试：手动选题（mode=manual）或 AI 组卷（mode=ai，失败降级随机抽题）。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: '请求体格式不正确。' }, { status: 400, headers: NO_STORE });
  }

  const mode = body.mode === 'ai' ? 'ai' : body.mode === 'manual' ? 'manual' : null;
  if (!mode) {
    return NextResponse.json(
      { ok: false, error: 'mode 只支持 manual 或 ai。' },
      { status: 400, headers: NO_STORE },
    );
  }

  const limit = (mode === 'ai' ? aiLimiter : createLimiter)();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '组卷请求过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const scopeDocumentId = parseOptionalDocumentId(body.scopeDocumentId);
  if (scopeDocumentId === undefined) {
    return NextResponse.json({ ok: false, error: '无效的资料范围。' }, { status: 400, headers: NO_STORE });
  }

  const durationSeconds = parseDuration(body.durationSeconds);
  if (durationSeconds === undefined) {
    return NextResponse.json(
      { ok: false, error: `计时需在 ${MIN_DURATION} 秒到 ${MAX_DURATION} 秒之间，留空表示不限时。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, MAX_TITLE)
      : `考试 ${new Date().toLocaleString('zh-CN', { hour12: false })}`;

  if (mode === 'manual') {
    const rawIds = body.questionIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > MAX_QUESTIONS) {
      return NextResponse.json(
        { ok: false, error: `questionIds 必须是 1–${MAX_QUESTIONS} 个题目 ID。` },
        { status: 400, headers: NO_STORE },
      );
    }
    const questionIds = rawIds
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0);
    if (questionIds.length === 0) {
      return NextResponse.json({ ok: false, error: '无效的题目 ID。' }, { status: 400, headers: NO_STORE });
    }

    const result = createExam({ title, scopeDocumentId, durationSeconds, questionIds });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 422, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true, examId: result.examId, notice: null }, { headers: NO_STORE });
  }

  const count = Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > MAX_AI_COUNT) {
    return NextResponse.json(
      { ok: false, error: `AI 组卷题数需在 1–${MAX_AI_COUNT} 之间。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const candidates = listExamCandidates(scopeDocumentId);
  if (candidates.length === 0) {
    return NextResponse.json(
      { ok: false, error: '所选范围内没有已发布的题目，请先发布习题。' },
      { status: 422, headers: NO_STORE },
    );
  }

  const picked = await pickQuestionsWithAI(candidates, count);
  if (picked.ids.length === 0) {
    return NextResponse.json({ ok: false, error: '未能选出可用题目。' }, { status: 422, headers: NO_STORE });
  }

  const result = createExam({ title, scopeDocumentId, durationSeconds, questionIds: picked.ids });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 422, headers: NO_STORE });
  }

  return NextResponse.json(
    { ok: true, examId: result.examId, notice: picked.notice, picked: picked.ids.length, requested: count },
    { headers: NO_STORE },
  );
}
