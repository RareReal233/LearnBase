import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { listFlashcards } from '@/lib/flashcards/repository';
import { parseTagsParam } from '@/lib/tags/constants';
import { FlashcardsBrowser } from './flashcards-browser';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '闪卡',
};

export default async function FlashcardsPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialTags = parseTagsParam(params.tag);
  const cards = listFlashcards();

  return (
    <main className="app-page">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="app-heading">闪卡</h1>
          <p className="mt-1 text-body app-muted">
            知识闪卡来自知识点 AI 生成，错题闪卡来自错题本，记忆闪卡可手写或 AI 代写；三种类型均可编辑与删除。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/export/flashcards?format=obsidian"
            download
            className="app-btn app-btn-secondary control-md"
          >
            导出 Obsidian
          </a>
          <a
            href="/api/export/flashcards?format=anki"
            download
            className="app-btn app-btn-secondary control-md"
          >
            导出 Anki CSV
          </a>
        </div>
      </header>

      {initialTags.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted">
          <span>来自概览的标签筛选：{initialTags.join(' + ')}</span>
          <AppLink href="/overview">返回概览</AppLink>
          <AppLink href="/flashcards">清除标签筛选</AppLink>
        </div>
      ) : null}

      <FlashcardsBrowser cards={cards} initialTags={initialTags} />
    </main>
  );
}
