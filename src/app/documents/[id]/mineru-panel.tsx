'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { MINERU_MAX_FILE_SIZE, MINERU_MAX_PAGES } from '@/lib/mineru/constants';

type Props = {
  documentId: number;
  enabled: boolean;
  hasToken: boolean;
  fileSize: number;
  pageCount: number | null;
};

type JobState = 'idle' | 'pending' | 'running' | 'converting' | 'done' | 'failed';

type StatusResponse = {
  ok?: boolean;
  state?: JobState;
  progress?: { extracted: number; total: number };
  error?: string;
  pages?: number;
  passages?: number;
  images?: number;
};

export function MineruPanel({ documentId, enabled, hasToken, fileSize, pageCount }: Props) {
  const router = useRouter();
  const [jobState, setJobState] = useState<JobState>('idle');
  const [progress, setProgress] = useState<{ extracted: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ pages: number; passages?: number; images?: number } | null>(null);

  const sizeMb = (fileSize / (1024 * 1024)).toFixed(1);

  const disabledReason = !enabled
    ? '云端解析未开启，请先到设置页开启并填写 Token'
    : !hasToken
      ? '未填写 MinerU Token，请先到设置页配置'
      : fileSize > MINERU_MAX_FILE_SIZE
        ? '文件超过 200MB 上限'
        : pageCount === null
          ? '无法读取原 PDF 页数'
          : pageCount > MINERU_MAX_PAGES
            ? `页数（${pageCount}）超过 600 页上限`
            : null;

  const running = jobState === 'pending' || jobState === 'running' || jobState === 'converting';

  // 页面加载时恢复已有任务状态（刷新不丢进度）。
  useEffect(() => {
    let active = true;

    fetch(`/api/documents/${documentId}/mineru/status`)
      .then((response) => response.json())
      .then((data: StatusResponse) => {
        if (!active || !data?.ok) return;
        if (data.state) setJobState(data.state);
        if (data.progress) setProgress(data.progress);
        if (data.error) setError(data.error);
        if (data.state === 'done') {
          setResult({ pages: data.progress?.total ?? data.pages ?? 0, passages: data.passages, images: data.images });
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [documentId]);

  // 每 5 秒轮询一次任务状态。
  useEffect(() => {
    if (!running) return;

    let cancelled = false;

    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/documents/${documentId}/mineru/status`);
        const data = (await response.json().catch(() => null)) as StatusResponse | null;
        if (cancelled || !data) return;

        if (data.progress) setProgress(data.progress);

        if (data.state === 'failed') {
          setJobState('failed');
          setError(data.error ?? 'MinerU 解析失败。');
          return;
        }

        if (data.state === 'done') {
          setJobState('done');
          setProgress({ extracted: data.progress?.total ?? 0, total: data.progress?.total ?? 0 });
          setResult({
            pages: data.progress?.total ?? data.pages ?? 0,
            passages: data.passages,
            images: data.images,
          });
          router.refresh();
          return;
        }

        if (data.state) setJobState(data.state);
      } catch {
        // 网络抖动时等待下一次轮询
      }
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running, documentId, router]);

  async function startExtraction() {
    setSubmitting(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch(`/api/documents/${documentId}/mineru/extract`, { method: 'POST' });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; pages?: number; error?: string } | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `提交失败（HTTP ${response.status}）。`);
        return;
      }

      setJobState('pending');
      setProgress({ extracted: 0, total: data.pages ?? pageCount ?? 0 });
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="app-card app-card-pad" aria-labelledby="mineru-panel-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="mineru-panel-heading" className="app-subheading">
          云端解析（MinerU）
        </h2>
        <span className="rounded border border-warning-line bg-warning-surface px-2 py-0.5 text-meta text-warning">
          仅原文
        </span>
      </div>

      <p className="mt-1 text-body app-muted">
        该 PDF 没有文本层。可上传至 MinerU 做 OCR 与版面还原，解析后按页落库并可继续抽取知识点。
      </p>

      <p className="mt-2 text-meta app-subtle">
        文件 {sizeMb} MB · 约 {pageCount ?? '—'} 页 · 上传地址 mineru.net（解析期间文件会离开本机）
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={startExtraction}
          disabled={Boolean(disabledReason) || submitting || running}
          className="inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? '提交中…' : running ? '解析中…' : '云端解析'}
        </button>
        {disabledReason ? <span className="text-meta text-warning">{disabledReason}</span> : null}
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {running && progress ? (
          <p className="text-body app-muted">
            第 {progress.extracted}/{progress.total} 页…
          </p>
        ) : null}
        {jobState === 'done' && result ? (
          <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
            云端解析完成：共 {result.pages} 页
            {typeof result.passages === 'number' ? `，${result.passages} 段文本` : ''}
            {typeof result.images === 'number' ? `，${result.images} 张插图` : ''}。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
