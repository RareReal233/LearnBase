'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { resolveFocusOrdinal } from '@/lib/source-location';

type Passage = {
  ordinal: number;
  content: string;
  location: string;
};

type Props = {
  passages: Passage[];
  focus?: string;
};

const FLASH_MS = 1600;

function highlight(text: string, query: string): ReactNode {
  const keyword = query.trim();
  if (!keyword) return text;

  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));

  return parts.map((part, index) =>
    part.toLowerCase() === keyword.toLowerCase() ? (
      <mark key={index} className="rounded bg-warning-surface px-0.5 text-ink">
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

function makeSnippet(content: string, query: string): string {
  const keyword = query.trim();
  const index = content.toLowerCase().indexOf(keyword.toLowerCase());
  if (index < 0) return content.slice(0, 80).replace(/\n+/g, ' ');

  const start = Math.max(0, index - 30);
  const end = Math.min(content.length, index + keyword.length + 50);
  const text = content.slice(start, end).replace(/\n+/g, ' ');

  return `${start > 0 ? '…' : ''}${text}${end < content.length ? '…' : ''}`;
}

/** 原文阅读器：按 ordinal 展示全部段落，支持搜索、高亮与跳转定位。 */
export function PassageReader({ passages, focus }: Props) {
  const [query, setQuery] = useState('');
  const [flashOrdinal, setFlashOrdinal] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const filtered = useMemo(() => {
    const keyword = query.trim();
    if (!keyword) return passages;
    return passages.filter((passage) => passage.content.toLowerCase().includes(keyword.toLowerCase()));
  }, [passages, query]);

  function jumpTo(ordinal: number) {
    const element = document.getElementById(`passage-${ordinal}`);
    if (!element) return;

    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFlashOrdinal(ordinal);

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setFlashOrdinal(null), FLASH_MS);
  }

  // 支持从知识点/习题出处按钮跳转过来的 ?focus=slide-3 / page-2 / line-7 / para-5
  useEffect(() => {
    const ordinal = resolveFocusOrdinal(focus, passages);
    if (ordinal === null) return;

    const timer = setTimeout(() => jumpTo(ordinal), 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, passages]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (passages.length === 0) {
    return null;
  }

  return (
    <section className="app-card app-card-pad" aria-labelledby="reader-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="reader-heading" className="app-subheading">
          原文阅读
        </h2>
        <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
          共 {passages.length} 段
        </span>
      </div>

      <div className="mt-4">
        <label htmlFor="passage-search" className="block text-body font-medium text-ink">
          搜索原文
        </label>
        <input
          id="passage-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="输入关键词，即时过滤并高亮匹配段落"
          className="mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        />
      </div>

      {query.trim() ? (
        <div className="mt-3 rounded-control border border-line bg-canvas p-3">
          <p className="text-meta app-subtle">
            匹配 {filtered.length} / {passages.length} 段
          </p>

          {filtered.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {filtered.slice(0, 50).map((passage) => (
                <li key={passage.ordinal}>
                  <button
                    type="button"
                    onClick={() => jumpTo(passage.ordinal)}
                    className="flex w-full items-start gap-2 rounded-control px-2 py-1.5 text-left text-body text-muted hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    <span className="shrink-0 rounded border border-line bg-surface px-1.5 py-0.5 text-meta app-subtle">
                      {passage.location}
                    </span>
                    <span className="min-w-0">{makeSnippet(passage.content, query)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-body app-subtle">没有匹配的段落。</p>
          )}

          {filtered.length > 50 ? (
            <p className="mt-2 text-meta app-subtle">仅显示前 50 条结果，请细化关键词。</p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 space-y-2">
        {filtered.map((passage) => {
          const flashing = flashOrdinal === passage.ordinal;

          return (
            <article
              key={passage.ordinal}
              id={`passage-${passage.ordinal}`}
              className={`scroll-mt-6 rounded-control border px-4 py-3 transition-colors ${
                flashing ? 'border-warning-line bg-warning-surface' : 'border-line bg-canvas'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded border border-line bg-surface px-2 py-0.5 text-meta app-subtle">
                  {passage.location}
                </span>
                <span className="text-meta app-subtle">#{passage.ordinal + 1}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-body leading-6 text-ink">
                {highlight(passage.content, query)}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
