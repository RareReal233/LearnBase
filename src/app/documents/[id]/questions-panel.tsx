'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LatexText } from '@/components/latex-text';
import { BATCH_SIZE } from '@/lib/extract/types';
import { formatAnswer, QUESTION_TYPE_LABELS, type QuestionView } from '@/lib/questions/types';
import { locationToFocusToken } from '@/lib/source-location';

type Props = {
  documentId: number;
  publishedCount: number;
  questions: QuestionView[];
  /** false 时只保留生成入口，不渲染习题列表（详情页使用）。 */
  showList?: boolean;
};

type GenerateResponse = { ok?: boolean; generated?: number; skipped?: number; error?: string };
type ApiResponse = { ok?: boolean; error?: string };

export function QuestionsPanel({ documentId, publishedCount, questions, showList = true }: Props) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [summary, setSummary] = useState<{ generated: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [startBatch, setStartBatch] = useState(0);
  const [taskTotal, setTaskTotal] = useState<number | null>(null);
  const [hasResume, setHasResume] = useState(false);

  const totalBatches = taskTotal ?? Math.max(1, Math.ceil(publishedCount / BATCH_SIZE));
  const publishedQuestions = questions.filter((question) => question.status === 'published').length;
  const allSelected = questions.length > 0 && selected.length === questions.length;

  // 读取上次中断/失败的生成任务，支持断点续跑。
  useEffect(() => {
    let active = true;

    fetch(`/api/documents/${documentId}/tasks?kind=generate_questions`)
      .then((response) => response.json())
      .then((data: { ok?: boolean; task?: { status: string; nextBatch: number; totalBatches: number } }) => {
        if (!active || !data?.ok || !data.task) return;
        const task = data.task;
        if (task.status !== 'completed' && task.nextBatch < task.totalBatches) {
          setStartBatch(task.nextBatch);
          setTaskTotal(task.totalBatches);
          setHasResume(true);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [documentId]);

  function toggleSelection(id: number, checked: boolean) {
    setSelected((current) => (checked ? [...current, id] : current.filter((value) => value !== id)));
  }

  async function runBatch(action: 'publish' | 'draft' | 'delete') {
    if (selected.length === 0) return;
    if (action === 'delete' && !window.confirm(`删除选中的 ${selected.length} 道习题？`)) return;

    setBatchBusy(true);
    setError(null);

    try {
      const response = await fetch('/api/questions/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: selected, action }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `批量操作失败（HTTP ${response.status}）。`);
        return;
      }

      setSelected([]);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleGenerate() {
    setRunning(true);
    setError(null);
    setSummary(null);

    let generated = 0;
    let skipped = 0;

    try {
      for (let batch = startBatch; batch < totalBatches; batch += 1) {
        setProgress({ current: batch + 1, total: totalBatches });

        const response = await fetch(`/api/documents/${documentId}/questions/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ batchIndex: batch }),
        });
        const data = (await response.json().catch(() => null)) as GenerateResponse | null;

        if (!response.ok || !data?.ok) {
          setError(data?.error ?? `第 ${batch + 1} 批生成失败（HTTP ${response.status}）。`);
          break;
        }

        generated += data.generated ?? 0;
        skipped += data.skipped ?? 0;
      }
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setSummary({ generated, skipped });
      setProgress(null);
      setRunning(false);
      setHasResume(false);
      setStartBatch(0);
      setTaskTotal(null);
      router.refresh();
    }
  }

  async function send(id: number, method: 'PATCH' | 'DELETE', body?: unknown): Promise<void> {
    setBusyId(id);
    setError(null);

    try {
      const response = await fetch(`/api/questions/${id}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;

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
    <section aria-labelledby="questions-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="questions-heading" className="text-base font-semibold">
          {showList ? '习题审核' : '生成习题'}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-slate-200 bg-surface px-3 py-1 text-meta app-muted">
            共 {questions.length} 条 · 已发布 {publishedQuestions} 条
          </span>
          {!showList ? (
            <Link
              href={`/questions?document=${documentId}`}
              className="inline-flex h-8 items-center rounded-lg border border-slate-300 px-3 text-meta text-slate-700 hover:bg-slate-50"
            >
              习题库
            </Link>
          ) : null}
          {publishedQuestions > 0 ? (
            <Link
              href={`/documents/${documentId}/practice`}
              className="inline-flex h-8 items-center rounded-lg bg-slate-900 px-4 text-meta font-medium text-white hover:bg-slate-700"
            >
              开始刷题
            </Link>
          ) : null}
        </div>
      </div>

      <div className="mt-3 rounded-card border border-slate-200 bg-surface p-6 shadow-card">
        <p className="text-body app-muted">
          基于已发布知识点分批生成习题（每批最多 {BATCH_SIZE} 条），生成结果为草稿，审核通过后再发布。
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={running || publishedCount === 0}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-slate-900 px-5 text-body font-medium text-white transition-colors hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running ? '生成中…' : hasResume ? `继续生成（第 ${startBatch + 1}/${totalBatches} 批）` : 'AI 生成习题'}
          </button>
          <p className="text-meta text-slate-500">
            生成会把已发布知识点的内容发送到你配置的模型服务商。
          </p>
        </div>

        {publishedCount === 0 ? (
          <p className="mt-3 text-body text-amber-800">请先在上方发布至少一条知识点。</p>
        ) : null}

        <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
          {progress ? (
            <p className="text-body app-muted">
              第 {progress.current}/{progress.total} 批…
            </p>
          ) : null}
          {summary ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-body text-slate-700">
              本次生成完成：新增 {summary.generated} 条，跳过 {summary.skipped} 条。
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-body text-red-800">
              {error}
            </p>
          ) : null}
        </div>
      </div>

      {showList && questions.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-surface px-3 py-2 text-meta app-muted">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) =>
                setSelected(event.target.checked ? questions.map((question) => question.id) : [])
              }
            />
            全选
          </label>
          <span>已选 {selected.length} 条</span>
          <button
            type="button"
            disabled={selected.length === 0 || batchBusy}
            onClick={() => void runBatch('publish')}
            className="inline-flex h-7 items-center rounded-md border border-slate-300 px-2 text-meta text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            批量发布
          </button>
          <button
            type="button"
            disabled={selected.length === 0 || batchBusy}
            onClick={() => void runBatch('draft')}
            className="inline-flex h-7 items-center rounded-md border border-slate-300 px-2 text-meta text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            批量退回
          </button>
          <button
            type="button"
            disabled={selected.length === 0 || batchBusy}
            onClick={() => void runBatch('delete')}
            className="inline-flex h-7 items-center rounded-md border border-red-200 px-2 text-meta text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            批量删除
          </button>
        </div>
      ) : null}

      {showList ? questions.length === 0 ? (
        <div className="mt-3 rounded-card border border-dashed border-slate-300 bg-surface px-6 py-10 text-center">
          <p className="text-body font-medium text-slate-700">还没有习题</p>
          <p className="mt-1 text-body text-slate-500">发布知识点后点击「AI 生成习题」。</p>
        </div>
      ) : (
        <ul className="mt-3 space-y-3">
          {questions.map((question) => {
            const busy = busyId === question.id;
            const focusToken = locationToFocusToken(question.location);

            return (
              <li key={question.id} className="rounded-card border border-slate-200 bg-surface p-5 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selected.includes(question.id)}
                      onChange={(event) => toggleSelection(question.id, event.target.checked)}
                      aria-label={`选择习题 ${question.id}`}
                    />
                    <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-meta text-sky-800">
                      {QUESTION_TYPE_LABELS[question.type]}
                    </span>
                    <span
                      className={
                        question.status === 'published'
                          ? 'rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-meta text-emerald-800'
                          : 'rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-meta text-amber-800'
                      }
                    >
                      {question.status === 'published' ? '已发布' : '草稿'}
                    </span>
                  </div>
                  {focusToken ? (
                    <Link
                      href={`/documents/${documentId}?focus=${encodeURIComponent(focusToken)}`}
                      title="在原文中定位"
                      className="rounded-md border border-line-strong bg-surface px-2 py-0.5 text-meta text-muted underline decoration-line-strong underline-offset-2 hover:bg-canvas hover:text-ink"
                    >
                      {question.location}
                    </Link>
                  ) : (
                    <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-meta app-muted">
                      {question.location}
                    </span>
                  )}
                </div>

                <p className="mt-2 text-body font-medium leading-6 text-ink">
                  <LatexText text={question.stem} />
                </p>

                {question.options ? (
                  <ul className="mt-2 space-y-1 text-body text-slate-700">
                    {question.options.map((option, index) => (
                      <li key={`${question.id}-${index}`}>
                        {String.fromCharCode(65 + index)}. <LatexText text={option} />
                      </li>
                    ))}
                  </ul>
                ) : null}

                <p className="mt-2 text-body text-slate-700">
                  <span className="font-medium text-ink">答案：</span>
                  <LatexText text={formatAnswer(question)} />
                </p>
                {question.explanation ? (
                  <p className="mt-1 text-body app-muted">
                    <span className="font-medium text-slate-800">解析：</span>
                    <LatexText text={question.explanation} />
                  </p>
                ) : null}
                <p className="mt-2 text-meta text-slate-500">来源知识点：{question.kpTitle}</p>

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      send(question.id, 'PATCH', {
                        status: question.status === 'published' ? 'draft' : 'published',
                      })
                    }
                    className="inline-flex h-8 items-center rounded-md border border-slate-300 px-3 text-meta text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {question.status === 'published' ? '退回草稿' : '发布'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm('删除该习题？')) {
                        void send(question.id, 'DELETE');
                      }
                    }}
                    className="inline-flex h-8 items-center rounded-md border border-red-200 px-3 text-meta text-red-700 hover:bg-red-50 disabled:opacity-60"
                  >
                    删除
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
