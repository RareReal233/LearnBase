'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BATCH_SIZE } from '@/lib/extract/types';

type Props = {
  documentId: number;
  passageCount: number;
};

type BatchResponse = {
  ok?: boolean;
  extracted?: number;
  skipped?: number;
  error?: string;
};

export function ExtractPanel({ documentId, passageCount }: Props) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [summary, setSummary] = useState<{ extracted: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startBatch, setStartBatch] = useState(0);
  const [taskTotal, setTaskTotal] = useState<number | null>(null);
  const [hasResume, setHasResume] = useState(false);

  const totalBatches = taskTotal ?? Math.max(1, Math.ceil(passageCount / BATCH_SIZE));

  // 读取上次中断/失败的抽取任务，支持断点续跑。
  useEffect(() => {
    let active = true;

    fetch(`/api/documents/${documentId}/tasks?kind=extract`)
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

  async function handleExtract() {
    setRunning(true);
    setError(null);
    setSummary(null);

    let extracted = 0;
    let skipped = 0;

    try {
      for (let batch = startBatch; batch < totalBatches; batch += 1) {
        setProgress({ current: batch + 1, total: totalBatches });

        const response = await fetch(`/api/documents/${documentId}/extract`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ batchIndex: batch }),
        });
        const data = (await response.json().catch(() => null)) as BatchResponse | null;

        if (!response.ok || !data?.ok) {
          setError(data?.error ?? `第 ${batch + 1} 批抽取失败（HTTP ${response.status}）。`);
          break;
        }

        extracted += data.extracted ?? 0;
        skipped += data.skipped ?? 0;
      }
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setSummary({ extracted, skipped });
      setProgress(null);
      setRunning(false);
      setHasResume(false);
      setStartBatch(0);
      setTaskTotal(null);
      router.refresh();
    }
  }

  return (
    <section
      className="rounded-card border border-slate-200 bg-surface p-6 shadow-card"
      aria-labelledby={`extract-heading-${documentId}`}
    >
      <h2 id={`extract-heading-${documentId}`} className="text-base font-semibold">
        AI 抽取知识点
      </h2>
      <p className="mt-1 text-body app-muted">
        每批最多 {BATCH_SIZE} 段原文，结果以 draft 状态写入本机数据库，位置依据取自原文段落。
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleExtract}
          disabled={running || passageCount === 0}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-slate-900 px-5 text-body font-medium text-white transition-colors hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {running ? '抽取中…' : hasResume ? `继续抽取（第 ${startBatch + 1}/${totalBatches} 批）` : 'AI 抽取知识点'}
        </button>
        <p className="text-meta text-slate-500">
          抽取会把该文档文本发送到你配置的模型服务商。
        </p>
      </div>

      {passageCount === 0 ? (
        <p className="mt-3 text-body text-amber-800">该文档没有可抽取的原文段落。</p>
      ) : null}

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {progress ? (
          <p className="text-body app-muted">
            第 {progress.current}/{progress.total} 批…
          </p>
        ) : null}
        {summary ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-body text-slate-700">
            本次抽取完成：新增 {summary.extracted} 条，跳过 {summary.skipped} 条。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-body text-red-800">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
