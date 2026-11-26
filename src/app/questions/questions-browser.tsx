'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { LatexText } from '@/components/latex-text';
import { QuestionsPanel } from '@/app/documents/[id]/questions-panel';
import type { QuestionListItem } from '@/lib/questions/repository';
import {
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  type QuestionType,
} from '@/lib/questions/types';
import { locationToFocusToken } from '@/lib/source-location';

type Props = {
  questions: QuestionListItem[];
  documents: Array<{ id: number; filename: string }>;
  knowledgeCounts: Record<number, number>;
  initialDocument: string;
  initialType: string;
};

type ApiResponse = { ok?: boolean; error?: string };

function sourceHref(documentId: number, location: string): string {
  const token = locationToFocusToken(location);
  return token
    ? `/documents/${documentId}?focus=${encodeURIComponent(token)}`
    : `/documents/${documentId}`;
}

export function QuestionsBrowser({
  questions,
  documents,
  knowledgeCounts,
  initialDocument,
  initialType,
}: Props) {
  const router = useRouter();
  const [documentFilter, setDocumentFilter] = useState(initialDocument);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  const filtered = useMemo(
    () =>
      questions.filter((question) => {
        if (documentFilter !== 'all' && question.documentId !== Number(documentFilter)) return false;
        if (typeFilter !== 'all' && question.type !== typeFilter) return false;
        return true;
      }),
    [questions, documentFilter, typeFilter],
  );

  const visibleSelected = useMemo(
    () => filtered.filter((question) => selected.includes(question.id)).map((question) => question.id),
    [filtered, selected],
  );
  const allSelected = filtered.length > 0 && visibleSelected.length === filtered.length;

  const groups = useMemo(() => {
    const map = new Map<
      number,
      { documentId: number; filename: string; items: QuestionListItem[] }
    >();

    for (const question of filtered) {
      const group = map.get(question.documentId) ?? {
        documentId: question.documentId,
        filename: question.filename,
        items: [],
      };
      group.items.push(question);
      map.set(question.documentId, group);
    }

    return [...map.values()];
  }, [filtered]);

  async function mutate(
    id: number,
    method: 'PATCH' | 'DELETE',
    body?: unknown,
  ): Promise<void> {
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

  async function runBatch(action: 'publish' | 'draft' | 'delete'): Promise<void> {
    if (visibleSelected.length === 0) return;
    if (action === 'delete' && !window.confirm(`删除选中的 ${visibleSelected.length} 道习题？`)) {
      return;
    }

    setBatchBusy(true);
    setError(null);

    try {
      const response = await fetch('/api/questions/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: visibleSelected, action }),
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

  function toggleSelection(id: number, checked: boolean) {
    setSelected((current) => (checked ? [...current, id] : current.filter((value) => value !== id)));
  }

  const publishedCount = filtered.filter((question) => question.status === 'published').length;

  return (
    <div>
      <div className="mt-5 rounded-card border border-line bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="questions-document" className="block text-body font-medium text-ink">
              文档
            </label>
            <select
              id="questions-document"
              value={documentFilter}
              onChange={(event) => setDocumentFilter(event.target.value)}
              className="mt-2 block h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <option value="all">全部文档</option>
              {documents.map((document) => (
                <option key={document.id} value={String(document.id)}>
                  {document.filename}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="questions-type" className="block text-body font-medium text-ink">
              题型
            </label>
            <select
              id="questions-type"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              className="mt-2 block h-10 rounded-control border border-line-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <option value="all">全部题型</option>
              {QUESTION_TYPES.map((type: QuestionType) => (
                <option key={type} value={type}>
                  {QUESTION_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="mt-3 text-meta app-subtle">
          共 {filtered.length} 道 · 已发布 {publishedCount} 道
        </p>
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {filtered.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-control border border-line bg-surface px-3 py-2 text-meta app-muted">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) =>
                setSelected(event.target.checked ? filtered.map((question) => question.id) : [])
              }
            />
            全选
          </label>
          <span>已选 {visibleSelected.length} 道</span>
          <button
            type="button"
            disabled={visibleSelected.length === 0 || batchBusy}
            onClick={() => void runBatch('publish')}
            className="inline-flex h-7 items-center rounded-control border border-line-strong px-2 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-50"
          >
            批量发布
          </button>
          <button
            type="button"
            disabled={visibleSelected.length === 0 || batchBusy}
            onClick={() => void runBatch('draft')}
            className="inline-flex h-7 items-center rounded-control border border-line-strong px-2 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-50"
          >
            批量退回
          </button>
          <button
            type="button"
            disabled={visibleSelected.length === 0 || batchBusy}
            onClick={() => void runBatch('delete')}
            className="inline-flex h-7 items-center rounded-control border border-danger-line px-2 text-meta text-danger hover:bg-danger-surface disabled:opacity-50"
          >
            批量删除
          </button>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">没有匹配的习题</p>
          <p className="mt-1 text-body app-subtle">换个文档或题型筛选，或先在文档页生成习题。</p>
        </div>
      ) : (
        groups.map((group) => {
          const groupPublished = group.items.filter((item) => item.status === 'published').length;

          return (
            <section key={group.documentId} className="mt-6" aria-label={group.filename}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="app-subheading break-all">{group.filename}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                    {group.items.length} 道 · 已发布 {groupPublished} 道
                  </span>
                  <Link
                    href={`/documents/${group.documentId}/practice`}
                    className="inline-flex h-8 items-center rounded-control bg-brand px-3 text-meta font-medium text-brand-contrast hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    进入答题
                  </Link>
                </div>
              </div>

              <div className="mt-3">
                <QuestionsPanel
                  documentId={group.documentId}
                  publishedCount={knowledgeCounts[group.documentId] ?? 0}
                  questions={group.items}
                  showList={false}
                />
              </div>

              <ul className="mt-3 space-y-2">
                {group.items.map((question) => {
                  const busy = busyId === question.id;

                  return (
                    <li key={question.id} className="app-card app-card-pad">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selected.includes(question.id)}
                            onChange={(event) => toggleSelection(question.id, event.target.checked)}
                            aria-label={`选择习题 ${question.id}`}
                          />
                          <span className="rounded border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent">
                            {QUESTION_TYPE_LABELS[question.type]}
                          </span>
                          <span
                            className={
                              question.status === 'published'
                                ? 'rounded border border-success-line bg-success-surface px-2 py-0.5 text-meta text-success'
                                : 'rounded border border-warning-line bg-warning-surface px-2 py-0.5 text-meta text-warning'
                            }
                          >
                            {question.status === 'published' ? '已发布' : '草稿'}
                          </span>
                        </div>
                        <Link
                          href={sourceHref(question.documentId, question.location)}
                          title="在原文中定位"
                          className="rounded border border-line-strong bg-surface px-2 py-0.5 text-meta text-muted underline decoration-line-strong underline-offset-2 hover:bg-canvas hover:text-ink"
                        >
                          {question.location}
                        </Link>
                      </div>

                      <p className="mt-2 text-body leading-6 text-ink">
                        <LatexText text={question.stem} />
                      </p>

                      <p className="mt-1 text-meta app-subtle">来源知识点：{question.kpTitle}</p>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void mutate(question.id, 'PATCH', {
                              status: question.status === 'published' ? 'draft' : 'published',
                            })
                          }
                          className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
                        >
                          {question.status === 'published' ? '退回草稿' : '发布'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm('删除该习题？')) {
                              void mutate(question.id, 'DELETE');
                            }
                          }}
                          className="inline-flex h-8 items-center rounded-control border border-danger-line px-3 text-meta text-danger hover:bg-danger-surface disabled:opacity-60"
                        >
                          删除
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
