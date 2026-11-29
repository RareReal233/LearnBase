'use client';

import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/badge';
import { HotkeyHint } from '@/components/hotkey-hint';
import { LatexText } from '@/components/latex-text';
import { useHotkeys } from '@/lib/hooks/use-hotkeys';
import { formatAnswer } from '@/lib/questions/types';
import type { ReviewQueueItem, ReviewToday } from '@/lib/review/repository';
import type { ReviewGrade } from '@/lib/review/sm2';
import { useReviewSession } from '@/lib/review/use-review-session';
import { ReviewBrowsePanel } from './review-browse';

type Props = {
  initial: ReviewToday;
};

type GradeOption = {
  value: ReviewGrade;
  label: string;
  hint: string;
  className: string;
};

const GRADE_OPTIONS: GradeOption[] = [
  {
    value: 2,
    label: '忘记',
    hint: '重置，次日重来',
    className: 'border-danger-line text-danger hover:bg-danger-surface',
  },
  {
    value: 3,
    label: '模糊',
    hint: '勉强想起',
    className: 'border-warning-line text-warning hover:bg-warning-surface',
  },
  {
    value: 4,
    label: '记得',
    hint: '正常推进',
    className: 'border-success-line text-success hover:bg-success-surface',
  },
  {
    value: 5,
    label: '轻松',
    hint: '轻松答对',
    className:
      'border-success bg-success text-white ring-2 ring-success-line hover:bg-success-hover hover:text-white',
  },
];

export function ReviewSession({ initial }: Props) {
  const [today, setToday] = useState<ReviewToday>(initial);
  const [active, setActive] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [excellent, setExcellent] = useState(false);
  const gradeKeyRef = useRef<{ itemKey: string; key: string } | null>(null);
  const excellentTimerRef = useRef<number | null>(null);

  const { ready, snapshot, forgottenToday, start, advance } = useReviewSession(today);

  const { stats } = today;
  const sessionIndex = snapshot?.index ?? 0;
  const sessionTotal = snapshot?.queue.length ?? 0;
  const resumable = Boolean(snapshot && !snapshot.finished && sessionIndex < sessionTotal);
  const finished = snapshot?.finished === true;
  const current: ReviewQueueItem | null =
    active && resumable && snapshot ? snapshot.queue[sessionIndex] ?? null : null;

  const progressTotal = stats.reviewedTotal + stats.remainingTotal;
  const progressPercent =
    progressTotal === 0 ? 0 : Math.round((stats.reviewedTotal / progressTotal) * 100);

  useEffect(() => {
    return () => {
      if (excellentTimerRef.current) window.clearTimeout(excellentTimerRef.current);
    };
  }, []);

  useHotkeys(
    (event) => {
      if (!current || busy || event.repeat) return;

      if (event.key === ' ' || event.key === 'Enter') {
        if (!revealed) {
          event.preventDefault();
          setRevealed(true);
        }
        return;
      }

      if (!revealed) return;
      if (event.key >= '1' && event.key <= '4') {
        event.preventDefault();
        void submitGrade(current, (Number(event.key) + 1) as ReviewGrade);
      }
    },
    { enabled: active && Boolean(current) },
  );

  function handleStart() {
    if (!ready) return;

    if (resumable) {
      setActive(true);
      setRevealed(false);
      setError(null);
      return;
    }

    if (start()) {
      setActive(true);
      setRevealed(false);
      setError(null);
      return;
    }

    if (finished) {
      setActive(true);
      return;
    }

    setError('今天没有到期的复习内容。');
  }

  function handleExit() {
    setActive(false);
    setRevealed(false);
  }

  async function submitGrade(item: ReviewQueueItem, grade: ReviewGrade) {
    setBusy(true);
    setError(null);

    const itemKey = `${item.kind}:${item.itemId}`;
    if (!gradeKeyRef.current || gradeKeyRef.current.itemKey !== itemKey) {
      gradeKeyRef.current = { itemKey, key: crypto.randomUUID() };
    }

    try {
      const response = await fetch('/api/review/grade', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          itemType: item.kind,
          itemId: item.itemId,
          grade,
          idempotencyKey: gradeKeyRef.current.key,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; today?: ReviewToday; alreadyProcessed?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.today) {
        setError(data?.error ?? `评分失败（HTTP ${response.status}）。`);
        return;
      }

      gradeKeyRef.current = null;
      setToday(data.today);
      advance(grade);
      setRevealed(false);

      if (grade === 5) {
        setExcellent(true);
        if (excellentTimerRef.current) window.clearTimeout(excellentTimerRef.current);
        excellentTimerRef.current = window.setTimeout(() => setExcellent(false), 2200);
      }
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  function renderGrades(item: ReviewQueueItem) {
    return (
      <div className="mt-3">
        <p className="text-meta app-subtle">评分后立即推进下次复习时间</p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {GRADE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              disabled={busy}
              onClick={() => void submitGrade(item, option.value)}
              className={`app-btn flex-col rounded-control border px-3 py-2 text-meta ${option.className}`}
            >
              <span className="font-medium">{option.label}</span>
              <span className="mt-0.5 text-[11px] opacity-80">{option.hint}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="app-stagger mt-4">
      <section className="app-card app-card-pad tabular-nums" aria-label="复习进度">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-body font-medium text-ink">
              今日已复习 {stats.reviewedTotal} 卡/题 · 还剩 {stats.remainingTotal} 卡/题需要复习
            </p>
            <p className="mt-1 text-meta app-muted">
              今日队列：{stats.dueTotal} 张到期 · {stats.newTotal} 张新卡
              {stats.pendingNewTotal > 0 ? `（另有 ${stats.pendingNewTotal} 张新卡待明日）` : ''}
            </p>
            <p className="mt-1 text-meta app-muted">
              已复习：闪卡 {stats.reviewedFlashcards} · 题 {stats.reviewedQuestions}（其中错题{' '}
              {stats.reviewedWrongQuestions}）；剩余：闪卡 {stats.remainingFlashcards} · 题{' '}
              {stats.remainingQuestions}（其中错题 {stats.remainingWrongQuestions}）
            </p>
            <p className="mt-1 text-meta app-muted">
              明日预计复习 {stats.tomorrowTotal} 张/题卡（闪卡 {stats.tomorrowFlashcards} · 题{' '}
              {stats.tomorrowQuestions}，其中错题 {stats.tomorrowWrongQuestions}）
            </p>
          </div>
          <Badge tone="neutral">每日上限 到期 {stats.dueLimit} · 新卡 {stats.newLimit}</Badge>
        </div>

        <div
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
          aria-label="今日复习进度"
        >
          <div
            className="h-full rounded-full bg-brand transition-[width]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </section>

      <section className="mt-4 app-card app-card-pad" aria-label="复习会话控制">
        {resumable ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-body font-medium text-ink">
                {active
                  ? `会话进行中 · 第 ${Math.min(sessionIndex + 1, sessionTotal)} / ${sessionTotal} 项`
                  : `有未完成的会话 · 第 ${sessionIndex + 1} / ${sessionTotal} 项`}
              </p>
              <p className="mt-1 text-meta app-subtle">
                全局掌握度优先，新卡最后；退出或关闭页面后再次开始会从断点继续。
              </p>
            </div>
            {active ? (
              <button
                type="button"
                onClick={handleExit}
                className="app-btn app-btn-secondary control-lg"
              >
                退出会话
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStart}
                className="app-btn app-btn-primary control-lg"
              >
                继续复习
              </button>
            )}
          </div>
        ) : finished ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-body font-medium text-ink">
                  今日会话已完成（共 {sessionTotal} 项）
                </p>
                <p className="mt-1 text-meta app-subtle">下方为今日总结；今日待复习区为只读浏览。</p>
              </div>
              {today.queue.length > 0 ? (
                <button
                  type="button"
                  onClick={handleStart}
                  className="app-btn app-btn-primary control-lg"
                >
                  开始新一轮
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-body font-medium text-ink">
                  今日队列 {stats.dueTotal + stats.newTotal} 项（到期 {stats.dueTotal} · 新卡{' '}
                  {stats.newTotal}）
                </p>
                <p className="mt-1 text-meta app-subtle">
                  一次只显示一张，可随时退出并在断点继续。
                </p>
              </div>
              <button
                type="button"
                onClick={handleStart}
                disabled={!ready || today.queue.length === 0}
                className="app-btn app-btn-primary control-lg"
              >
                开始复习
              </button>
            </div>
          </div>
        )}
      </section>

      {stats.limitReached ? (
        <p className="mt-3 rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
          {stats.dueLimitReached && stats.newLimitReached
            ? `今日到期卡与新卡均已达上限（到期 ${stats.dueLimit} · 新卡 ${stats.newLimit}），队列暂停出题；可到设置页调整。`
            : stats.dueLimitReached
              ? `今日到期卡已达上限（${stats.dueLimit}），仅继续推送新卡；可到设置页调整。`
              : `今日新卡已达上限（${stats.newLimit}），仅继续推送到期卡；可到设置页调整。`}
        </p>
      ) : null}

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {current ? (
        <section className="relative mt-4 app-card app-card-pad" aria-label="复习会话">
          {excellent ? (
            <div className="app-excellent" role="status">
              EXCELLENT
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">
                第 {Math.min(sessionIndex + 1, sessionTotal)} / {sessionTotal} 项
              </Badge>
              <Badge
                tone={
                  current.kind === 'flashcard' ? 'neutral' : current.wrongCount > 0 ? 'danger' : 'neutral'
                }
              >
                {current.kind === 'flashcard'
                  ? '闪卡'
                  : current.wrongCount > 0
                    ? '错题'
                    : '题'}
              </Badge>
            </div>
            <span className="text-meta app-subtle">
              {current.kind === 'flashcard'
                ? current.sourceTitle ?? '记忆闪卡'
                : `${current.filename} · ${current.location}${
                    current.wrongCount > 0 ? ` · 错 ${current.wrongCount} 次` : ' · 首答入队'
                  }`}
            </span>
          </div>

          <HotkeyHint
            className="mt-2"
            summary="Space / Enter 翻面 · 1-4 评分 · ? 查看全部"
            items={[
              { keys: ['Space'], label: '翻面查看答案' },
              { keys: ['Enter'], label: '翻面查看答案' },
              { keys: ['1'], label: '忘记（重置，次日重来）' },
              { keys: ['2'], label: '模糊（勉强想起）' },
              { keys: ['3'], label: '记得（正常推进）' },
              { keys: ['4'], label: '轻松（轻松答对）' },
              { keys: ['?'], label: '展开或收起快捷键表' },
            ]}
          />

          {current.kind === 'flashcard' ? (
            <>
              <div className={`app-flip-card mt-3 ${revealed ? 'is-flipped' : ''}`}>
                <div className="app-flip-inner">
                  <div className="app-flip-face rounded-control border border-line bg-canvas px-4 py-3">
                    <p className="text-[11px] font-medium uppercase tracking-wide app-subtle">正面</p>
                    <p className="mt-1 whitespace-pre-wrap text-body font-medium leading-6 text-ink">
                      <LatexText text={current.front} />
                    </p>
                  </div>
                  <div className="app-flip-face app-flip-back rounded-control border border-line bg-canvas px-4 py-3">
                    <p className="text-[11px] font-medium uppercase tracking-wide app-subtle">背面</p>
                    <p className="mt-1 whitespace-pre-wrap text-body leading-6 text-ink">
                      <LatexText text={current.back} />
                    </p>
                    {current.note ? (
                      <p className="mt-2 text-meta app-muted">
                        解析/备注：<LatexText text={current.note} />
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRevealed((value) => !value)}
                className="app-btn app-btn-secondary control-sm mt-3"
              >
                {revealed ? '收起背面' : '翻面看答案'}
              </button>
              {revealed ? renderGrades(current) : null}
            </>
          ) : (
            <>
              <p className="mt-3 whitespace-pre-wrap text-body font-medium leading-6 text-ink">
                <LatexText text={current.stem} />
              </p>
              {current.options ? (
                <ul className="mt-2 space-y-1 text-body app-muted">
                  {current.options.map((option, index) => (
                    <li key={`${current.reviewId}-${index}`}>
                      {String.fromCharCode(65 + index)}. <LatexText text={option} />
                    </li>
                  ))}
                </ul>
              ) : null}

              <label
                htmlFor={`review-answer-${current.reviewId}`}
                className="mt-3 block text-meta font-medium app-muted"
              >
                我的作答（仅用于自评，不入库）
              </label>
              <textarea
                id={`review-answer-${current.reviewId}`}
                rows={2}
                placeholder="先写下你的答案，再对照答案"
                className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />

              <button
                type="button"
                onClick={() => setRevealed((value) => !value)}
                className="app-btn app-btn-secondary control-sm mt-3"
              >
                {revealed ? '收起答案' : '对照答案'}
              </button>

              {revealed ? (
                <div className="mt-3 space-y-1 rounded-control border border-line bg-canvas px-3 py-2 text-body">
                  <p className="app-muted">
                    <span className="font-medium text-ink">你上次的答案：</span>
                    <LatexText
                      text={formatAnswer({
                        type: current.questionType,
                        options: current.options,
                        answer: current.lastAnswer,
                      })}
                    />
                  </p>
                  <p className="app-muted">
                    <span className="font-medium text-ink">正确答案：</span>
                    <LatexText
                      text={formatAnswer({
                        type: current.questionType,
                        options: current.options,
                        answer: current.answer,
                      })}
                    />
                  </p>
                  {current.explanation ? (
                    <p className="app-muted">
                      <span className="font-medium text-ink">解析：</span>
                      <LatexText text={current.explanation} />
                    </p>
                  ) : null}
                </div>
              ) : null}

              {revealed ? renderGrades(current) : null}
            </>
          )}

          {busy ? <p className="mt-2 text-meta app-subtle">正在保存评分…</p> : null}
        </section>
      ) : null}

      {finished ? (
        <section className="mt-4 app-card app-card-pad" aria-label="今日总结">
          <h2 className="app-subheading-sm">今日总结</h2>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <p className="text-body text-ink">
              今日已复习 <span className="font-semibold">{stats.reviewedFlashcards}</span> 卡 /{' '}
              <span className="font-semibold">{stats.reviewedQuestions}</span> 题（其中错题{' '}
              {stats.reviewedWrongQuestions}）
            </p>
            <p className="text-body text-ink">
              忘记 <span className="font-semibold">{forgottenToday}</span> 次
            </p>
            <p className="text-body text-ink">
              明日预计 <span className="font-semibold">{stats.tomorrowTotal}</span> 张/题卡（闪卡{' '}
              {stats.tomorrowFlashcards} · 题 {stats.tomorrowQuestions}，其中错题{' '}
              {stats.tomorrowWrongQuestions}）
            </p>
          </div>
        </section>
      ) : null}

      <ReviewBrowsePanel browse={today.browse} />
    </div>
  );
}
