import { NextResponse } from 'next/server';
import { assertSameOrigin } from '@/lib/http/guard';
import { submitExam, type ExamAnswerInput } from '@/lib/exam/repository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const MAX_ANSWERS = 100;

function parseAnswers(value: unknown): ExamAnswerInput[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ANSWERS) return null;
  const items: ExamAnswerInput[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null;
    const record = entry as { itemId?: unknown; answer?: unknown };
    const itemId = Number(record.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) return null;
    items.push({ itemId, answer: record.answer ?? null });
  }
  return items;
}

/** 交卷：写入作答、客观题自动判分、主观题待评，并返回整卷结果。 */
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

  const body = (await request.json().catch(() => null)) as { answers?: unknown } | null;
  const answers = parseAnswers(body?.answers);
  if (!answers) {
    return NextResponse.json(
      { ok: false, error: `answers 必须是 0–${MAX_ANSWERS} 条 { itemId, answer }。` },
      { status: 400, headers: NO_STORE },
    );
  }

  const result = submitExam(examId, answers);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status, headers: NO_STORE });
  }

  return NextResponse.json(
    { ok: true, detail: result.detail, alreadySubmitted: Boolean(result.alreadySubmitted) },
    { headers: NO_STORE },
  );
}
