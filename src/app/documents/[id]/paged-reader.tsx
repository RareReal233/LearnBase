'use client';

import { useEffect, useMemo, useState } from 'react';
import { LatexText } from '@/components/latex-text';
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
  originalKind,
  originalUrl,
}: Props) {
  const [view, setView] = useState<'parsed' | 'original'>('parsed');
  const [unit, setUnit] = useState(1);
  const [inputValue, setInputValue] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const unitMap = useMemo(() => new Map(units.map((item) => [item.unit, item])), [units]);
  const current = unitMap.get(unit);
  const isPage = unitKind === 'page';
  const unitNoun = isPage ? '页' : 'slide';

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

          <article
            className="mt-3 rounded-control border border-line bg-canvas p-4"
            aria-label={isPage ? `第 ${unit} 页` : `slide ${unit}`}
          >
            <h3 className="text-meta app-subtle">{isPage ? `第 ${unit} 页` : `slide ${unit}`}</h3>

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
    </div>
  );
}
