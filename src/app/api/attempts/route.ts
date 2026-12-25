import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { gradeObjectiveAnswer, requiresSelfGrading } from '@/lib/practice/grading';
import { getPracticeQuestion, recordAttempt } from '@/lib/practice/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/**
 * 提交一次作答：客观题服务端判分，简答/计算由用户自评。
 * 错误作答会写入错题本。
 */
export async function POST(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | {
        questionId?: unknown;
        answer?: unknown;
        selfCorrect?: unknown;
        idempotencyKey?: unknown;
        hintCount?: unknown;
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
  const idempotencyKey = typeof rawKey === 'string' ? rawKey : null;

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

  const question = getPracticeQuestion(questionId);
  if (!question) {
    return NextResponse.json({ ok: false, error: '习题不存在。' }, { status: 404, headers: NO_STORE });
  }
  if (question.status !== 'published') {
    return NextResponse.json(
      { ok: false, error: '该习题尚未发布，暂不能作答。' },
      { status: 422, headers: NO_STORE },
    );
  }

  let correct: boolean;
  let gradedBy: 'auto' | 'self' | 'ai';

  if (requiresSelfGrading(question.type)) {
    if (typeof body.selfCorrect !== 'boolean') {
      return NextResponse.json(
        { ok: false, error: '简答/计算题需要先查看参考答案并自评。' },
        { status: 400, headers: NO_STORE },
      );
    }
    correct = body.selfCorrect;
    gradedBy = 'self';
  } else {
    const graded = gradeObjectiveAnswer(question.type, question.answer, body.answer);
    if (graded === null) {
      return NextResponse.json({ ok: false, error: '答案格式不正确。' }, { status: 400, headers: NO_STORE });
    }
    correct = graded;
    gradedBy = 'auto';
  }

  const attempt = recordAttempt({
    questionId: question.id,
    documentId: question.documentId,
    answer: body.answer ?? null,
    correct,
    gradedBy,
    idempotencyKey,
    hintCount,
  });

  return NextResponse.json(
    {
      ok: true,
      correct: attempt.alreadyProcessed ? attempt.correct : correct,
      gradedBy,
      correctAnswer: question.answer,
      explanation: question.explanation,
      location: question.location,
      kpTitle: question.kpTitle,
      wrongAnswerRemoved: attempt.wrongAnswerRemoved,
      alreadyProcessed: attempt.alreadyProcessed,
    },
    { headers: NO_STORE },
  );
}
