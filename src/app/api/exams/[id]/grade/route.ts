import { NextResponse } from 'next/server';
import { AIConfigError, AIRequestError } from '@/lib/ai/provider';
import { assertSameOrigin } from '@/lib/http/guard';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { ExamAIError, gradeSubjectiveWithAI } from '@/lib/exam/ai';
import {
  getExamItemForGrading,
  overruleExamItem,
  resetExamItemOverrule,
  saveExamItemAiGrade,
} from '@/lib/exam/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/** 主观题 AI 评分限流：10 次/分钟（每题一条，成本可控）。 */
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

/**
 * 待评题处理：
 * - action=ai：调用现有 AI 配置评分（显式触发），写入 ai_score / ai_reason；
 * - action=overrule：用户改判，写入 final_result；
 * - action=reset：撤销改判，回到 AI 评分 / 待评。
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const examId = Number.parseInt(id, 10);
  if (!Number.isInteger(examId) || examId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的考试 ID。' }, { status: 400, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as
    | { itemId?: unknown; action?: unknown; correct?: unknown }
    | null;
  const itemId = Number(body?.itemId);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的题目 ID。' }, { status: 400, headers: NO_STORE });
  }

  const action = body?.action;
  if (action !== 'ai' && action !== 'overrule' && action !== 'reset') {
    return NextResponse.json(
      { ok: false, error: 'action 只支持 ai / overrule / reset。' },
      { status: 400, headers: NO_STORE },
    );
  }

  if (action === 'ai') {
    const limit = aiLimiter();
    if (!limit.ok) {
      return NextResponse.json(
        { ok: false, error: 'AI 评分请求过于频繁，请稍后再试。' },
        { status: 429, headers: { ...NO_STORE, 'retry-after': String(limit.retryAfterSeconds) } },
      );
    }

    const item = getExamItemForGrading(examId, itemId);
    if (!item) {
      return NextResponse.json({ ok: false, error: '题目不存在。' }, { status: 404, headers: NO_STORE });
    }
    if (item.examStatus !== 'finished') {
      return NextResponse.json({ ok: false, error: '请先交卷后再评分。' }, { status: 409, headers: NO_STORE });
    }
    if (item.autoResult !== 'pending') {
      return NextResponse.json(
        { ok: false, error: '客观题由系统自动判分，无需 AI 评分。' },
        { status: 409, headers: NO_STORE },
      );
    }

    try {
      const grade = await gradeSubjectiveWithAI({
        type: item.type,
        stem: item.stem,
        options: item.options,
        referenceAnswer: item.answer,
        userAnswer: item.userAnswer,
      });
      const result = saveExamItemAiGrade(examId, itemId, grade.score, grade.reason);
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error }, { status: result.status, headers: NO_STORE });
      }
      return NextResponse.json({ ok: true, detail: result.detail }, { headers: NO_STORE });
    } catch (error) {
      if (error instanceof AIConfigError) {
        return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers: NO_STORE });
      }
      if (error instanceof ExamAIError) {
        return NextResponse.json({ ok: false, error: error.message }, { status: 502, headers: NO_STORE });
      }
      const message =
        error instanceof AIRequestError || error instanceof Error ? error.message : '未知错误';
      return NextResponse.json(
        { ok: false, error: `AI 评分失败：${message}` },
        { status: 502, headers: NO_STORE },
      );
    }
  }

  if (action === 'overrule') {
    if (typeof body?.correct !== 'boolean') {
      return NextResponse.json(
        { ok: false, error: '改判需提供布尔值 correct。' },
        { status: 400, headers: NO_STORE },
      );
    }
    const result = overruleExamItem(examId, itemId, body.correct);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: result.status, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true, detail: result.detail }, { headers: NO_STORE });
  }

  const result = resetExamItemOverrule(examId, itemId);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, detail: result.detail }, { headers: NO_STORE });
}
