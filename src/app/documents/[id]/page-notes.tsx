'use client';

import { useMemo, useState } from 'react';
import type {
  DrawNotePayload,
  HighlightNotePayload,
  ReaderNote,
  TextNotePayload,
} from '@/lib/reader-notes/repository';
import { DrawPad, DrawPreview } from './draw-canvas';

type Props = {
  documentId: number;
  page: number;
  notes: ReaderNote[];
  onCreated: (note: ReaderNote) => void;
  onUpdated: (note: ReaderNote) => void;
  onDeleted: (noteId: number) => void;
};

const KIND_LABELS = {
  text: '文字便签',
  highlight: '划选高亮',
  draw: '手写记录',
} as const;

type ConfirmTarget = { noteId: number; label: string };

async function readJson(response: Response): Promise<{ ok?: boolean; note?: ReaderNote; error?: string } | null> {
  return (await response.json().catch(() => null)) as
    | { ok?: boolean; note?: ReaderNote; error?: string }
    | null;
}

/** 阅读器页边「本页笔记」面板：文字便签、划选高亮与手写记录。 */
export function PageNotes({ documentId, page, notes, onCreated, onUpdated, onDeleted }: Props) {
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [drawOpen, setDrawOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);

  const groups = useMemo(
    () => ({
      text: notes.filter((note) => note.kind === 'text'),
      highlight: notes.filter((note) => note.kind === 'highlight'),
      draw: notes.filter((note) => note.kind === 'draw'),
    }),
    [notes],
  );

  async function createNote(kind: ReaderNote['kind'], payload: unknown): Promise<ReaderNote | null> {
    const response = await fetch(`/api/documents/${documentId}/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ page, kind, payload }),
    });
    const data = await readJson(response);
    if (!response.ok || !data?.ok || !data.note) {
      setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
      return null;
    }
    onCreated(data.note);
    return data.note;
  }

  async function addText() {
    const text = draft.trim();
    if (!text) {
      setError('便签内容不能为空。');
      return;
    }
    setBusy('add-text');
    setError(null);
    setNotice(null);
    try {
      const note = await createNote('text', { text });
      if (note) {
        setDraft('');
        setNotice('已添加文字便签。');
      }
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit(note: ReaderNote) {
    const text = editingText.trim();
    if (!text) {
      setError('便签内容不能为空。');
      return;
    }
    setBusy(`edit-${note.id}`);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/documents/${documentId}/notes`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ noteId: note.id, payload: { text } }),
      });
      const data = await readJson(response);
      if (!response.ok || !data?.ok || !data.note) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }
      onUpdated(data.note);
      setEditingId(null);
      setEditingText('');
      setNotice('已更新便签。');
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(null);
    }
  }

  async function removeNote(noteId: number) {
    setBusy(`delete-${noteId}`);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/documents/${documentId}/notes`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ noteId }),
      });
      const data = await readJson(response);
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      onDeleted(noteId);
      setConfirmTarget(null);
      setNotice('已删除笔记，可在回收站恢复。');
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(null);
    }
  }

  async function saveDraw(strokes: DrawNotePayload['strokes']) {
    setBusy('draw');
    setError(null);
    setNotice(null);
    try {
      const note = await createNote('draw', { strokes });
      if (note) {
        setDrawOpen(false);
        setNotice('已保存手写记录。');
      }
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      className="mt-3 rounded-control border border-line bg-surface p-4"
      aria-label="本页笔记"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body font-semibold text-ink">本页笔记</h4>
        <span className="text-meta app-subtle">
          共 {notes.length} 条 · 文字 {groups.text.length} · 高亮 {groups.highlight.length} · 手写{' '}
          {groups.draw.length}
        </span>
      </div>

      <div aria-live="polite" className="mt-2 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-meta text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-meta text-success">
            {notice}
          </p>
        ) : null}
      </div>

      <div className="mt-3">
        <label htmlFor={`note-draft-${page}`} className="block text-meta font-medium text-ink">
          添加文字便签
        </label>
        <textarea
          id={`note-draft-${page}`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={2}
          placeholder="记录本页的理解、疑问或补充"
          className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        />
        <div className="mt-2 flex items-center justify-end">
          <button
            type="button"
            onClick={() => void addText()}
            disabled={busy !== null || !draft.trim()}
            className="app-btn app-btn-primary control-sm"
          >
            {busy === 'add-text' ? '添加中…' : '添加便签'}
          </button>
        </div>
      </div>

      {groups.text.length > 0 ? (
        <div className="mt-4">
          <h5 className="text-meta font-medium tracking-wide app-subtle uppercase">文字便签</h5>
          <ul className="mt-2 space-y-2">
            {groups.text.map((note) => {
              const payload = note.payload as TextNotePayload;
              const editing = editingId === note.id;
              return (
                <li
                  key={note.id}
                  id={`reader-note-card-${note.id}`}
                  className="scroll-mt-24 rounded-control border border-line bg-canvas px-3 py-2"
                >
                  {editing ? (
                    <>
                      <textarea
                        value={editingText}
                        onChange={(event) => setEditingText(event.target.value)}
                        rows={3}
                        className="block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      />
                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditingText('');
                          }}
                          className="app-btn app-btn-secondary control-sm"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveEdit(note)}
                          disabled={busy !== null}
                          className="app-btn app-btn-primary control-sm"
                        >
                          {busy === `edit-${note.id}` ? '保存中…' : '保存'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 whitespace-pre-wrap text-body leading-6 text-ink">{payload.text}</p>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(note.id);
                            setEditingText(payload.text);
                          }}
                          className="app-btn app-btn-secondary control-sm"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmTarget({ noteId: note.id, label: '文字便签' })}
                          className="app-btn app-btn-danger control-sm"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {groups.highlight.length > 0 ? (
        <div className="mt-4">
          <h5 className="text-meta font-medium tracking-wide app-subtle uppercase">划选高亮</h5>
          <ul className="mt-2 space-y-2">
            {groups.highlight.map((note) => {
              const payload = note.payload as HighlightNotePayload;
              return (
                <li
                  key={note.id}
                  id={`reader-note-card-${note.id}`}
                  className="scroll-mt-24 flex items-start justify-between gap-3 rounded-control border border-line bg-canvas px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-body leading-6 text-ink">
                      <mark className="rounded bg-warning-surface px-0.5 text-ink">{payload.quote}</mark>
                    </p>
                    <p className="mt-1 text-meta app-subtle">同页第 {payload.occurrence} 处命中</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmTarget({ noteId: note.id, label: '划选高亮' })}
                    className="app-btn app-btn-danger control-sm shrink-0"
                  >
                    删除
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-meta font-medium tracking-wide app-subtle uppercase">手写记录</h5>
          <button
            type="button"
            onClick={() => setDrawOpen((open) => !open)}
            className="app-btn app-btn-secondary control-sm"
          >
            {drawOpen ? '收起画板' : '手写'}
          </button>
        </div>

        {drawOpen ? (
          <DrawPad
            drawing={busy === 'draw'}
            onSave={(strokes) => void saveDraw(strokes)}
            onCancel={() => setDrawOpen(false)}
          />
        ) : null}

        {groups.draw.length > 0 ? (
          <ul className="mt-2 space-y-2">
            {groups.draw.map((note) => {
              const payload = note.payload as DrawNotePayload;
              return (
                <li
                  key={note.id}
                  id={`reader-note-card-${note.id}`}
                  className="scroll-mt-24 rounded-control border border-line bg-canvas px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-meta app-subtle">
                      {KIND_LABELS.draw} · {payload.strokes.length} 笔
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget({ noteId: note.id, label: '手写记录' })}
                      className="app-btn app-btn-danger control-sm"
                    >
                      删除
                    </button>
                  </div>
                  <DrawPreview strokes={payload.strokes} />
                </li>
              );
            })}
          </ul>
        ) : null}

        {groups.text.length === 0 && groups.highlight.length === 0 && groups.draw.length === 0 ? (
          <p className="mt-2 text-meta app-subtle">
            本页还没有笔记：可添加文字便签、划选正文保存高亮，或打开画板手写。
          </p>
        ) : null}
      </div>

      {confirmTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="app-pop w-full max-w-sm rounded-card border border-line bg-surface p-5 shadow-overlay">
            <h3 className="text-body font-semibold text-ink">确认删除</h3>
            <p className="mt-2 text-body app-muted">
              删除这条{confirmTarget.label}？删除后可在回收站「笔记」中恢复。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="app-btn app-btn-secondary control-md"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void removeNote(confirmTarget.noteId)}
                className="app-btn app-btn-danger control-md"
              >
                {busy === `delete-${confirmTarget.noteId}` ? '删除中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
