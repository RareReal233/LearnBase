'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LatexText } from '@/components/latex-text';
import { formatAnswer, QUESTION_TYPE_LABELS } from '@/lib/questions/types';
import type { QuestionAnswer, QuestionType } from '@/lib/questions/types';

type WrongItem = {
  id: number;
  questionId: number;
  documentId: number;
  wrongCount: number;
  lastAnswer: QuestionAnswer;
  lastWrongAt: string;
  stem: string;
  type: QuestionType;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  filename: string;
};

type Props = {
  items: WrongItem[];
};

export function ReviewList({ items }: Props) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(id: number) {
    setBusyId(id);
    setError(null);

    try {
      const response = await fetch(`/api/wrong-answers/${id}`, { method: 'DELETE' });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `操作失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div aria-live="polite" className="mt-4 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-body text-red-800">
            {error}
          </p>
        ) : null}
      </div>

      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <li key={item.id} className="rounded-card border border-slate-200 bg-surface p-5 shadow-card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-meta text-sky-800">
                  {QUESTION_TYPE_LABELS[item.type]}
                </span>
                <span className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-meta text-red-700">
                  错 {item.wrongCount} 次
                </span>
              </div>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-meta app-muted">
                {item.location}
              </span>
            </div>

            <p className="mt-2 text-body font-medium leading-6 text-ink">
              <LatexText text={item.stem} />
            </p>

            {item.options ? (
              <ul className="mt-2 space-y-1 text-body text-slate-700">
                {item.options.map((option, index) => (
                  <li key={`${item.id}-${index}`}>
                    {String.fromCharCode(65 + index)}. <LatexText text={option} />
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mt-2 space-y-1 text-body">
              <p className="app-muted">
                <span className="font-medium text-slate-800">你的答案：</span>
                <LatexText
                  text={formatAnswer({ type: item.type, options: item.options, answer: item.lastAnswer })}
                />
              </p>
              <p className="text-slate-700">
                <span className="font-medium text-ink">正确答案：</span>
                <LatexText text={formatAnswer({ type: item.type, options: item.options, answer: item.answer })} />
              </p>
              {item.explanation ? (
                <p className="app-muted">
                  <span className="font-medium text-slate-800">解析：</span>
                  <LatexText text={item.explanation} />
                </p>
              ) : null}
            </div>

            <p className="mt-2 text-meta text-slate-500">
              {item.filename} · 最近答错：{new Date(item.lastWrongAt).toLocaleString('zh-CN')}
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                href={`/documents/${item.documentId}/practice`}
                className="inline-flex h-8 items-center rounded-md border border-slate-300 px-3 text-meta text-slate-700 hover:bg-slate-50"
              >
                去刷题
              </Link>
              <button
                type="button"
                disabled={busyId === item.id}
                onClick={() => {
                  if (window.confirm('从错题本移除该题？作答历史仍保留。')) {
                    void remove(item.id);
                  }
                }}
                className="inline-flex h-8 items-center rounded-md border border-red-200 px-3 text-meta text-red-700 hover:bg-red-50 disabled:opacity-60"
              >
                移出错题本
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
