'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/badge';
import { LatexText } from '@/components/latex-text';
import { TagEditor } from '@/components/tag-controls';
import { locationToFocusToken } from '@/lib/source-location';
import type { ItemTag } from '@/lib/tags/constants';

type KnowledgePointItem = {
  id: number;
  title: string;
  content: string;
  location: string;
  status: string;
  createdAt: string;
};

type Props = {
  documentId: number;
  points: KnowledgePointItem[];
  generatedFlashcardIds?: number[];
  tagsByItem?: Record<number, ItemTag[]>;
  onTagsChange?: (itemId: number, tags: ItemTag[]) => void;
};

type ApiResponse = { ok?: boolean; error?: string };

export function KnowledgePanel({
  documentId,
  points,
  generatedFlashcardIds = [],
  tagsByItem = {},
  onTagsChange,
}: Props) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [flashcardBusyId, setFlashcardBusyId] = useState<number | null>(null);

  const publishedCount = points.filter((point) => point.status === 'published').length;
  const allSelected = points.length > 0 && selected.length === points.length;

  function toggleSelection(id: number, checked: boolean) {
    setSelected((current) => (checked ? [...current, id] : current.filter((value) => value !== id)));
  }

  async function runBatch(action: 'publish' | 'draft' | 'delete') {
    if (selected.length === 0) return;
    if (action === 'delete' && !window.confirm(`删除选中的 ${selected.length} 条知识点？`)) return;

    setBatchBusy(true);
    setError(null);

    try {
      const response = await fetch('/api/knowledge-points/batch', {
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

  async function send(
    id: number,
    method: 'PATCH' | 'DELETE',
    body?: unknown,
  ): Promise<boolean> {
    setBusyId(id);
    setError(null);
    setNotice(null);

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

  async function generateFlashcard(point: KnowledgePointItem) {
    setFlashcardBusyId(point.id);
    setError(null);

    try {
      const response = await fetch('/api/flashcards/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: 'knowledge', knowledgePointId: point.id }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `生成闪卡失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setFlashcardBusyId(null);
    }
  }

  function startEdit(point: KnowledgePointItem) {
    setEditingId(point.id);
    setEditTitle(point.title);
    setEditContent(point.content);
    setError(null);
    setNotice(null);
  }

  async function saveEdit(point: KnowledgePointItem) {
    const ok = await send(point.id, 'PATCH', { title: editTitle, content: editContent });
    if (!ok) return;
    setEditingId(null);
    if (point.status === 'published') {
      setNotice('已保存并退回草稿；重新发布后才会用于生成习题。');
    }
  }

  return (
    <section aria-labelledby={`kp-heading-${documentId}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`kp-heading-${documentId}`} className="app-subheading-sm">
          知识点审核
        </h2>
        <Badge tone="neutral">共 {points.length} 条 · 已发布 {publishedCount} 条</Badge>
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
            {notice}
          </p>
        ) : null}
      </div>

      {points.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) =>
                setSelected(event.target.checked ? points.map((point) => point.id) : [])
              }
            />
            全选
          </label>
          <span>已选 {selected.length} 条</span>
          <button
            type="button"
            disabled={selected.length === 0 || batchBusy}
            onClick={() => void runBatch('publish')}
            className="app-btn app-btn-secondary control-sm px-2"
          >
            批量发布
          </button>
          <button
            type="button"
            disabled={selected.length === 0 || batchBusy}
            onClick={() => void runBatch('draft')}
            className="app-btn app-btn-secondary control-sm px-2"
          >
            批量退回
          </button>
          <button
            type="button"
            disabled={selected.length === 0 || batchBusy}
            onClick={() => void runBatch('delete')}
            className="app-btn app-btn-danger control-sm px-2"
          >
            批量删除
          </button>
        </div>
      ) : null}

      {points.length === 0 ? (
        <div className="mt-3 rounded-card border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
          <p className="text-body font-medium text-ink">还没有知识点</p>
          <p className="mt-1 text-body app-subtle">点击上方「AI 抽取知识点」，按原文分批生成草稿。</p>
        </div>
      ) : (
        <ul className="mt-3 space-y-3">
          {points.map((point) => {
            const editing = editingId === point.id;
            const busy = busyId === point.id;
            const flashcardGenerated = generatedFlashcardIds.includes(point.id);
            const focusToken = locationToFocusToken(point.location);

            return (
              <li key={point.id} className="app-card app-card-pad">
                {editing ? (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor={`kp-title-${point.id}`} className="block text-meta font-medium app-muted">
                        标题
                      </label>
                      <input
                        id={`kp-title-${point.id}`}
                        value={editTitle}
                        onChange={(event) => setEditTitle(event.target.value)}
                        className="control-lg mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor={`kp-content-${point.id}`} className="block text-meta font-medium app-muted">
                        内容（≤300 字）
                      </label>
                      <textarea
                        id={`kp-content-${point.id}`}
                        rows={4}
                        maxLength={300}
                        value={editContent}
                        onChange={(event) => setEditContent(event.target.value)}
                        className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void saveEdit(point)}
                        className="app-btn app-btn-primary control-md"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="app-btn app-btn-secondary control-md"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={selected.includes(point.id)}
                          onChange={(event) => toggleSelection(point.id, event.target.checked)}
                          aria-label={`选择知识点 ${point.title}`}
                          className="mt-1"
                        />
                        <h3 className="text-body font-semibold text-ink">
                          <LatexText text={point.title} />
                        </h3>
                      </div>
                      <div className="flex items-center gap-2">
                        {focusToken ? (
                          <AppLink
                            href={`/documents/${documentId}?focus=${encodeURIComponent(focusToken)}`}
                            title="在原文中定位"
                            className="app-badge border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink"
                          >
                            {point.location}
                          </AppLink>
                        ) : (
                          <Badge tone="neutral">{point.location}</Badge>
                        )}
                        <Badge tone={point.status === 'published' ? 'success' : 'warning'}>
                          {point.status === 'published' ? '已发布' : '草稿'}
                        </Badge>
                        <TagEditor
                          itemType="knowledge_point"
                          itemId={point.id}
                          tags={tagsByItem[point.id] ?? []}
                          onChange={(tags) => onTagsChange?.(point.id, tags)}
                        />
                      </div>
                    </div>
                    <p className="mt-2 text-body leading-6 text-muted">
                      <LatexText text={point.content} />
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy || flashcardGenerated || flashcardBusyId === point.id}
                        onClick={() => void generateFlashcard(point)}
                        className="app-btn app-btn-secondary control-sm"
                      >
                        {flashcardGenerated
                          ? '已生成闪卡'
                          : flashcardBusyId === point.id
                            ? '生成中…'
                            : '生成闪卡'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startEdit(point)}
                        className="app-btn app-btn-secondary control-sm"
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
                        className="app-btn app-btn-secondary control-sm"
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
                        className="app-btn app-btn-danger control-sm"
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
