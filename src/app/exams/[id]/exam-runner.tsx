'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Badge, type BadgeTone } from '@/components/badge';
import { HotkeyHint } from '@/components/hotkey-hint';
import { LatexText } from '@/components/latex-text';
import { useHotkeys } from '@/lib/hooks/use-hotkeys';
import {
  EXAM_STATUS_LABELS,
  formatExamDuration,
  formatExamScore,
  formatRemainingTime,
  isExamAnswerAnswered,
  type ExamDetail,
  type ExamItemView,
} from '@/lib/exam/types';
import { formatAnswer, QUESTION_TYPE_LABELS } from '@/lib/questions/types';
import type { QuestionAnswer } from '@/lib/questions/types';
import { ExamJumpPanel } from './exam-jump-panel';

type Props = {
  initial: ExamDetail;
  notice: string | null;
};

type GradeAction = 'ai' | 'correct' | 'wrong' | 'reset';

function isItemAnswered(item: ExamItemView, answers: Record<number, QuestionAnswer | null>): boolean {
  return isExamAnswerAnswered(answers[item.id] ?? null);
}

function renderUserAnswer(item: ExamItemView): string {
  const value = item.userAnswer;
  if (value === null || value === undefined) return '（未作答）';
  if (typeof value === 'string' && !value.trim()) return '（未作答）';
  if (Array.isArray(value) && value.length === 0) return '（未作答）';
  return formatAnswer({ type: item.type, options: item.options, answer: value });
}

function itemStatus(item: ExamItemView): { tone: BadgeTone; label: string } {
  if (item.autoResult === 'correct') return { tone: 'success', label: '正确' };
  if (item.autoResult === 'wrong') return { tone: 'danger', label: '错误' };
  if (item.finalResult === 'correct') return { tone: 'success', label: '正确（改判）' };
  if (item.finalResult === 'wrong') return { tone: 'danger', label: '错误（改判）' };
  if (item.aiScore !== null) return { tone: 'warning', label: `待评 · AI ${formatExamScore(item.aiScore)} 分` };
  return { tone: 'warning', label: '待评' };
}

export function ExamRunner({ initial, notice }: Props) {
  const [detail, setDetail] = useState<ExamDetail>(initial);
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<number, QuestionAnswer | null>>(() => {
    const initialAnswers: Record<number, QuestionAnswer | null> = {};
    for (const item of initial.items) initialAnswers[item.id] = item.userAnswer ?? null;
    return initialAnswers;
  });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [gradingItemId, setGradingItemId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState<string | null>(notice);
  const [autoSubmitNotice, setAutoSubmitNotice] = useState(false);

  const answersRef = useRef(answers);
  const submittingRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const submitRef = useRef<() => Promise<void>>(async () => {});
  const hotkeyRef = useRef<((event: KeyboardEvent, context: { editable: boolean }) => void) | null>(
    null,
  );

  useHotkeys(
    (event, context) => hotkeyRef.current?.(event, context),
    { enabled: detail.exam.status === 'ongoing' && !confirmOpen },
  );

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const status = detail.exam.status;
  const exam = detail.exam;

  // 计时：以服务端 started_at 为起点，每秒刷新。
  useEffect(() => {
    if (status !== 'ongoing') return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [status]);

  const deadline =
    exam.startedAt && exam.durationSeconds
      ? new Date(exam.startedAt).getTime() + exam.durationSeconds * 1_000
      : null;
  const remainingSeconds =
    deadline !== null && now !== null ? Math.ceil((deadline - now) / 1_000) : null;

  function persistAnswers() {
    if (status !== 'ongoing') return;
    const payload = detail.items.map((item) => ({
      itemId: item.id,
      answer: answersRef.current[item.id] ?? null,
    }));
    void fetch(`/api/exams/${exam.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answers: payload }),
    }).catch(() => {
      // 自动保存失败不打断作答；交卷时会再次提交完整答案。
    });
  }

  async function doSubmit() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    setConfirmOpen(false);

    try {
      const payload = detail.items.map((item) => ({
        itemId: item.id,
        answer: answersRef.current[item.id] ?? null,
      }));
      const response = await fetch(`/api/exams/${exam.id}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answers: payload }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; detail?: ExamDetail; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.detail) {
        setError(data?.error ?? `交卷失败（HTTP ${response.status}）。`);
        autoSubmittedRef.current = false;
        return;
      }

      setDetail(data.detail);
      setIndex(0);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError('交卷失败，请确认本地服务仍在运行。');
      autoSubmittedRef.current = false;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }
  submitRef.current = doSubmit;

  // 到点自动交卷（只触发一次）。
  useEffect(() => {
    if (status !== 'ongoing' || remainingSeconds === null) return;
    if (remainingSeconds > 0 || autoSubmittedRef.current) return;
    autoSubmittedRef.current = true;
    setAutoSubmitNotice(true);
    void submitRef.current();
  }, [status, remainingSeconds]);

  async function handleStart() {
    setStarting(true);
    setError(null);
    try {
      const response = await fetch(`/api/exams/${exam.id}/start`, { method: 'POST' });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; startedAt?: string; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.startedAt) {
        setError(data?.error ?? `开始失败（HTTP ${response.status}）。`);
        return;
      }
      setDetail((current) => ({
        ...current,
        exam: { ...current.exam, status: 'ongoing', startedAt: data.startedAt ?? null },
      }));
      setNoticeText(null);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setStarting(false);
    }
  }

  async function handleGrade(itemId: number, action: GradeAction) {
    setGradingItemId(itemId);
    setError(null);
    try {
      const body =
        action === 'ai'
          ? { itemId, action: 'ai' }
          : action === 'reset'
            ? { itemId, action: 'reset' }
            : { itemId, action: 'overrule', correct: action === 'correct' };

      const response = await fetch(`/api/exams/${exam.id}/grade`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; detail?: ExamDetail; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.detail) {
        setError(data?.error ?? `操作失败（HTTP ${response.status}）。`);
        return;
      }
      setDetail(data.detail);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setGradingItemId(null);
    }
  }

  const answeredCount = detail.items.filter((item) => isItemAnswered(item, answers)).length;

  // ---------- 未开始 ----------
  if (status === 'draft') {
    return (
      <div className="space-y-4">
        <Link href="/exams" className="app-link text-meta">
          ← 返回考试列表
        </Link>

        {noticeText ? (
          <div className="flex flex-wrap items-start justify-between gap-2 rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
            <span>{noticeText}</span>
            <button type="button" onClick={() => setNoticeText(null)} className="app-link text-meta">
              知道了
            </button>
          </div>
        ) : null}

        <section className="app-card app-card-pad">
          <h1 className="app-heading">{exam.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{EXAM_STATUS_LABELS[exam.status]}</Badge>
            <Badge tone="accent">{exam.questionCount} 题</Badge>
            <Badge tone="neutral">{formatExamDuration(exam.durationSeconds)}</Badge>
            <Badge tone="neutral">{exam.scopeFilename ?? '全部资料'}</Badge>
          </div>

          <p className="mt-4 text-body app-muted">
            共 {exam.questionCount} 道题，每题 1 分。交卷后客观题自动判分，问答与计算题标记「待评」，可再逐题 AI 评分或自行改判。
            {exam.durationSeconds ? '开始后立即计时，时间到会自动交卷。' : '本场考试不限时。'}
          </p>

          {error ? (
            <p role="alert" className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
              {error}
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStart()}
              className="app-btn app-btn-primary control-lg"
            >
              {starting ? '正在开始…' : '开始考试'}
            </button>
            <Link href="/exams" className="app-btn app-btn-secondary control-lg">
              返回列表
            </Link>
          </div>
        </section>
      </div>
    );
  }

  // ---------- 已结束：出分 / 评卷 / 回看 ----------
  if (status === 'finished') {
    const objectiveItems = detail.items.filter((item) => item.autoResult !== 'pending');
    const pendingCount = detail.items.filter(
      (item) => item.autoResult === 'pending' && item.finalScore === null,
    ).length;

    return (
      <div className="space-y-4">
        <Link href="/exams" className="app-link text-meta">
          ← 返回考试列表
        </Link>

        {autoSubmitNotice ? (
          <div className="rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
            已到考试时间，系统已自动交卷。
          </div>
        ) : null}

        <section className="app-card app-card-pad">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="app-heading">{exam.title}</h1>
              <p className="mt-1 text-meta app-subtle">
                {exam.scopeFilename ?? '全部资料'} · {exam.questionCount} 题 ·{' '}
                {formatExamDuration(exam.durationSeconds)} ·{' '}
                {exam.submittedAt
                  ? `交卷于 ${new Date(exam.submittedAt).toLocaleString('zh-CN', { hour12: false })}`
                  : ''}
              </p>
            </div>
            <Badge tone="success">已结束</Badge>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-control border border-line bg-canvas px-4 py-3">
              <p className="text-meta app-subtle">总得分</p>
              <p className="mt-1 text-[var(--text-stat)] font-bold tabular-nums text-ink">
                {formatExamScore(exam.finalScore)}
                <span className="ml-1 text-body font-normal app-subtle">/ {exam.questionCount}</span>
              </p>
            </div>
            <div className="rounded-control border border-line bg-canvas px-4 py-3">
              <p className="text-meta app-subtle">客观题自动判分</p>
              <p className="mt-1 text-[var(--text-stat)] font-bold tabular-nums text-ink">
                {formatExamScore(exam.autoScore)}
                <span className="ml-1 text-body font-normal app-subtle">/ {objectiveItems.length}</span>
              </p>
            </div>
            <div className="rounded-control border border-line bg-canvas px-4 py-3">
              <p className="text-meta app-subtle">待评题</p>
              <p className="mt-1 text-[var(--text-stat)] font-bold tabular-nums text-ink">
                {pendingCount}
                <span className="ml-1 text-body font-normal app-subtle">
                  / {detail.items.length - objectiveItems.length}
                </span>
              </p>
            </div>
          </div>

          {error ? (
            <p role="alert" className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
              {error}
            </p>
          ) : null}
        </section>

        <section className="space-y-3" aria-label="整卷与判分详情">
          {detail.items.map((item) => {
            const statusInfo = itemStatus(item);
            const isPending = item.autoResult === 'pending';
            const busy = gradingItemId === item.id;

            return (
              <article key={item.id} className="app-card app-card-pad">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body font-semibold text-ink">第 {item.ordinal} 题</span>
                    <Badge tone="accent">{QUESTION_TYPE_LABELS[item.type]}</Badge>
                    <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
                  </div>
                  <span className="text-meta app-subtle">
                    {item.filename ? `${item.filename} · ${item.location}` : item.location}
                    {item.finalScore !== null ? ` · 得分 ${formatExamScore(item.finalScore)}` : ''}
                  </span>
                </div>

                <p className="mt-3 text-body leading-7 font-medium text-ink">
                  <LatexText text={item.stem} />
                </p>

                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  <div className="rounded-control border border-line bg-canvas px-3 py-2 text-body text-ink">
                    <p className="text-meta font-medium app-subtle">你的作答</p>
                    <p className="mt-1">
                      <LatexText text={renderUserAnswer(item)} />
                    </p>
                  </div>
                  <div className="rounded-control border border-line bg-canvas px-3 py-2 text-body text-ink">
                    <p className="text-meta font-medium app-subtle">参考答案</p>
                    <p className="mt-1">
                      {item.answer !== null ? (
                        <LatexText
                          text={formatAnswer({ type: item.type, options: item.options, answer: item.answer })}
                        />
                      ) : (
                        '—'
                      )}
                    </p>
                  </div>
                </div>

                {item.explanation ? (
                  <p className="mt-2 text-body app-muted">
                    解析：<LatexText text={item.explanation} />
                  </p>
                ) : null}

                {isPending ? (
                  <div className="mt-3 border-t border-line pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || item.finalResult !== null}
                        onClick={() => void handleGrade(item.id, 'ai')}
                        className="app-btn app-btn-secondary control-sm"
                      >
                        {busy ? 'AI 评分中…' : item.aiScore === null ? 'AI 评分' : '重新 AI 评分'}
                      </button>
                      {item.aiScore !== null ? (
                        <span className="text-meta text-ink">
                          AI 评分：<span className="font-semibold">{formatExamScore(item.aiScore)}</span> 分
                        </span>
                      ) : null}

                      <span className="ml-2 text-meta app-subtle">改判：</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGrade(item.id, 'correct')}
                        aria-pressed={item.finalResult === 'correct'}
                        className={`app-btn control-sm border ${
                          item.finalResult === 'correct'
                            ? 'border-success bg-success text-white'
                            : 'app-btn-secondary'
                        }`}
                      >
                        正确
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGrade(item.id, 'wrong')}
                        aria-pressed={item.finalResult === 'wrong'}
                        className={`app-btn control-sm border ${
                          item.finalResult === 'wrong'
                            ? 'border-danger bg-danger text-white'
                            : 'app-btn-secondary'
                        }`}
                      >
                        错误
                      </button>
                      {item.finalResult !== null ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleGrade(item.id, 'reset')}
                          className="app-link text-meta"
                        >
                          撤销改判
                        </button>
                      ) : null}
                    </div>

                    {item.aiReason ? (
                      <p className="mt-2 text-meta app-muted">AI 理由：{item.aiReason}</p>
                    ) : null}
                    {item.finalResult !== null ? (
                      <p className="mt-1 text-meta app-subtle">
                        已人工改判为「{item.finalResult === 'correct' ? '正确' : '错误'}」，覆盖 AI 结果。
                      </p>
                    ) : (
                      <p className="mt-1 text-meta app-subtle">
                        AI 评分仅供参考，可自行改判；改判后以你的结果计入总分。
                      </p>
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      </div>
    );
  }

  // ---------- 作答中 ----------
  const question = detail.items[index];
  if (!question) {
    return (
      <div className="app-card app-card-pad text-center">
        <p className="text-body app-muted">本场考试没有题目。</p>
        <Link href="/exams" className="app-btn app-btn-secondary control-md mt-4">
          返回考试列表
        </Link>
      </div>
    );
  }

  const currentValue = answers[question.id] ?? null;
  const multipleValue = Array.isArray(currentValue) ? currentValue : [];
  const textValue = typeof currentValue === 'string' ? currentValue : '';

  function goTo(nextIndex: number) {
    if (nextIndex < 0 || nextIndex >= detail.items.length) return;
    persistAnswers();
    setIndex(nextIndex);
  }

  hotkeyRef.current = (event, { editable }) => {
    if (event.repeat) return;

    const key = event.key.toLowerCase();
    let optionIndex = -1;
    if (/^[1-4]$/.test(key)) optionIndex = Number(key) - 1;
    else if ('qwer'.includes(key) && key.length === 1) optionIndex = 'qwer'.indexOf(key);

    if (optionIndex >= 0 && !editable) {
      const count = question.type === 'true_false' ? 2 : question.options?.length ?? 0;
      if (optionIndex < count) {
        event.preventDefault();
        if (question.type === 'single_choice') {
          setAnswers((prev) => ({ ...prev, [question.id]: optionIndex }));
        } else if (question.type === 'multiple_choice') {
          setAnswers((prev) => {
            const current = Array.isArray(prev[question.id])
              ? (prev[question.id] as number[])
              : [];
            const next = current.includes(optionIndex)
              ? current.filter((value) => value !== optionIndex)
              : [...current, optionIndex].sort((left, right) => left - right);
            return { ...prev, [question.id]: next };
          });
        } else if (question.type === 'true_false') {
          setAnswers((prev) => ({ ...prev, [question.id]: optionIndex === 0 }));
        }
        return;
      }
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (index + 1 < detail.items.length) goTo(index + 1);
      else setConfirmOpen(true);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="app-subheading">{exam.title}</h1>
          <p className="mt-1 text-meta app-subtle">
            已作答 {answeredCount} / {detail.items.length} 题
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {remainingSeconds !== null ? (
            <span
              className={`rounded-control border px-3 py-1.5 text-body font-semibold tabular-nums ${
                remainingSeconds <= 60
                  ? 'border-danger-line bg-danger-surface text-danger'
                  : 'border-line bg-surface text-ink'
              }`}
              aria-live="off"
            >
              剩余 {formatRemainingTime(remainingSeconds)}
            </span>
          ) : (
            <Badge tone="neutral">不限时</Badge>
          )}
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={submitting}
            className="app-btn app-btn-primary control-md"
          >
            交卷
          </button>
        </div>
      </div>

      <HotkeyHint
        summary="1-4 / QWER 选择 · Enter 下一题 · ? 查看全部"
        items={[
          { keys: ['1', '2', '3', '4'], label: '选择选项（多选题为切换）' },
          { keys: ['Q', 'W', 'E', 'R'], label: '同上，字母键选择' },
          { keys: ['Enter'], label: '下一题（最后一题弹出交卷确认）' },
          { keys: ['?'], label: '展开或收起快捷键表' },
        ]}
      />

      <ExamJumpPanel
        items={detail.items.map((item) => ({
          id: item.id,
          ordinal: item.ordinal,
          type: item.type,
        }))}
        answers={answers}
        currentIndex={index}
        onJump={goTo}
      />

      {error ? (
        <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5" aria-label="题号导航">
        {detail.items.map((item, itemIndex) => {
          const answered = isItemAnswered(item, answers);
          const active = itemIndex === index;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => goTo(itemIndex)}
              aria-current={active ? 'true' : undefined}
              aria-label={`第 ${itemIndex + 1} 题${answered ? '，已作答' : ''}`}
              className={`h-9 w-9 rounded-control border text-meta font-medium tabular-nums ${
                active
                  ? 'border-brand bg-brand text-brand-contrast'
                  : answered
                    ? 'border-success-line bg-success-surface text-success'
                    : 'border-line bg-surface text-muted hover:bg-canvas'
              }`}
            >
              {itemIndex + 1}
            </button>
          );
        })}
      </div>

      <section className="app-card app-card-pad" aria-labelledby="exam-question-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="exam-question-heading" className="text-body font-semibold text-ink">
            第 {index + 1}/{detail.items.length} 题
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{QUESTION_TYPE_LABELS[question.type]}</Badge>
            <Badge tone="neutral">
              {question.filename ? `${question.filename} · ${question.location}` : question.location}
            </Badge>
          </div>
        </div>

        <p className="mt-4 text-base leading-7 font-medium text-ink">
          <LatexText text={question.stem} />
        </p>

        <div className="mt-4 space-y-2">
          {question.type === 'single_choice' && question.options
            ? question.options.map((option, optionIndex) => (
                <label
                  key={optionIndex}
                  className="flex min-h-11 cursor-pointer items-start gap-2 rounded-control border border-line px-3 py-2 text-body text-ink transition-colors hover:bg-canvas active:bg-surface"
                >
                  <input
                    type="radio"
                    name={`exam-question-${question.id}`}
                    checked={currentValue === optionIndex}
                    onChange={() => setAnswers((prev) => ({ ...prev, [question.id]: optionIndex }))}
                    className="mt-1"
                  />
                  <span>
                    {String.fromCharCode(65 + optionIndex)}. <LatexText text={option} />
                  </span>
                </label>
              ))
            : null}

          {question.type === 'multiple_choice' && question.options
            ? question.options.map((option, optionIndex) => (
                <label
                  key={optionIndex}
                  className="flex min-h-11 cursor-pointer items-start gap-2 rounded-control border border-line px-3 py-2 text-body text-ink transition-colors hover:bg-canvas active:bg-surface"
                >
                  <input
                    type="checkbox"
                    checked={multipleValue.includes(optionIndex)}
                    onChange={(event) =>
                      setAnswers((prev) => {
                        const current = Array.isArray(prev[question.id])
                          ? (prev[question.id] as number[])
                          : [];
                        const next = event.target.checked
                          ? [...current, optionIndex].sort((a, b) => a - b)
                          : current.filter((value) => value !== optionIndex);
                        return { ...prev, [question.id]: next };
                      })
                    }
                    className="mt-1"
                  />
                  <span>
                    {String.fromCharCode(65 + optionIndex)}. <LatexText text={option} />
                  </span>
                </label>
              ))
            : null}

          {question.type === 'true_false'
            ? [
                { value: true, label: '正确' },
                { value: false, label: '错误' },
              ].map((item) => (
                <label
                  key={String(item.value)}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line px-3 py-2 text-body text-ink transition-colors hover:bg-canvas active:bg-surface"
                >
                  <input
                    type="radio"
                    name={`exam-question-${question.id}`}
                    checked={currentValue === item.value}
                    onChange={() => setAnswers((prev) => ({ ...prev, [question.id]: item.value }))}
                  />
                  {item.label}
                </label>
              ))
            : null}

          {question.type === 'fill_blank' ? (
            <input
              value={textValue}
              onChange={(event) => setAnswers((prev) => ({ ...prev, [question.id]: event.target.value }))}
              placeholder="填写答案，多个空用「；」分隔"
              className="block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
            />
          ) : null}

          {question.type === 'short_answer' || question.type === 'calculation' ? (
            <textarea
              value={textValue}
              onChange={(event) => setAnswers((prev) => ({ ...prev, [question.id]: event.target.value }))}
              rows={5}
              placeholder="写下你的答案，交卷后按参考答案评分"
              className="block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
            />
          ) : null}
        </div>

        <div className="mt-5 flex flex-wrap justify-between gap-3">
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            disabled={index === 0}
            className="app-btn app-btn-secondary control-md"
          >
            上一题
          </button>
          <div className="flex flex-wrap gap-2">
            {index + 1 < detail.items.length ? (
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                className="app-btn app-btn-primary control-md"
              >
                下一题
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting}
              className="app-btn app-btn-secondary control-md"
            >
              交卷
            </button>
          </div>
        </div>
      </section>

      {confirmOpen ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-submit-heading"
        >
          <div className="w-full max-w-md rounded-card border border-line bg-surface p-5 shadow-overlay app-pop">
            <h2 id="exam-submit-heading" className="app-subheading">
              确认交卷？
            </h2>
            <p className="mt-2 text-body app-muted">
              共 {detail.items.length} 题，已作答 {answeredCount} 题，未作答{' '}
              {detail.items.length - answeredCount} 题。交卷后不可再修改答案。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="app-btn app-btn-secondary control-md"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void doSubmit()}
                disabled={submitting}
                className="app-btn app-btn-primary control-md"
              >
                {submitting ? '交卷中…' : '确认交卷'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
