'use client';

import Link from 'next/link';
import { useState } from 'react';
import { LatexText } from '@/components/latex-text';

type Props = {
  questionId: number;
  userAnswer: unknown;
  source: 'practice' | 'quiz';
  className?: string;
};

type AskResponse = {
  ok?: boolean;
  answer?: string;
  recordId?: number;
  createdAt?: string;
  error?: string;
};

/**
 * 「没看懂？问 AI」：显式点击展开小表单，提交后由模型针对本题给出完整解答，
 * 回答同时记录到答疑记录（/qa-records）。不阻塞作答，失败可在面板内重试。
 */
export function AskAiButton({ questionId, userAnswer, source, className }: Props) {
  const [open, setOpen] = useState(false);
  const [confusion, setConfusion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAsk() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/questions/${questionId}/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          userAnswer: userAnswer ?? null,
          confusion: confusion.trim(),
          source,
        }),
      });
      const data = (await response.json().catch(() => null)) as AskResponse | null;
      if (!response.ok || !data?.ok || !data.answer) {
        setError(data?.error ?? `AI 解答失败（HTTP ${response.status}）。`);
        return;
      }
      setAnswer(data.answer);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <div className={className}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="app-btn app-btn-secondary control-sm"
        >
          没看懂？问 AI
        </button>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="rounded-control border border-line bg-canvas p-3 text-ink">
        <label className="block">
          <span className="text-meta font-medium text-ink">
            哪里没懂（可不填，例如：第二步为什么这么变形）
          </span>
          <textarea
            value={confusion}
            onChange={(event) => setConfusion(event.target.value)}
            maxLength={500}
            rows={2}
            disabled={loading}
            placeholder="哪里没懂（可不填，例如：第二步为什么这么变形）"
            className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
          />
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleAsk()}
            disabled={loading}
            className="app-btn app-btn-primary control-sm"
          >
            {loading ? 'AI 正在解答…' : answer ? '再问一次' : '问 AI'}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={loading}
            className="app-btn app-btn-secondary control-sm"
          >
            收起
          </button>
          <span className="text-meta app-subtle">回答由 AI 生成，仅供参考</span>
        </div>

        {error ? (
          <p
            role="alert"
            className="mt-2 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-meta text-danger"
          >
            {error}
          </p>
        ) : null}

        {answer ? (
          <div className="mt-2 rounded-control border border-accent-line bg-accent-surface px-3 py-2 text-body leading-6 text-ink">
            <p className="text-meta font-medium text-accent">AI 解答</p>
            <p className="mt-1 whitespace-pre-wrap">
              <LatexText text={answer} />
            </p>
            <p className="mt-2 text-meta app-subtle">
              已记录到答疑记录 ·{' '}
              <Link href="/qa-records" className="app-link">
                查看答疑记录
              </Link>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
