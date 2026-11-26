import type { Metadata } from 'next';
import { listFlashcards } from '@/lib/flashcards/repository';
import { FlashcardsBrowser } from './flashcards-browser';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '闪卡',
};

export default function FlashcardsPage() {
  const cards = listFlashcards();

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">闪卡</h1>
        <p className="mt-1 text-body app-muted">
          知识闪卡来自知识点 AI 生成，错题闪卡来自错题本，记忆闪卡可手写或 AI 代写；三种类型均可编辑与删除。
        </p>
      </header>

      <FlashcardsBrowser cards={cards} />
    </main>
  );
}
