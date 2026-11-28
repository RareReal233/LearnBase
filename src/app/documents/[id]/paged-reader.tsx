'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { LatexText } from '@/components/latex-text';
import type { HighlightNotePayload, ReaderNote } from '@/lib/reader-notes/repository';
import { PageNotes } from './page-notes';
import { PptxPreview } from './pptx-preview';

const PAGE_STORAGE_PREFIX = 'learnbase.reader.page.';

export type ReaderUnit = {
  unit: number;
  text: string;
  images: Array<{ name: string; url: string }>;
};

type PassageRef = {
  ordinal: number;
  location: string;
};

type Props = {
  documentId: number;
  units: ReaderUnit[];
  totalUnits: number;
  /** 分页单位：PDF 为 page，PPTX 为 slide。 */
  unitKind: 'page' | 'slide';
  passages: PassageRef[];
  focus?: string;
  /** 从笔记汇总页跳转过来时要定位的笔记 ID。 */
  noteFocus?: number;
  /** 原件渲染方式：PDF 用 iframe，PPTX 用 pptx-wasm。 */
  originalKind: 'pdf' | 'pptx';
  originalUrl: string;
};

function pageFromLocation(location: string): number | null {
  const match = /^(?:page\s+(\d+)|第\s*(\d+)\s*页)$/i.exec(location.trim());
  if (!match) return null;
  const value = Number(match[1] ?? match[2]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function slideFromLocation(location: string): number | null {
  const match = /^slide\s+(\d+)$/i.exec(location.trim());
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** 把 URL focus（page-N / slide-N / passage-N）解析成当前阅读器使用的序号。 */
function resolveFocusUnit(
  focus: string | undefined,
  passages: PassageRef[],
  unitKind: 'page' | 'slide',
): number | null {
  if (!focus) return null;

  const direct = new RegExp(`^${unitKind}-(\\d+)$`).exec(focus);
  if (direct) {
    const value = Number(direct[1]);
    return Number.isInteger(value) && value > 0 ? value : null;
  }

  if (focus.startsWith('passage-')) {
    const ordinal = Number(focus.slice('passage-'.length));
    const passage = passages.find((item) => item.ordinal === ordinal);
    if (!passage) return null;
    return unitKind === 'page' ? pageFromLocation(passage.location) : slideFromLocation(passage.location);
  }

  return null;
}

function readStoredUnit(documentId: number): number | null {
  try {
    const raw = window.localStorage.getItem(`${PAGE_STORAGE_PREFIX}${documentId}`);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function storeUnit(documentId: number, unit: number): void {
  try {
    window.localStorage.setItem(`${PAGE_STORAGE_PREFIX}${documentId}`, String(unit));
  } catch {
    // localStorage 不可用时静默降级为不记忆进度。
  }
}

/** 在当前页原文里定位引文的第 occurrence 次出现；找不到返回 null（存而不高亮）。 */
function locateOccurrence(
  text: string,
  quote: string,
  occurrence: number,
): { start: number; end: number } | null {
  if (!quote) return null;
  let from = 0;
  let index = -1;
  for (let count = 0; count < occurrence; count += 1) {
    index = text.indexOf(quote, from);
    if (index < 0) return null;
    from = index + quote.length;
  }
  return { start: index, end: index + quote.length };
}

type HighlightRange = { noteId: number; start: number; end: number };

/** 把本页全部高亮笔记换算成互不重叠的字符区间，重叠部分只保留先出现的一条。 */
function buildHighlightRanges(text: string, notes: ReaderNote[]): HighlightRange[] {
  const ranges: HighlightRange[] = [];
  for (const note of notes) {
    if (note.kind !== 'highlight') continue;
    const payload = note.payload as HighlightNotePayload;
    const located = locateOccurrence(text, payload.quote, payload.occurrence);
    if (located) ranges.push({ noteId: note.id, ...located });
  }

  ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  const result: HighlightRange[] = [];
  let lastEnd = -1;
  for (const range of ranges) {
    if (range.start < lastEnd) continue;
    result.push(range);
    lastEnd = range.end;
  }
  return result;
}

/** 选区在当前页文本中的字符偏移（best-effort：公式渲染后的 DOM 与原文可能不完全一致）。 */
function selectionOffset(container: HTMLElement, range: Range): number {
  if (!container.contains(range.startContainer)) return -1;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let total = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node === range.startContainer) return total + range.startOffset;
    total += node.textContent?.length ?? 0;
  }
  return -1;
}

type SelectionDraft = {
  quote: string;
  occurrence: number;
  x: number;
  y: number;
};

/**
 * 按页阅读器（PDF / PPTX 共用）：一次只渲染当前页；
 * 进度按 documentId 记入 localStorage，?focus= 跳转优先。
 */
export function PagedReader({
  documentId,
  units,
  totalUnits,
  unitKind,
  passages,
  focus,
  noteFocus,
  originalKind,
  originalUrl,
}: Props) {
  const [view, setView] = useState<'parsed' | 'original'>('parsed');
  const [unit, setUnit] = useState(1);
  const [inputValue, setInputValue] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [notes, setNotes] = useState<ReaderNote[]>([]);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(null);
  const [savingHighlight, setSavingHighlight] = useState(false);
  const [focusedNoteId, setFocusedNoteId] = useState<number | null>(null);

  const textRef = useRef<HTMLDivElement | null>(null);
  const focusHandledRef = useRef<number | null>(null);

  const unitMap = useMemo(() => new Map(units.map((item) => [item.unit, item])), [units]);
  const current = unitMap.get(unit);
  const isPage = unitKind === 'page';
  const unitNoun = isPage ? '页' : 'slide';
  const pageNotes = useMemo(() => notes.filter((note) => note.page === unit), [notes, unit]);
  const highlightRanges = useMemo(
    () => (current?.text ? buildHighlightRanges(current.text, pageNotes) : []),
    [current, pageNotes],
  );

  // 初始页码：URL focus 优先，其次 localStorage，最后第 1 页。
  useEffect(() => {
    const focusUnit = resolveFocusUnit(focus, passages, unitKind);
    const storedUnit = focusUnit === null ? readStoredUnit(documentId) : null;
    const candidate = focusUnit ?? storedUnit ?? 1;
    const next = Math.min(Math.max(candidate, 1), Math.max(totalUnits, 1));

    setUnit(next);
    setInputValue(String(next));
    setError(null);
    setReady(true);
  }, [documentId, focus, passages, totalUnits, unitKind]);

  // 仅在初始化完成后写回，避免覆盖已保存进度。
  useEffect(() => {
    if (!ready) return;
    storeUnit(documentId, unit);
  }, [documentId, unit, ready]);

  // 载入本文档全部笔记（按页过滤由渲染前完成，翻页无需重复请求）。
  useEffect(() => {
    let cancelled = false;
    setNotes([]);
    setNotesError(null);
    fetch(`/api/documents/${documentId}/notes`)
      .then((response) => response.json())
      .then((data: { ok?: boolean; notes?: ReaderNote[]; error?: string } | null) => {
        if (cancelled) return;
        if (data?.ok && Array.isArray(data.notes)) {
          setNotes(data.notes);
        } else {
          setNotesError(data?.error ?? '笔记加载失败。');
        }
      })
      .catch(() => {
        if (!cancelled) setNotesError('笔记加载失败，请确认本地服务仍在运行。');
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  // 从笔记汇总页跳转过来：高亮定位到原文片段，文字/手写定位到页边笔记卡片。
  useEffect(() => {
    if (!noteFocus || focusHandledRef.current === noteFocus) return;
    const note = notes.find((item) => item.id === noteFocus);
    if (!note) return;
    focusHandledRef.current = noteFocus;

    if (note.kind === 'highlight') {
      setFocusedNoteId(note.id);
      const timer = setTimeout(() => {
        document.getElementById(`reader-note-${note.id}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 120);
      const clearTimer = setTimeout(() => setFocusedNoteId(null), 2400);
      return () => {
        clearTimeout(timer);
        clearTimeout(clearTimer);
      };
    }

    setNotesOpen(true);
    const timer = setTimeout(() => {
      document.getElementById(`reader-note-card-${note.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 160);
    return () => clearTimeout(timer);
  }, [noteFocus, notes]);

  useEffect(() => {
    setSelectionDraft(null);
  }, [unit]);

  useEffect(() => {
    setInputValue(String(unit));
  }, [unit]);

  function commitInput() {
    const value = Number(inputValue);
    if (!Number.isInteger(value) || value < 1 || value > totalUnits) {
      setError(`${isPage ? '页码' : 'slide 编号'}需在 1-${totalUnits} 之间，已保持在第 ${unit} ${unitNoun}。`);
      setInputValue(String(unit));
      return;
    }

    setError(null);
    setUnit(value);
  }

  function goTo(next: number) {
    setError(null);
    setUnit(Math.min(Math.max(next, 1), Math.max(totalUnits, 1)));
  }

  /** 划选正文后弹出「保存高亮」；按选区在原文中的位置计算第几处命中。 */
  function captureSelection() {
    if (view !== 'parsed' || !current?.text) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      setSelectionDraft(null);
      return;
    }

    let quote = selection.toString().trim();
    if (quote.length < 2) {
      setSelectionDraft(null);
      return;
    }
    quote = quote.slice(0, 500);

    const range = selection.getRangeAt(0);
    let occurrence = 1;
    const container = textRef.current;
    if (container) {
      const offset = selectionOffset(container, range);
      if (offset >= 0) {
        const before = current.text.slice(0, Math.min(offset, current.text.length));
        let count = 0;
        let from = 0;
        while (from <= before.length) {
          const hit = before.indexOf(quote, from);
          if (hit < 0) break;
          count += 1;
          from = hit + quote.length;
        }
        occurrence = count + 1;
      }
    }
    // 原文中匹配不到（公式渲染导致 DOM 差异）时仍保存，只是不高亮。
    if (current.text.indexOf(quote) < 0) occurrence = 1;

    const rect = range.getBoundingClientRect();
    setSelectionDraft({
      quote,
      occurrence: Math.min(200, Math.max(1, occurrence)),
      x: rect.left + rect.width / 2,
      y: rect.top,
    });
  }

  async function saveHighlight() {
    if (!selectionDraft) return;
    setSavingHighlight(true);
    setNotesError(null);
    try {
      const response = await fetch(`/api/documents/${documentId}/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          page: unit,
          kind: 'highlight',
          payload: { quote: selectionDraft.quote, occurrence: selectionDraft.occurrence },
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; note?: ReaderNote; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.note) {
        setNotesError(data?.error ?? `保存高亮失败（HTTP ${response.status}）。`);
        return;
      }
      setNotes((currentNotes) => [...currentNotes, data.note as ReaderNote]);
      setSelectionDraft(null);
      setNotesOpen(true);
      window.getSelection()?.removeAllRanges();
    } catch {
      setNotesError('保存高亮失败，请确认本地服务仍在运行。');
    } finally {
      setSavingHighlight(false);
    }
  }

  function cancelSelection() {
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
  }

  function renderPageText(text: string, ranges: HighlightRange[]): ReactNode {
    if (ranges.length === 0) return <LatexText text={text} />;

    const nodes: ReactNode[] = [];
    let cursor = 0;
    for (const range of ranges) {
      if (range.start > cursor) {
        nodes.push(<LatexText key={`plain-${cursor}`} text={text.slice(cursor, range.start)} />);
      }
      nodes.push(
        <mark
          key={`mark-${range.noteId}`}
          id={`reader-note-${range.noteId}`}
          className={`scroll-mt-24 rounded bg-warning-surface px-0.5 text-ink ${
            focusedNoteId === range.noteId ? 'outline outline-2 outline-offset-1 outline-brand' : ''
          }`}
        >
          {text.slice(range.start, range.end)}
        </mark>,
      );
      cursor = range.end;
    }
    if (cursor < text.length) {
      nodes.push(<LatexText key={`plain-${cursor}`} text={text.slice(cursor)} />);
    }
    return nodes;
  }

  const nav = () => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button
        type="button"
        onClick={() => goTo(unit - 1)}
        disabled={unit <= 1}
        className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        上一页
      </button>

      <label className="flex items-center gap-2 text-meta app-subtle">
        {isPage ? '第' : 'slide'}
        <input
          type="text"
          inputMode="numeric"
          value={inputValue}
          onChange={(event) => setInputValue(event.target.value)}
          onBlur={commitInput}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitInput();
            }
          }}
          aria-label="跳转页码"
          className="h-8 w-14 rounded-control border border-line-strong bg-surface px-2 text-center text-body tabular-nums text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        />
        {isPage ? `/ ${totalUnits} 页` : `/ ${totalUnits}`}
      </label>

      <button
        type="button"
        onClick={() => goTo(unit + 1)}
        disabled={unit >= totalUnits}
        className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        下一页
      </button>
    </div>
  );

  const tabClass = (active: boolean) =>
    `inline-flex h-8 items-center rounded-control border px-3 text-meta transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
      active
        ? 'border-brand bg-brand text-brand-contrast'
        : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
    }`;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="原文视图" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'parsed'}
            onClick={() => setView('parsed')}
            className={tabClass(view === 'parsed')}
          >
            解析件
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'original'}
            onClick={() => setView('original')}
            className={tabClass(view === 'original')}
          >
            查看原件
          </button>
        </div>
        <span className="text-meta app-subtle">
          解析件按{isPage ? '页' : ' slide'}阅读；原件会同步到当前{isPage ? '页' : ' slide'}（第 {unit} {unitNoun}）。
        </span>
      </div>

      {view === 'parsed' ? (
        <div className="mt-3">
          {nav()}

          {error ? (
            <p role="alert" className="mt-2 rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-meta text-warning">
              {error}
            </p>
          ) : null}

          {notesError ? (
            <p role="alert" className="mt-2 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-meta text-danger">
              {notesError}
            </p>
          ) : null}

          <article
            className="mt-3 rounded-control border border-line bg-canvas p-4"
            aria-label={isPage ? `第 ${unit} 页` : `slide ${unit}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-meta app-subtle">{isPage ? `第 ${unit} 页` : `slide ${unit}`}</h3>
              <button
                type="button"
                onClick={() => setNotesOpen((open) => !open)}
                aria-expanded={notesOpen}
                className="app-btn app-btn-secondary control-sm"
              >
                {notesOpen ? '收起本页笔记' : `本页笔记（${pageNotes.length}）`}
              </button>
            </div>

            {current?.text ? (
              <div
                ref={textRef}
                className="mt-2 whitespace-pre-wrap text-body leading-6 text-ink"
                onMouseDown={() => setSelectionDraft(null)}
                onMouseUp={captureSelection}
              >
                {renderPageText(current.text, highlightRanges)}
              </div>
            ) : null}

            {current?.images.map((image) => (
              <figure key={image.name} className="mt-3">
                {/* 页内插图：随容器宽度自适应，按原图比例缩放，不放大超出原图。 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image.url}
                  alt={`第 ${unit} 页插图`}
                  className="h-auto max-w-full rounded border border-line"
                />
              </figure>
            ))}

            {!current?.text && (current?.images.length ?? 0) === 0 ? (
              <p className="mt-2 text-body app-subtle">
                本{isPage ? '页' : ' slide'}没有可展示的内容。
              </p>
            ) : null}
          </article>

          {notesOpen ? (
            <PageNotes
              documentId={documentId}
              page={unit}
              notes={pageNotes}
              onCreated={(note) => setNotes((currentNotes) => [...currentNotes, note])}
              onUpdated={(note) =>
                setNotes((currentNotes) => currentNotes.map((item) => (item.id === note.id ? note : item)))
              }
              onDeleted={(noteId) =>
                setNotes((currentNotes) => currentNotes.filter((item) => item.id !== noteId))
              }
            />
          ) : null}

          <div className="mt-3">{nav()}</div>
        </div>
      ) : (
        <div className="mt-3">
          {originalKind === 'pdf' ? (
            <iframe
              key={unit}
              title="PDF 原件"
              src={`${originalUrl}#page=${unit}`}
              className="h-[640px] w-full rounded-control border border-line bg-canvas"
            />
          ) : (
            <PptxPreview src={originalUrl} slideIndex={unit - 1} />
          )}
        </div>
      )}

      {selectionDraft ? (
        <div
          className="fixed z-50 flex items-center gap-1 rounded-card border border-line bg-surface px-2 py-1.5 shadow-overlay"
          style={{
            left: selectionDraft.x,
            top: selectionDraft.y,
            transform: 'translate(-50%, -110%)',
          }}
          role="toolbar"
          aria-label="划选高亮操作"
        >
          <button
            type="button"
            onClick={() => void saveHighlight()}
            disabled={savingHighlight}
            className="app-btn app-btn-primary control-sm"
          >
            {savingHighlight ? '保存中…' : '保存高亮'}
          </button>
          <button
            type="button"
            onClick={cancelSelection}
            className="app-btn app-btn-secondary control-sm"
          >
            取消
          </button>
        </div>
      ) : null}
    </div>
  );
}
