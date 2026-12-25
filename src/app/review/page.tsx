import type { Metadata } from 'next';
import { listQuizReviewDocuments } from '@/lib/review/quiz';
import { getReviewToday } from '@/lib/review/repository';
import { ReviewWorkspace } from './review-workspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '复习',
};

export default function ReviewPage() {
  const today = getReviewToday();
  const quizDocuments = listQuizReviewDocuments();

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">复习</h1>
        <p className="mt-1 text-body app-muted">
          两种复习方式：闪卡翻卡按今日到期队列四档评分推进 SM-2；提问式复习按范围组题，逐题作答即时判分并写入复习记录。
        </p>
      </header>

      <ReviewWorkspace initial={today} documents={quizDocuments} />
    </main>
  );
}
