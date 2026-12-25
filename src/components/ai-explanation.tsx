'use client';

import { useState } from 'react';
import { LatexText } from '@/components/latex-text';

type Props = {
  questionId: number;
  userAnswer: unknown;
  /** 来源场景：刷题或提问式复习（用于答疑记录归类）。 */
  source?: 'practice' | 'quiz';
  className?: string;
};

type ExplainResponse = {
  ok?: boolean;
  explanation?: string;
  cached?: boolean;
  error?: string;
};

/**
 * 答错后的 AI 详细讲解按钮：显式点击才调用模型；服务端按题缓存，同一题再次查看不会重复调用模型。
 * 未配置模型或调用失败时展示明确错误，不阻塞页面且可再次重试。
 */
export function AiExplanationButton({ questionId, userAnswer, source = 'practice', className }: Props) {
  const [content, setContent] = useState<string | null>(null);
  const [cached, setCached] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAsk() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/questions/${questionId}/explain`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userAnswer: userAnswer ?? null, source }),
      });
      const data = (await response.json().catch(() => null)) as ExplainResponse | null;
      if (!response.ok || !data?.ok || !data.explanation) {
        setError(data?.error ?? `AI 讲解失败（HTTP ${response.status}）。`);
        return;
      }
      setContent(data.explanation);
      setCached(Boolean(data.cached));
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleAsk()}
          disabled={loading}
          className="app-btn app-btn-secondary control-sm"
        >
          {loading ? 'AI 正在讲解…' : content ? '重新查看 AI 讲解' : 'AI 讲解'}
        </button>
        {cached ? <span className="text-meta app-subtle">已使用缓存，不再调用模型</span> : null}
      </div>
      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-meta text-danger"
        >
          {error}
        </p>
      ) : null}
      {content ? (
        <div className="mt-2 rounded-control border border-accent-line bg-accent-surface px-3 py-2 text-body leading-6 text-ink">
          <p className="text-meta font-medium text-accent">AI 讲解</p>
          <p className="mt-1 whitespace-pre-wrap">
            <LatexText text={content} />
          </p>
        </div>
      ) : null}
    </div>
  );
}
