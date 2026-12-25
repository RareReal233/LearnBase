'use client';

import { useState } from 'react';
import type { ReviewToday } from '@/lib/review/repository';
import type { QuizReviewDocument } from '@/lib/review/quiz';
import { QuizReviewSession } from './quiz-review-session';
import { ReviewSession } from './review-session';

type Props = {
  initial: ReviewToday;
  documents: QuizReviewDocument[];
};

type Mode = 'cards' | 'quiz';

export function ReviewWorkspace({ initial, documents }: Props) {
  const [mode, setMode] = useState<Mode>('cards');

  return (
    <div>
      <div
        role="tablist"
        aria-label="复习模式"
        className="mt-4 flex flex-wrap items-center gap-2 rounded-card border border-line bg-surface p-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'cards'}
          onClick={() => setMode('cards')}
          className={`app-btn control-md flex-1 border sm:flex-none ${
            mode === 'cards' ? 'border-brand bg-brand text-brand-contrast' : 'app-btn-secondary'
          }`}
        >
          闪卡翻卡复习
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'quiz'}
          onClick={() => setMode('quiz')}
          className={`app-btn control-md flex-1 border sm:flex-none ${
            mode === 'quiz' ? 'border-brand bg-brand text-brand-contrast' : 'app-btn-secondary'
          }`}
        >
          提问式复习
        </button>
        <span className="hidden text-meta app-subtle sm:ml-auto sm:inline">
          闪卡模式按到期队列推送；提问式复习按资料范围组 10 题
        </span>
      </div>

      {mode === 'cards' ? (
        <ReviewSession initial={initial} />
      ) : (
        <QuizReviewSession documents={documents} />
      )}
    </div>
  );
}
