import type { Metadata } from 'next';
import { listQuizReviewDocuments } from '@/lib/review/quiz';
import { getReviewToday } from '@/lib/review/repository';
import { ReviewWorkspace } from './review-workspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '复习',
};

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; questionId?: string }>;
}) {
  const today = getReviewToday();
  const quizDocuments = listQuizReviewDocuments();
  const { mode, questionId } = await searchParams;

  const parsedQuestionId = questionId ? Number.parseInt(questionId, 10) : Number.NaN;
  const initialQuestionId =
    Number.isInteger(parsedQuestionId) && parsedQuestionId > 0 ? parsedQuestionId : undefined;
  const initialMode = mode === 'quiz' ? 'quiz' : 'cards';

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">复习</h1>
        <p className="mt-1 text-body app-muted">
          两种复习方式：闪卡翻卡按今日到期队列四档评分推进 SM-2；提问式复习按范围组题，逐题作答即时判分并写入复习记录。
        </p>
      </header>

      <ReviewWorkspace
        initial={today}
        documents={quizDocuments}
        initialMode={initialMode}
        initialQuestionId={initialQuestionId}
      />
    </main>
  );
}
