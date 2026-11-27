import type { Metadata } from 'next';
import Link from 'next/link';
import { listWrongAnswers } from '@/lib/practice/repository';
import { listFlashcardSourceIds } from '@/lib/flashcards/repository';
import { parseTagsParam } from '@/lib/tags/constants';
import { ReviewList } from './review-list';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '错题本',
};

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string | string[] }>;
}) {
  const params = await searchParams;
  const items = listWrongAnswers();
  const generatedFlashcardIds = listFlashcardSourceIds('wrong_answer');

  return (
    <main className="app-page">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="app-heading">错题本</h1>
          <p className="mt-1 text-body app-muted">
            刷题答错的题目会自动收录；再次答错会累加次数。共 {items.length} 题。
          </p>
        </div>
        {items.length > 0 ? (
          <Link
            href="/wrong-answers/practice"
            className="inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast hover:bg-brand/85"
          >
            错题重练
          </Link>
        ) : null}
      </header>

      {items.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">错题本是空的</p>
          <p className="mt-1 text-body app-subtle">去文档详情页发布习题并开始刷题吧。</p>
          <Link
            href="/documents"
            className="mt-4 inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
          >
            返回资料库
          </Link>
        </div>
      ) : (
        <ReviewList
          items={items}
          initialTags={parseTagsParam(params.tag)}
          generatedFlashcardIds={generatedFlashcardIds}
        />
      )}
    </main>
  );
}
