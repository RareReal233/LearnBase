'use client';

import { useState } from 'react';

type Props = {
  initialLimit: number;
};

type SaveResponse = {
  ok?: boolean;
  review?: { dailyLimit: number };
  error?: string;
};

export function ReviewSettingsForm({ initialLimit }: Props) {
  const [limit, setLimit] = useState(String(initialLimit));
  const [savedLimit, setSavedLimit] = useState(initialLimit);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewDailyLimit: Number(limit) }),
      });
      const data = (await response.json().catch(() => null)) as SaveResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }

      if (data.review) {
        setSavedLimit(data.review.dailyLimit);
        setLimit(String(data.review.dailyLimit));
      }
      setNotice('每日复习上限已保存。');
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="app-card app-card-pad mt-6" aria-labelledby="review-limit-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="review-limit-heading" className="app-subheading">
            复习计划
          </h2>
          <p className="mt-1 text-body app-muted">
            设置每天最多复习多少项（闪卡与错题合计）；达到上限后，复习页今日队列暂停出题。
          </p>
        </div>
        <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
          当前 {savedLimit} 项/天
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full sm:w-48">
          <label htmlFor="review-daily-limit" className="block text-body font-medium text-ink">
            每日复习上限
          </label>
          <input
            id="review-daily-limit"
            type="number"
            min={1}
            max={500}
            step={1}
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
            className="mt-2 block h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? '保存中…' : '保存上限'}
        </button>
      </form>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
            {notice}
          </p>
        ) : null}
      </div>
    </section>
  );
}
