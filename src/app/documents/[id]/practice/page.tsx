import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDocumentDetail } from '@/lib/documents';
import { listPracticeQuestions } from '@/lib/practice/repository';
import { PracticeRunner } from './practice-runner';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '刷题',
};

export default async function PracticePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    notFound();
  }

  const detail = getDocumentDetail(documentId);
  if (!detail) {
    notFound();
  }

  const questions = listPracticeQuestions(documentId);

  return (
    <main className="app-page">
      <Link
        href={`/documents/${documentId}`}
        className="inline-flex items-center gap-1 rounded-control text-body app-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        ← 返回文档
      </Link>

      <header className="mt-4">
        <h1 className="app-heading">刷题</h1>
        <p className="mt-1 text-body app-muted">
          {detail.document.filename} · 已发布 {questions.length} 题 · 答错的题会进入错题本
        </p>
      </header>

      <div className="mt-6">
        <PracticeRunner documentId={documentId} questions={questions} />
      </div>
    </main>
  );
}
