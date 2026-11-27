import type { Metadata } from 'next';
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
            className="inline-flex h-9 items-center rounded-control border border-line-strong bg-surface px-4 text-body text-muted hover:bg-canvas hover:text-ink"
          >
            导出 Obsidian
          </a>
          <a
            href="/api/export/flashcards?format=anki"
            download
            className="inline-flex h-9 items-center rounded-control border border-line-strong bg-surface px-4 text-body text-muted hover:bg-canvas hover:text-ink"
          >
            导出 Anki CSV
          </a>
        </div>
      </header>

      <FlashcardsBrowser cards={cards} initialTags={parseTagsParam(params.tag)} />
    </main>
  );
}
