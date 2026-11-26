'use client';

import { useMemo, useState } from 'react';
import { LatexText } from '@/components/latex-text';
import { formatAnswer } from '@/lib/questions/types';
import type { ReviewQueueItem, ReviewToday } from '@/lib/review/repository';
import type { ReviewGrade } from '@/lib/review/sm2';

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
    className: 'border-line-strong text-muted hover:bg-canvas hover:text-ink',
  },
  {
    value: 4,
    label: '记得',
    hint: '正常推进',
    className: 'border-success-line text-success hover:bg-success-surface',
  },
  {
    value: 5,
    label: '简单',
    hint: '轻松答对',
    className: 'border-accent-line text-accent hover:bg-accent-surface',
  },
];

function itemKey(item: ReviewQueueItem): string {
  return `${item.kind}-${item.itemId}`;
}

export function ReviewSession({ initial }: Props) {
  const [today, setToday] = useState<ReviewToday>(initial);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { stats, queue } = today;

  const progressTotal = stats.reviewedTotal + stats.remainingTotal;
  const progressPercent =
    progressTotal === 0 ? 0 : Math.round((stats.reviewedTotal / progressTotal) * 100);

  const hasQueue = queue.length > 0;
  const limitMessage = useMemo(() => {
    if (!stats.limitReached) return null;
    return `已达到今日复习上限（${stats.limit} 项），今日队列暂停出题；可到设置页调整每日复习上限。`;
  }, [stats.limitReached, stats.limit]);

  function toggleReveal(reviewId: number) {
    setRevealed((current) => ({ ...current, [reviewId]: !current[reviewId] }));
  }

  async function submitGrade(item: ReviewQueueItem, grade: ReviewGrade) {
    const key = itemKey(item);
    setBusyKey(key);
    setError(null);

    try {
      const response = await fetch('/api/review/grade', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemType: item.kind, itemId: item.itemId, grade }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; today?: ReviewToday; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.today) {
        setError(data?.error ?? `评分失败（HTTP ${response.status}）。`);
        return;
      }

      setToday(data.today);
      setRevealed({});
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyKey(null);
    }
  }

  function renderGrades(item: ReviewQueueItem) {
    const key = itemKey(item);

    return (
      <div className="mt-3">
        <p className="text-meta app-subtle">评分后立即推进下次复习时间</p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {GRADE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              disabled={busyKey === key}
              onClick={() => void submitGrade(item, option.value)}
              className={`inline-flex flex-col items-center justify-center rounded-control border px-3 py-2 text-meta transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${option.className}`}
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
    <div className="mt-5">
      <section className="app-card app-card-pad" aria-label="复习进度">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-body font-medium text-ink">
              今日已复习 {stats.reviewedTotal} 卡/题 · 还剩 {stats.remainingTotal} 卡/题需要复习
            </p>
            <p className="mt-1 text-meta app-muted">
              已复习：闪卡 {stats.reviewedFlashcards} · 错题 {stats.reviewedWrongQuestions}
              ；剩余：闪卡 {stats.remainingFlashcards} · 错题 {stats.remainingWrongQuestions}
            </p>
            <p className="mt-1 text-meta app-muted">
              明日预计复习 {stats.tomorrowTotal} 张/题卡（闪卡 {stats.tomorrowFlashcards} · 错题{' '}
              {stats.tomorrowWrongQuestions}）
            </p>
          </div>
          <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
            每日上限 {stats.limit} 项
          </span>
        </div>

        <div
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-canvas"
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

      {limitMessage ? (
        <p className="mt-3 rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
          {limitMessage}
        </p>
      ) : null}

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {!hasQueue ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">
            {stats.limitReached && stats.remainingTotal > 0
              ? '今日复习已达上限'
              : stats.reviewedTotal > 0
                ? '今天的复习已完成'
                : '今天没有到期内容'}
          </p>
          <p className="mt-1 text-body app-subtle">
            {stats.limitReached && stats.remainingTotal > 0
              ? `还有 ${stats.remainingTotal} 项到期内容未复习，可调整上限后继续。`
              : '新生成的闪卡会立即进入今日队列；错题会在次日进入复习。'}
          </p>
        </div>
      ) : (
        <ul className="mt-5 space-y-3">
          {queue.map((item) => {
            const key = itemKey(item);
            const isRevealed = Boolean(revealed[item.reviewId]);
            const busy = busyKey === key;

            return (
              <li key={item.reviewId} className="app-card app-card-pad">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent">
                    {item.kind === 'flashcard' ? '闪卡' : '错题'}
                  </span>
                  <span className="text-meta app-subtle">
                    {item.kind === 'flashcard'
                      ? item.sourceTitle ?? '记忆闪卡'
                      : `${item.filename} · ${item.location} · 错 ${item.wrongCount} 次`}
                  </span>
                </div>

                {item.kind === 'flashcard' ? (
                  <>
                    <p className="mt-3 whitespace-pre-wrap text-body font-medium leading-6 text-ink">
                      <LatexText text={item.front} />
                    </p>
                    <button
                      type="button"
                      onClick={() => toggleReveal(item.reviewId)}
                      className="mt-3 inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
                    >
                      {isRevealed ? '收起背面' : '翻面看答案'}
                    </button>
                    {isRevealed ? (
                      <div className="mt-3 rounded-control border border-line bg-canvas px-3 py-2 text-body leading-6 text-ink">
                        <LatexText text={item.back} />
                        {item.note ? (
                          <p className="mt-2 text-meta app-muted">
                            备注：<LatexText text={item.note} />
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    {isRevealed ? renderGrades(item) : null}
                  </>
                ) : (
                  <>
                    <p className="mt-3 whitespace-pre-wrap text-body font-medium leading-6 text-ink">
                      <LatexText text={item.stem} />
                    </p>
                    {item.options ? (
                      <ul className="mt-2 space-y-1 text-body text-slate-700">
                        {item.options.map((option, index) => (
                          <li key={`${item.reviewId}-${index}`}>
                            {String.fromCharCode(65 + index)}. <LatexText text={option} />
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <label
                      htmlFor={`review-answer-${item.reviewId}`}
                      className="mt-3 block text-meta font-medium app-muted"
                    >
                      我的作答（仅用于自评，不入库）
                    </label>
                    <textarea
                      id={`review-answer-${item.reviewId}`}
                      rows={2}
                      placeholder="先写下你的答案，再对照答案"
                      className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    />

                    <button
                      type="button"
                      onClick={() => toggleReveal(item.reviewId)}
                      className="mt-3 inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
                    >
                      {isRevealed ? '收起答案' : '对照答案'}
                    </button>

                    {isRevealed ? (
                      <div className="mt-3 space-y-1 rounded-control border border-line bg-canvas px-3 py-2 text-body">
                        <p className="app-muted">
                          <span className="font-medium text-slate-800">你上次的答案：</span>
                          <LatexText
                            text={formatAnswer({
                              type: item.questionType,
                              options: item.options,
                              answer: item.lastAnswer,
                            })}
                          />
                        </p>
                        <p className="text-slate-700">
                          <span className="font-medium text-ink">正确答案：</span>
                          <LatexText
                            text={formatAnswer({
                              type: item.questionType,
                              options: item.options,
                              answer: item.answer,
                            })}
                          />
                        </p>
                        {item.explanation ? (
                          <p className="app-muted">
                            <span className="font-medium text-slate-800">解析：</span>
                            <LatexText text={item.explanation} />
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {isRevealed ? renderGrades(item) : null}
                  </>
                )}

                {busy ? <p className="mt-2 text-meta app-subtle">正在保存评分…</p> : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
