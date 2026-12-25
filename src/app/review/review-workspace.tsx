'use client';

import { useState, type ReactNode } from 'react';
import type { ReviewToday } from '@/lib/review/repository';
import type { QuizReviewDocument } from '@/lib/review/quiz';
import { QuizReviewSession } from './quiz-review-session';
import { ReviewSession } from './review-session';

type Props = {
  initial: ReviewToday;
  documents: QuizReviewDocument[];
  /** 初始模式（URL ?mode=quiz 直接进入提问式复习）。 */
  initialMode?: Mode;
  /** 从答疑记录跳回原题：带入该题直接进入提问式复习作答。 */
  initialQuestionId?: number;
};

type Mode = 'cards' | 'quiz';

const MODES: Array<{
  key: Mode;
  title: string;
  desc: string;
  icon: ReactNode;
}> = [
  {
    key: 'cards',
    title: '闪卡翻卡复习',
    desc: '按今日到期队列逐卡推进，四档自评驱动 SM-2 调度',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3" y="6" width="13" height="15" rx="2" />
        <path d="M8 3h10a2 2 0 0 1 2 2v12" />
        <path d="M7 11h5" />
        <path d="M7 15h5" />
      </svg>
    ),
  },
  {
    key: 'quiz',
    title: '提问式复习',
    desc: '按资料组 10 题，错题优先，即时判分并写入复习记录',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
        <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8" />
        <path d="M12 16.5h.01" />
      </svg>
    ),
  },
];

export function ReviewWorkspace({
  initial,
  documents,
  initialMode = 'cards',
  initialQuestionId,
}: Props) {
  const [mode, setMode] = useState<Mode>(initialMode === 'quiz' ? 'quiz' : 'cards');

  return (
    <div>
      <div role="tablist" aria-label="复习模式" className="mt-4 grid gap-2 sm:grid-cols-2">
        {MODES.map((item) => {
          const active = mode === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMode(item.key)}
              className={`flex items-start gap-3 rounded-card border p-3 text-left transition-all duration-200 ${
                active
                  ? 'border-brand bg-brand/5 shadow-card'
                  : 'border-line bg-surface hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card'
              }`}
            >
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-control border ${
                  active ? 'border-brand/40 bg-brand text-brand-contrast' : 'border-line bg-canvas text-muted'
                }`}
              >
                {item.icon}
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span className="text-section font-semibold text-ink">{item.title}</span>
                  {active ? <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden /> : null}
                </span>
                <span className="mt-1 block text-meta app-subtle">{item.desc}</span>
              </span>
            </button>
          );
        })}
      </div>

      {mode === 'cards' ? (
        <ReviewSession initial={initial} />
      ) : (
        <QuizReviewSession documents={documents} initialQuestionId={initialQuestionId} />
      )}
    </div>
  );
}
