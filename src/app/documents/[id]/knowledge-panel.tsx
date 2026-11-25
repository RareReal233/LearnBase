'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

type KnowledgePointItem = {
  id: number;
  title: string;
  content: string;
  location: string;
  status: string;
  createdAt: string;
};

type Props = {
  points: KnowledgePointItem[];
};

type ApiResponse = { ok?: boolean; error?: string };

export function KnowledgePanel({ points }: Props) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const publishedCount = points.filter((point) => point.status === 'published').length;

  async function send(
    id: number,
    method: 'PATCH' | 'DELETE',
    body?: unknown,
  ): Promise<boolean> {
    setBusyId(id);
    setError(null);

    try {
      const response = await fetch(`/api/knowledge-points/${id}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `操作失败（HTTP ${response.status}）。`);
        return false;
      }

      router.refresh();
      return true;
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
      return false;
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(point: KnowledgePointItem) {
    setEditingId(point.id);
    setEditTitle(point.title);
    setEditContent(point.content);
    setError(null);
  }

  async function saveEdit(id: number) {
    const ok = await send(id, 'PATCH', { title: editTitle, content: editContent });
    if (ok) setEditingId(null);
  }

  return (
    <section aria-labelledby="kp-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="kp-heading" className="text-base font-semibold">
          知识点审核
        </h2>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600">
          共 {points.length} 条 · 已发布 {publishedCount} 条
        </span>
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        ) : null}
      </div>

      {points.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <p className="text-sm font-medium text-slate-700">还没有知识点</p>
          <p className="mt-1 text-sm text-slate-500">点击上方「AI 抽取知识点」，按原文分批生成草稿。</p>
        </div>
      ) : (
        <ul className="mt-3 space-y-3">
          {points.map((point) => {
            const editing = editingId === point.id;
            const busy = busyId === point.id;

            return (
              <li key={point.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                {editing ? (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor={`kp-title-${point.id}`} className="block text-xs font-medium text-slate-600">
                        标题
                      </label>
                      <input
                        id={`kp-title-${point.id}`}
                        value={editTitle}
                        onChange={(event) => setEditTitle(event.target.value)}
                        className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor={`kp-content-${point.id}`} className="block text-xs font-medium text-slate-600">
                        内容（≤300 字）
                      </label>
                      <textarea
                        id={`kp-content-${point.id}`}
                        rows={4}
                        maxLength={300}
                        value={editContent}
                        onChange={(event) => setEditContent(event.target.value)}
                        className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => saveEdit(point.id)}
                        className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-60"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-4 text-sm text-slate-700 hover:bg-slate-50"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{point.title}</h3>
                      <div className="flex items-center gap-2">
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600">
                          {point.location}
                        </span>
                        <span
                          className={
                            point.status === 'published'
                              ? 'rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800'
                              : 'rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs text-amber-800'
                          }
                        >
                          {point.status === 'published' ? '已发布' : '草稿'}
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-700">{point.content}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startEdit(point)}
                        className="inline-flex h-8 items-center rounded-md border border-slate-300 px-3 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          send(point.id, 'PATCH', {
                            status: point.status === 'published' ? 'draft' : 'published',
                          })
                        }
                        className="inline-flex h-8 items-center rounded-md border border-slate-300 px-3 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {point.status === 'published' ? '退回草稿' : '发布'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm('删除该知识点？关联习题会保留但失去知识点标题。')) {
                            void send(point.id, 'DELETE');
                          }
                        }}
                        className="inline-flex h-8 items-center rounded-md border border-red-200 px-3 text-xs text-red-700 hover:bg-red-50 disabled:opacity-60"
                      >
                        删除
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
