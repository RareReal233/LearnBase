import type { Metadata } from 'next';
import { listDocuments } from '@/lib/documents';
import { listAllQuestions } from '@/lib/questions/repository';
import { QuestionsBrowser } from './questions-browser';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '习题',
};

export default async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<{ document?: string | string[]; type?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialDocument = (Array.isArray(params.document) ? params.document[0] : params.document) ?? 'all';
  const initialType = (Array.isArray(params.type) ? params.type[0] : params.type) ?? 'all';

  const questions = listAllQuestions();
  const documents = listDocuments().map((document) => ({
    id: document.id,
    filename: document.filename,
  }));

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">习题</h1>
        <p className="mt-1 text-body app-muted">
          全库习题按文档分组，可按文档与题型筛选；审核发布后进入答题。
        </p>
      </header>

      <QuestionsBrowser
        questions={questions}
        documents={documents}
        initialDocument={initialDocument}
        initialType={initialType}
      />
    </main>
  );
}
