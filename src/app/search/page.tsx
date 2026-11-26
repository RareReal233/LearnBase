import type { Metadata } from 'next';
import { normalizeScope, searchGrouped, type GroupedSearchResults } from '@/lib/search';
import { SearchClient } from './search-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '搜索',
};

const EMPTY_RESULTS: GroupedSearchResults = {
  groups: [],
  counts: { passages: 0, knowledge: 0, questions: 0, total: 0 },
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; scope?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const query = (rawQuery ?? '').trim();
  const scope = normalizeScope(params.scope);

  const results = query ? searchGrouped(query, scope) : EMPTY_RESULTS;

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">搜索</h1>
        <p className="mt-1 text-body app-muted">
          在原文、知识点与题目中搜索；结果按资料分组，可逐组展开。
        </p>
      </header>

      <SearchClient
        initialQuery={query}
        initialScope={scope}
        groups={results.groups}
        counts={results.counts}
      />
    </main>
  );
}
