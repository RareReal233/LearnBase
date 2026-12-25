'use client';

import { useState } from 'react';
import { LatexText } from '@/components/latex-text';

type Props = {
  questionId: number;
  /** 每次成功展示新提示时回调（1 或 2）；父组件在切换题目时通过 key 重新挂载本组件并把计数清零。 */
  onHintCountChange: (count: number) => void;
};

type HintResponse = {
  ok?: boolean;
  level?: number;
  hint?: string;
  cached?: boolean;
  error?: string;
};

const MAX_HINTS = 2;

/**
 * 作答前的两级提示：逐级请求，提示不会直接给出答案；
 * 请求失败在组件内明确提示，不阻塞继续作答，可再次点击重试。
 */
export function QuestionHints({ questionId, onHintCountChange }: Props) {
  const [hints, setHints] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextLevel = hints.length + 1;
  const exhausted = nextLevel > MAX_HINTS;

  async function requestHint() {
    if (loading || exhausted) return;
    const level = nextLevel;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/questions/${questionId}/hints`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ level }),
      });
      const data = (await response.json().catch(() => null)) as HintResponse | null;
      if (!response.ok || !data?.ok || typeof data.hint !== 'string' || !data.hint.trim()) {
        setError(data?.error ?? `提示加载失败（HTTP ${response.status}）。`);
        return;
      }
      const next = [...hints, data.hint];
      setHints(next);
      onHintCountChange(next.length);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-control border border-line bg-canvas px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        {exhausted ? (
          <button
            type="button"
            disabled
            className="app-btn app-btn-secondary control-sm"
          >
            提示已用完（2/2）
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void requestHint()}
            disabled={loading}
            className="app-btn app-btn-secondary control-sm"
          >
            {loading ? '正在生成提示…' : `看提示（${nextLevel}/2）`}
          </button>
        )}
        <span className="text-meta app-subtle">提示不会直接给出答案</span>
        {exhausted ? (
          <span className="text-meta app-subtle">可直接作答，答完后查看答案与解析</span>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-meta text-danger"
        >
          {error}
        </p>
      ) : null}

      {hints.length > 0 ? (
        <div className="mt-2 space-y-2">
          {hints.map((hint, hintIndex) => (
            <div
              key={hintIndex}
              className="rounded-control border border-accent-line bg-accent-surface px-3 py-2 text-body leading-6 text-ink"
            >
              <p className="text-meta font-medium text-accent">提示 {hintIndex + 1}</p>
              <p className="mt-1 whitespace-pre-wrap">
                <LatexText text={hint} />
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
