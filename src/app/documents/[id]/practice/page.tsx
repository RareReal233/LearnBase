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
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link
        href={`/documents/${documentId}`}
        className="inline-flex items-center gap-1 rounded-md text-sm text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        ← 返回文档
      </Link>

      <header className="mt-4">
        <h1 className="text-2xl font-semibold tracking-tight">刷题</h1>
        <p className="mt-1 text-sm text-slate-600">
          {detail.document.filename} · 已发布 {questions.length} 题 · 答错的题会进入错题本
        </p>
      </header>

      <div className="mt-6">
        <PracticeRunner documentId={documentId} questions={questions} />
      </div>
    </main>
  );
}
