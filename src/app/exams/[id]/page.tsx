import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getExamDetail } from '@/lib/exam/repository';
import { ExamRunner } from './exam-runner';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '考试详情',
};

export default async function ExamDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  const { id } = await params;
  const examId = Number.parseInt(id, 10);
  if (!Number.isInteger(examId) || examId <= 0) notFound();

  const detail = getExamDetail(examId);
  if (!detail) notFound();

  const { notice } = await searchParams;
  const noticeText = (Array.isArray(notice) ? notice[0] : notice)?.slice(0, 300) ?? null;

  return (
    <main className="app-page">
      <ExamRunner initial={detail} notice={noticeText} />
    </main>
  );
}
