'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LatexText } from '@/components/latex-text';
import type { GroupedSearchHit, SearchDocumentGroup, SearchScope } from '@/lib/search';
import { locationToFocusToken } from '@/lib/source-location';

const HISTORY_KEY = 'learnbase.search.history';
const HISTORY_LIMIT = 20;
const DEFAULT_VISIBLE = 3;

type Counts = { passages: number; knowledge: number; questions: number; total: number };

type Props = {
  initialQuery: string;
  initialScope: SearchScope;
  groups: SearchDocumentGroup[];
  counts: Counts;
};

function readHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}

function writeHistory(history: string[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    // localStorage 不可用时不影响搜索本身。
  }
}

function remember(history: string[], term: string): string[] {
  const value = term.trim();
  if (!value) return history;
  const lower = value.toLowerCase();
  return [value, ...history.filter((item) => item.toLowerCase() !== lower)].slice(0, HISTORY_LIMIT);
}

function makeSnippet(text: string, query: string): string {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) {
    const head = text.slice(0, 120).replace(/\s+/g, ' ');
    return text.length > 120 ? `${head}…` : head;
  }

  const start = Math.max(0, index - 60);
  const end = Math.min(text.length, index + query.length + 90);
  const body = text.slice(start, end).replace(/\s+/g, ' ');
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

function hitHref(hit: GroupedSearchHit): string {
  if (hit.kind === 'passage') {
    return `/documents/${hit.documentId}?focus=passage-${hit.ordinal ?? 0}`;
  }
  const token = locationToFocusToken(hit.location);
  return token
    ? `/documents/${hit.documentId}?focus=${encodeURIComponent(token)}`
    : `/documents/${hit.documentId}`;
}

const KIND_META: Record<GroupedSearchHit['kind'], { label: string; className: string }> = {
  passage: { label: '原文', className: 'border-line-strong bg-canvas text-muted' },
  knowledge: { label: '知识点', className: 'border-accent-line bg-accent-surface text-accent' },
  question: { label: '题目', className: 'border-success-line bg-success-surface text-success' },
};

export function SearchClient({ initialQuery, initialScope, groups, counts }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [history, setHistory] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<number[]>([]);
  const loadedRef = useRef(false);

  useEffect(() => {
    const stored = readHistory();
    const next = initialQuery ? remember(stored, initialQuery) : stored;
    setHistory(next);
    if (initialQuery) writeHistory(next);
    loadedRef.current = true;
    // 仅在首次挂载时读取 localStorage。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!initialQuery || !loadedRef.current) return;
    setHistory((current) => {
      const next = remember(current, initialQuery);
      writeHistory(next);
      return next;
    });
  }, [initialQuery]);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setExpanded([]);
  }, [initialQuery, initialScope]);

  function runSearch(nextQuery: string, nextScope: SearchScope = initialScope) {
    const value = nextQuery.trim();
    setQuery(value);
    if (value) {
      setHistory((current) => {
        const next = remember(current, value);
        writeHistory(next);
        return next;
      });
    }

    const params = new URLSearchParams();
    if (value) params.set('q', value);
    params.set('scope', nextScope);
    router.push(`/search?${params.toString()}`);
  }

  function removeHistory(term: string) {
    setHistory((current) => {
      const next = current.filter((item) => item.toLowerCase() !== term.toLowerCase());
      writeHistory(next);
      return next;
    });
  }

  function toggleExpanded(documentId: number) {
    setExpanded((current) =>
      current.includes(documentId)
        ? current.filter((value) => value !== documentId)
        : [...current, documentId],
    );
  }

  const scopeTabs: Array<{ key: SearchScope; label: string; count: number }> = [
    { key: 'all', label: '全部', count: counts.total },
    { key: 'passages', label: '原文', count: counts.passages },
    { key: 'knowledge', label: '知识点', count: counts.knowledge },
    { key: 'questions', label: '题目', count: counts.questions },
  ];

  const visibleTotal = groups.reduce((sum, group) => sum + group.hits.length, 0);

  return (
    <div>
      <section className="mt-5 app-card app-card-pad">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            runSearch(query);
          }}
        >
          <label htmlFor="search-input" className="block text-body font-medium text-ink">
            关键词
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="search-input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="输入关键词，例如：傅里叶变换"
              className="block h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
            <button
              type="submit"
              className="inline-flex h-10 shrink-0 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              搜索
            </button>
          </div>
        </form>

        {history.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-meta app-subtle">搜索历史</span>
            {history.map((term) => (
              <span
                key={term}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas py-0.5 pl-3 pr-1 text-meta text-muted"
              >
                <button
                  type="button"
                  onClick={() => {
                    setQuery(term);
                    runSearch(term);
                  }}
                  className="max-w-[12rem] truncate hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  title={term}
                >
                  {term}
                </button>
                <button
                  type="button"
                  aria-label={`删除历史 ${term}`}
                  onClick={() => removeHistory(term)}
                  className="grid h-5 w-5 place-items-center rounded-full text-subtle hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {initialQuery ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {scopeTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                aria-current={initialScope === tab.key ? 'page' : undefined}
                onClick={() => runSearch(query, tab.key)}
                className={`inline-flex h-8 items-center gap-1 rounded-control border px-3 text-meta transition-colors ${
                  initialScope === tab.key
                    ? 'border-brand bg-brand text-brand-contrast'
                    : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
                }`}
              >
                {tab.label}
                <span className={initialScope === tab.key ? 'text-brand-contrast/80' : 'app-subtle'}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {visibleTotal === 0 ? (
            <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
              <p className="text-body font-medium text-ink">没有匹配「{initialQuery}」的内容</p>
              <p className="mt-1 text-body app-subtle">换个关键词或切换范围试试。</p>
            </div>
          ) : (
            <div>
              <p className="mt-3 text-meta app-subtle">按资料分组 · 当前范围 {visibleTotal} 条</p>

              {groups.map((group) => {
                const isExpanded = expanded.includes(group.documentId);
                const visibleHits = isExpanded ? group.hits : group.hits.slice(0, DEFAULT_VISIBLE);
                const remaining = group.hits.length - DEFAULT_VISIBLE;

                return (
                  <section key={group.documentId} className="mt-6" aria-label={group.filename}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h2 className="app-subheading break-all">{group.filename}</h2>
                        <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                          {group.hits.length} 条
                        </span>
                      </div>
                      {group.hits.length > DEFAULT_VISIBLE ? (
                        <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
                          {!isExpanded ? <span>还有 {remaining} 条没显示</span> : null}
                          <button
                            type="button"
                            onClick={() => toggleExpanded(group.documentId)}
                            className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
                          >
                            {isExpanded ? '收起' : '展开全部'}
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <ul className="mt-3 space-y-2">
                      {visibleHits.map((hit) => {
                        const meta = KIND_META[hit.kind];

                        return (
                          <li key={hit.key}>
                            <Link
                              href={hitHref(hit)}
                              className="app-card app-card-pad block transition-colors hover:border-line-strong hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                            >
                              <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
                                <span className={`rounded border px-2 py-0.5 ${meta.className}`}>
                                  {meta.label}
                                </span>
                                <span className="rounded border border-line bg-canvas px-2 py-0.5">
                                  {hit.location}
                                </span>
                              </div>

                              {hit.title ? (
                                <p className="mt-2 text-body font-medium leading-6 text-ink">
                                  <LatexText text={hit.title} highlight={initialQuery} />
                                </p>
                              ) : null}

                              <p className="mt-1 text-body leading-6 text-ink">
                                <LatexText
                                  text={makeSnippet(hit.text, initialQuery)}
                                  highlight={initialQuery}
                                />
                              </p>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">输入关键词开始搜索</p>
          <p className="mt-1 text-body app-subtle">范围可选全部、原文、知识点或题目。</p>
        </div>
      )}
    </div>
  );
}
