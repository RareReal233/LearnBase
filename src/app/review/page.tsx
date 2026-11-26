import type { Metadata } from 'next';
import { getReviewToday } from '@/lib/review/repository';
import { ReviewSession } from './review-session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '复习',
};

export default function ReviewPage() {
  const today = getReviewToday();

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">复习</h1>
        <p className="mt-1 text-body app-muted">
          今天到期的闪卡与错题集中复习；四档评分后按 SM-2 推进下次到期时间。
        </p>
      </header>

      <ReviewSession initial={today} />
    </main>
  );
}
