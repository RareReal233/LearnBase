'use client';

import { useEffect, useMemo, useState } from 'react';
import { LatexText } from '@/components/latex-text';
import type { PagePreview } from '@/lib/preview';

const PAGE_STORAGE_PREFIX = 'learnbase.reader.page.';

type PassageRef = {
  ordinal: number;
  location: string;
};

type Props = {
  documentId: number;
  originalUrl: string;
  pages: PagePreview[];
  totalPages: number;
  passages: PassageRef[];
  focus?: string;
};

function pageFromLocation(location: string): number | null {
  const match = /^(?:page\s+(\d+)|第\s*(\d+)\s*页)$/i.exec(location.trim());
  if (!match) return null;
  const value = Number(match[1] ?? match[2]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** 把 URL focus（page-N / passage-N）解析成页码；非页码定位返回 null。 */
function resolveFocusPage(focus: string | undefined, passages: PassageRef[]): number | null {
  if (!focus) return null;

  const page = /^page-(\d+)$/.exec(focus);
  if (page) {
    const value = Number(page[1]);
    return Number.isInteger(value) && value > 0 ? value : null;
  }

  if (focus.startsWith('passage-')) {
    const ordinal = Number(focus.slice('passage-'.length));
    const passage = passages.find((item) => item.ordinal === ordinal);
    return passage ? pageFromLocation(passage.location) : null;
  }

  return null;
}

function readStoredPage(documentId: number): number | null {
  try {
    const raw = window.localStorage.getItem(`${PAGE_STORAGE_PREFIX}${documentId}`);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function storePage(documentId: number, page: number): void {
  try {
    window.localStorage.setItem(`${PAGE_STORAGE_PREFIX}${documentId}`, String(page));
  } catch {
    // localStorage 不可用时静默降级为不记忆进度。
  }
}

/**
 * 按页阅读器：一次只渲染当前页的正文与插图；
 * 页码进度按 documentId 记入 localStorage，?focus= 跳转优先。
 */
export function PagedReader({ documentId, originalUrl, pages, totalPages, passages, focus }: Props) {
  const [view, setView] = useState<'parsed' | 'original'>('parsed');
  const [page, setPage] = useState(1);
  const [inputValue, setInputValue] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const pageMap = useMemo(() => new Map(pages.map((item) => [item.page, item])), [pages]);
  const current = pageMap.get(page);

  // 初始页码：URL focus 优先，其次 localStorage，最后第 1 页。
  useEffect(() => {
    const focusPage = resolveFocusPage(focus, passages);
    const storedPage = focusPage === null ? readStoredPage(documentId) : null;
    const candidate = focusPage ?? storedPage ?? 1;
    const next = Math.min(Math.max(candidate, 1), Math.max(totalPages, 1));

    setPage(next);
    setInputValue(String(next));
    setError(null);
    setReady(true);
  }, [documentId, focus, passages, totalPages]);

  // 仅在初始化完成后写回，避免覆盖已保存进度。
  useEffect(() => {
    if (!ready) return;
    storePage(documentId, page);
  }, [documentId, page, ready]);

  useEffect(() => {
    setInputValue(String(page));
  }, [page]);

  function commitInput() {
    const value = Number(inputValue);
    if (!Number.isInteger(value) || value < 1 || value > totalPages) {
      setError(`页码需在 1-${totalPages} 之间，已保持在第 ${page} 页。`);
      setInputValue(String(page));
      return;
    }

    setError(null);
    setPage(value);
  }

  function goTo(next: number) {
    setError(null);
    setPage(Math.min(Math.max(next, 1), Math.max(totalPages, 1)));
  }

  const nav = () => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button
        type="button"
        onClick={() => goTo(page - 1)}
        disabled={page <= 1}
        className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        上一页
      </button>

      <label className="flex items-center gap-2 text-meta app-subtle">
        第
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
          className="h-8 w-14 rounded-control border border-line-strong bg-surface px-2 text-center text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        />
        / {totalPages} 页
      </label>

      <button
        type="button"
        onClick={() => goTo(page + 1)}
        disabled={page >= totalPages}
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
          解析件按页阅读；原件会同步到当前页（第 {page} 页）。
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

          <article className="mt-3 rounded-control border border-line bg-canvas p-4" aria-label={`第 ${page} 页`}>
            <h3 className="text-meta app-subtle">第 {page} 页</h3>

            {current?.text ? (
              <div className="mt-2 whitespace-pre-wrap text-body leading-6 text-ink">
                <LatexText text={current.text} />
              </div>
            ) : null}

            {current?.images.map((image) => (
              <figure key={image.name} className="mt-3">
                {/* 页内插图：随容器宽度自适应，按原图比例缩放，不放大超出原图。 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image.url}
                  alt={`第 ${page} 页插图`}
                  className="h-auto max-w-full rounded border border-line"
                />
              </figure>
            ))}

            {!current?.text && (current?.images.length ?? 0) === 0 ? (
              <p className="mt-2 text-body app-subtle">本页没有可展示的文字或插图。</p>
            ) : null}
          </article>

          <div className="mt-3">{nav()}</div>
        </div>
      ) : (
        <div className="mt-3">
          <iframe
            key={page}
            title="PDF 原件"
            src={`${originalUrl}#page=${page}`}
            className="h-[640px] w-full rounded-control border border-line bg-canvas"
          />
        </div>
      )}
    </div>
  );
}
