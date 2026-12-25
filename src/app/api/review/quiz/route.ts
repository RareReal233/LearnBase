import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import {
  getQuizReviewQuestion,
  getQuizReviewSession,
  QuizReviewError,
  recordQuizReviewAnswer,
} from '@/lib/review/quiz';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 提问式复习作答限流：120 次/分钟。 */
const quizLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });

/** 开始一组提问式复习：GET ?documentId= 可选，错题优先 + 题库随机补齐；?questionId= 取单题。 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQuestionId = searchParams.get('questionId');
  if (rawQuestionId !== null && rawQuestionId !== '') {
    const focusId = Number.parseInt(rawQuestionId, 10);
    if (!Number.isInteger(focusId) || focusId <= 0) {
      return NextResponse.json(
        { ok: false, error: '无效的习题 ID。' },
        { status: 400, headers: NO_STORE },
      );
    }
    const question = getQuizReviewQuestion(focusId);
    if (!question) {
      return NextResponse.json(
        { ok: false, error: '题目不存在或已删除。' },
        { status: 404, headers: NO_STORE },
      );
    }
    return NextResponse.json({ ok: true, questions: [question] }, { headers: NO_STORE });
  }

  const rawDocumentId = searchParams.get('documentId');
  let documentId: number | null = null;
  if (rawDocumentId !== null && rawDocumentId !== '' && rawDocumentId !== 'all') {
    const parsed = Number.parseInt(rawDocumentId, 10);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return NextResponse.json(
        { ok: false, error: '无效的资料范围。' },
        { status: 400, headers: NO_STORE },
      );
    }
    documentId = parsed;
  }

  const questions = getQuizReviewSession(documentId);
  return NextResponse.json({ ok: true, questions }, { headers: NO_STORE });
}

/** 提交一道提问式复习题作答：立即判分并写入 attempts / 错题本 / review_state / review_logs。 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const limit = quizLimiter();
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: '作答过于频繁，请稍后再试。' },
      { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | {
        questionId?: unknown;
        answer?: unknown;
        selfGrade?: unknown;
        idempotencyKey?: unknown;
        hintCount?: unknown;
        gradedBy?: unknown;
      }
    | null;

  const questionId = Number(body?.questionId);
  if (!body || !Number.isInteger(questionId) || questionId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的习题 ID。' }, { status: 400, headers: NO_STORE });
  }
  const rawKey = body.idempotencyKey;
  if (rawKey !== undefined && (typeof rawKey !== 'string' || rawKey.length > 200)) {
    return NextResponse.json(
      { ok: false, error: 'idempotencyKey 必须是不超过 200 字的字符串。' },
      { status: 400, headers: NO_STORE },
    );
  }

  let hintCount: number | undefined;
  if (body.hintCount !== undefined && body.hintCount !== null) {
    if (
      typeof body.hintCount !== 'number' ||
      !Number.isInteger(body.hintCount) ||
      body.hintCount < 0 ||
      body.hintCount > 2
    ) {
      return NextResponse.json(
        { ok: false, error: 'hintCount 必须是 0–2 的整数。' },
        { status: 400, headers: NO_STORE },
      );
    }
    hintCount = body.hintCount;
  }

  let gradedBy: 'self' | 'ai' | undefined;
  if (body.gradedBy !== undefined && body.gradedBy !== null) {
    if (body.gradedBy !== 'self' && body.gradedBy !== 'ai') {
      return NextResponse.json(
        { ok: false, error: "gradedBy 只能是 'self' 或 'ai'。" },
        { status: 400, headers: NO_STORE },
      );
    }
    gradedBy = body.gradedBy;
  }

  try {
    const result = recordQuizReviewAnswer({
      questionId,
      answer: body.answer ?? null,
      selfGrade: body.selfGrade,
      idempotencyKey: typeof rawKey === 'string' ? rawKey : null,
      hintCount,
      gradedBy,
    });
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof QuizReviewError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: NO_STORE },
      );
    }
    const message = error instanceof Error ? error.message : '未知错误';
    return NextResponse.json(
      { ok: false, error: `提交失败：${message}` },
      { status: 500, headers: NO_STORE },
    );
  }
}
