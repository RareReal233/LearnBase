'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/badge';
import type {
  DrawNotePayload,
  HighlightNotePayload,
  ReaderNote,
  ReaderNoteGroup,
  ReaderNoteKind,
  TextNotePayload,
} from '@/lib/reader-notes/repository';

const KIND_LABELS: Record<ReaderNoteKind, string> = {
  text: '文字便签',
  highlight: '划选高亮',
  draw: '手写记录',
};

const KIND_TONES: Record<ReaderNoteKind, 'neutral' | 'warning' | 'accent'> = {
  text: 'neutral',
  highlight: 'warning',
  draw: 'accent',
};

const KIND_STRIPES: Record<ReaderNoteKind, string> = {
  text: 'border-l-brand/50',
  highlight: 'border-l-warning/60',
  draw: 'border-l-accent/60',
};

const KIND_FILTERS: Array<'all' | ReaderNoteKind> = ['all', 'text', 'highlight', 'draw'];

function noteSummary(note: ReaderNote): string {
  if (note.kind === 'highlight') {
    const payload = note.payload as HighlightNotePayload;
    return `「${payload.quote}」`;
  }
  if (note.kind === 'draw') {
    const payload = note.payload as DrawNotePayload;
    return `手写记录（${payload.strokes.length} 笔）`;
  }
  const payload = note.payload as TextNotePayload;
  return payload.text;
}

function unitLabel(group: ReaderNoteGroup, page: number): string {
  return group.unitKind === 'slide' ? `slide ${page}` : `第 ${page} 页`;
}

export function NotesView({ initial }: { initial: ReaderNoteGroup[] }) {
  const [groups, setGroups] = useState(initial);
  const [documentFilter, setDocumentFilter] = useState<'all' | number>('all');
  const [kindFilter, setKindFilter] = useState<'all' | ReaderNoteKind>('all');
  const [confirmNote, setConfirmNote] = useState<{ groupId: number; note: ReaderNote } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const total = groups.reduce((sum, group) => sum + group.notes.length, 0);

  const visibleGroups = useMemo(
    () =>
      groups
        .filter((group) => documentFilter === 'all' || group.documentId === documentFilter)
        .map((group) => ({
          ...group,
          notes: group.notes.filter((note) => kindFilter === 'all' || note.kind === kindFilter),
        }))
        .filter((group) => group.notes.length > 0),
    [groups, documentFilter, kindFilter],
  );

  const visibleTotal = visibleGroups.reduce((sum, group) => sum + group.notes.length, 0);

  async function removeNote(groupId: number, note: ReaderNote) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/documents/${groupId}/notes`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ noteId: note.id }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      setGroups((current) =>
        current
          .map((group) =>
            group.documentId === groupId
              ? { ...group, notes: group.notes.filter((item) => item.id !== note.id) }
              : group,
          )
          .filter((group) => group.notes.length > 0),
      );
      setConfirmNote(null);
      setNotice(`已删除${KIND_LABELS[note.kind]}，可在回收站「笔记」中恢复。`);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body app-muted">
          共 {total} 条笔记 · 当前筛选 {visibleTotal} 条
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-meta app-subtle">
            资料
            <select
              value={documentFilter === 'all' ? 'all' : String(documentFilter)}
              onChange={(event) => {
                const value = event.target.value;
                setDocumentFilter(value === 'all' ? 'all' : Number(value));
              }}
              className="control-md max-w-[16rem] rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="all">全部资料</option>
              {groups.map((group) => (
                <option key={group.documentId} value={group.documentId}>
                  {group.groupAlias || group.filename}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-1">
            {KIND_FILTERS.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={kindFilter === kind}
                onClick={() => setKindFilter(kind)}
                className={`app-btn control-sm rounded-full border ${
                  kindFilter === kind ? 'border-brand bg-brand text-brand-contrast' : 'app-btn-secondary'
                }`}
              >
                {kind === 'all' ? '全部类型' : KIND_LABELS[kind]}
              </button>
            ))}
          </div>
        </div>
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

      {total === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">还没有任何笔记</p>
          <p className="mt-1 text-body app-subtle">
            打开资料阅读器，在页边添加文字便签、划选正文保存高亮，或打开画板手写。
          </p>
          <Link href="/documents" className="app-btn app-btn-primary control-md mt-4 inline-flex">
            去资料库
          </Link>
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">没有匹配的笔记</p>
          <p className="mt-1 text-body app-subtle">切换资料或笔记类型试试。</p>
        </div>
      ) : (
        visibleGroups.map((group) => (
          <section key={group.documentId} className="mt-5" aria-label={`笔记-${group.filename}`}>
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="app-subheading break-all">{group.groupAlias || group.filename}</h2>
              {group.groupAlias ? <span className="text-meta app-subtle">{group.filename}</span> : null}
              <Badge tone="neutral">{group.notes.length} 条</Badge>
            </div>

            <ul className="mt-3 space-y-2">
              {group.notes.map((note) => (
                <li
                  key={note.id}
                  className={`flex flex-wrap items-start justify-between gap-3 rounded-card border border-line border-l-[3px] bg-surface px-4 py-3 ${KIND_STRIPES[note.kind]}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={KIND_TONES[note.kind]}>{KIND_LABELS[note.kind]}</Badge>
                      <span className="text-meta app-subtle">{unitLabel(group, note.page)}</span>
                    </div>
                    <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-body leading-6 text-ink">
                      {noteSummary(note)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Link
                      href={`/documents/${group.documentId}?page=${note.page}&note=${note.id}`}
                      className="app-link text-body"
                    >
                      打开定位
                    </Link>
                    <button
                      type="button"
                      onClick={() => setConfirmNote({ groupId: group.documentId, note })}
                      className="app-btn app-btn-danger control-sm"
                    >
                      删除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {confirmNote ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="app-pop w-full max-w-sm rounded-card border border-line bg-surface p-5 shadow-overlay">
            <h3 className="text-body font-semibold text-ink">确认删除</h3>
            <p className="mt-2 text-body app-muted">
              删除这条{KIND_LABELS[confirmNote.note.kind]}？删除后可在回收站「笔记」中恢复。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmNote(null)}
                className="app-btn app-btn-secondary control-md"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void removeNote(confirmNote.groupId, confirmNote.note)}
                className="app-btn app-btn-danger control-md"
              >
                {busy ? '删除中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
