import type { Metadata } from 'next';
import Link from 'next/link';
import { LatexText } from '@/components/latex-text';
import {
  countResults,
  normalizeScope,
  searchLibrary,
  type KnowledgeHit,
  type PassageHit,
  type QuestionHit,
  type SearchScope,
} from '@/lib/search';
import { locationToFocusToken } from '@/lib/source-location';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '搜索',
};

const SNIPPET_RADIUS = 60;

function makeSnippet(text: string, query: string): string {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) {
    const head = text.slice(0, SNIPPET_RADIUS * 2).replace(/\s+/g, ' ');
    return text.length > SNIPPET_RADIUS * 2 ? `${head}…` : head;
  }

  const start = Math.max(0, index - SNIPPET_RADIUS);
  const end = Math.min(text.length, index + query.length + SNIPPET_RADIUS * 2);
  const body = text.slice(start, end).replace(/\s+/g, ' ');

  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

function sourceHref(documentId: number, location: string): string {
  const token = locationToFocusToken(location);
  return token
    ? `/documents/${documentId}?focus=${encodeURIComponent(token)}`
    : `/documents/${documentId}`;
}

function ScopeTab({
  active,
  href,
  label,
  count,
}: {
  active: boolean;
  href: string;
  label: string;
  count: number;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex h-8 items-center gap-1 rounded-control border px-3 text-meta transition-colors ${
        active
          ? 'border-brand bg-brand text-brand-contrast'
          : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
      }`}
    >
      {label}
      <span className={active ? 'text-brand-contrast/80' : 'app-subtle'}>{count}</span>
    </Link>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; scope?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const query = (rawQuery ?? '').trim();
  const scope = normalizeScope(params.scope);

  const results = query ? searchLibrary(query) : { passages: [], knowledge: [], questions: [] };
  const total = countResults(results);

  const baseHref = (nextScope: SearchScope) =>
    `/search?q=${encodeURIComponent(query)}&scope=${nextScope}`;

  const showPassages = scope === 'all' || scope === 'passages';
  const showKnowledge = scope === 'all' || scope === 'knowledge';
  const showQuestions = scope === 'all' || scope === 'questions';

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">搜索</h1>
        <p className="mt-1 text-body app-muted">
          在原文、知识点与题目中搜索同一关键词；原文结果可跳转到对应段落并高亮。
        </p>
      </header>

      <form action="/search" method="get" className="mt-5 rounded-card border border-line bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <label htmlFor="search-input" className="block text-body font-medium text-ink">
              关键词
            </label>
            <input
              id="search-input"
              name="q"
              type="search"
              defaultValue={query}
              placeholder="输入关键词，例如：傅里叶变换"
              className="mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </div>
          <div>
            <label htmlFor="search-scope" className="block text-body font-medium text-ink">
              范围
            </label>
            <select
              id="search-scope"
              name="scope"
              defaultValue={scope}
              className="mt-2 block h-10 rounded-control border border-line-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <option value="all">全部</option>
              <option value="passages">原文</option>
              <option value="knowledge">知识点</option>
              <option value="questions">题目</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              搜索
            </button>
          </div>
        </div>
      </form>

      {query ? (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <ScopeTab active={scope === 'all'} href={baseHref('all')} label="全部" count={total} />
            <ScopeTab
              active={scope === 'passages'}
              href={baseHref('passages')}
              label="原文"
              count={results.passages.length}
            />
            <ScopeTab
              active={scope === 'knowledge'}
              href={baseHref('knowledge')}
              label="知识点"
              count={results.knowledge.length}
            />
            <ScopeTab
              active={scope === 'questions'}
              href={baseHref('questions')}
              label="题目"
              count={results.questions.length}
            />
          </div>

          {total === 0 ? (
            <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
              <p className="text-body font-medium text-ink">没有匹配「{query}」的内容</p>
              <p className="mt-1 text-body app-subtle">换个关键词或切换范围试试。</p>
            </div>
          ) : null}

          {showPassages && results.passages.length > 0 ? (
            <section className="mt-6" aria-labelledby="search-passages">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="search-passages" className="app-subheading">
                  原文
                </h2>
                <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                  {results.passages.length} 条
                </span>
              </div>

              <ul className="mt-3 space-y-2">
                {results.passages.map((hit: PassageHit) => (
                  <li key={hit.id}>
                    <Link
                      href={`/documents/${hit.documentId}?focus=passage-${hit.ordinal}`}
                      className="app-card app-card-pad block transition-colors hover:border-line-strong hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
                        <span className="truncate">{hit.filename}</span>
                        <span className="rounded border border-line bg-canvas px-2 py-0.5">
                          {hit.location}
                        </span>
                      </div>
                      <p className="mt-2 text-body leading-6 text-ink">
                        <LatexText text={makeSnippet(hit.content, query)} highlight={query} />
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {showKnowledge && results.knowledge.length > 0 ? (
            <section className="mt-6" aria-labelledby="search-knowledge">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="search-knowledge" className="app-subheading">
                  知识点
                </h2>
                <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                  {results.knowledge.length} 条
                </span>
              </div>

              <ul className="mt-3 space-y-2">
                {results.knowledge.map((hit: KnowledgeHit) => (
                  <li key={hit.id}>
                    <Link
                      href={sourceHref(hit.documentId, hit.location)}
                      className="app-card app-card-pad block transition-colors hover:border-line-strong hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
                        <span className="truncate">{hit.filename}</span>
                        <span className="rounded border border-line bg-canvas px-2 py-0.5">
                          {hit.location}
                        </span>
                        <span>{hit.status === 'published' ? '已发布' : '草稿'}</span>
                      </div>
                      <p className="mt-2 text-body font-medium leading-6 text-ink">
                        <LatexText text={hit.title} highlight={query} />
                      </p>
                      <p className="mt-1 text-body leading-6 app-muted">
                        <LatexText text={makeSnippet(hit.content, query)} highlight={query} />
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {showQuestions && results.questions.length > 0 ? (
            <section className="mt-6" aria-labelledby="search-questions">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="search-questions" className="app-subheading">
                  题目
                </h2>
                <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                  {results.questions.length} 条
                </span>
              </div>

              <ul className="mt-3 space-y-2">
                {results.questions.map((hit: QuestionHit) => (
                  <li key={hit.id}>
                    <Link
                      href={sourceHref(hit.documentId, hit.location)}
                      className="app-card app-card-pad block transition-colors hover:border-line-strong hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
                        <span className="truncate">{hit.filename}</span>
                        <span className="rounded border border-line bg-canvas px-2 py-0.5">
                          {hit.location}
                        </span>
                        <span>{hit.status === 'published' ? '已发布' : '草稿'}</span>
                      </div>
                      <p className="mt-2 text-body leading-6 text-ink">
                        <LatexText text={makeSnippet(hit.stem, query)} highlight={query} />
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">输入关键词开始搜索</p>
          <p className="mt-1 text-body app-subtle">范围可选全部、原文、知识点或题目。</p>
        </div>
      )}
    </main>
  );
}
