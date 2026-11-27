'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

type Counts = { knowledgePoints: number; questions: number; flashcards: number };
type Mode = 'document' | 'cascade';

export function DeleteDocumentButton({
  documentId,
  filename,
  redirectTo,
  className,
}: {
  documentId: number;
  filename: string;
  redirectTo?: string;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [mode, setMode] = useState<Mode>('document');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openDialog() {
    setOpen(true);
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/documents/${documentId}`);
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; counts?: Counts; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.counts) {
        setError(data?.error ?? '读取关联数量失败。');
        return;
      }
      setCounts(data.counts);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/documents/${documentId}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      setOpen(false);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void openDialog()}
        className={
          className ??
          'rounded-control border border-danger-line px-3 py-1 text-meta text-danger hover:bg-danger-surface'
        }
      >
        删除
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="w-full max-w-md rounded-card border border-line bg-surface p-5 shadow-card">
            <h3 className="text-body font-semibold text-ink">删除文档</h3>
            <p className="mt-1 break-all text-meta app-subtle">{filename}</p>

            {error ? <p className="mt-2 text-meta text-danger">{error}</p> : null}

            {counts ? (
              <div className="mt-3 rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted">
                关联内容：知识点 {counts.knowledgePoints} · 习题 {counts.questions} · 闪卡{' '}
                {counts.flashcards}
              </div>
            ) : (
              <p className="mt-3 text-meta app-subtle">正在读取关联数量…</p>
            )}

            <div className="mt-3 space-y-2">
              <label className="flex items-start gap-2 rounded-control border border-line px-3 py-2 text-body text-ink">
                <input
                  type="radio"
                  name={`delete-mode-${documentId}`}
                  checked={mode === 'document'}
                  onChange={() => setMode('document')}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">仅删除文档</span>
                  <span className="mt-0.5 block text-meta app-subtle">
                    知识点/习题/闪卡保留，来源处标注「文档已删除」，复习调度暂停。
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-control border border-line px-3 py-2 text-body text-ink">
                <input
                  type="radio"
                  name={`delete-mode-${documentId}`}
                  checked={mode === 'cascade'}
                  onChange={() => setMode('cascade')}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">一并删除关联内容</span>
                  <span className="mt-0.5 block text-meta app-subtle">
                    关联知识点/习题/闪卡一起进回收站，恢复文档时成批恢复。
                  </span>
                </span>
              </label>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy || !counts}
                onClick={() => void confirmDelete()}
                className="inline-flex h-9 items-center rounded-control border border-danger-line px-4 text-body font-medium text-danger hover:bg-danger-surface disabled:opacity-60"
              >
                {busy ? '处理中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
