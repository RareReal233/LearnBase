import type { Metadata } from 'next';
import Link from 'next/link';
import { PracticeRunner } from '@/app/documents/[id]/practice/practice-runner';
import { listWrongPracticeQuestions } from '@/lib/practice/repository';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '错题重练',
};

export default function WrongPracticePage() {
  const questions = listWrongPracticeQuestions();

  return (
    <main className="app-page">
      <Link
        href="/wrong-answers"
        className="inline-flex items-center gap-1 rounded-control text-body app-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        ← 返回错题本
      </Link>

      <header className="mt-4">
        <h1 className="app-heading">错题重练</h1>
        <p className="mt-1 text-body app-muted">
          只练错题本中的题；支持随机顺序，进度自动保存，可随时中断后继续。共 {questions.length} 题。
        </p>
      </header>

      <div className="mt-6">
        <PracticeRunner
          questions={questions}
          sessionKey="learnbase:wrong-practice:v1"
          enableShuffle
          backHref="/wrong-answers"
          backLabel="返回错题本"
        />
      </div>
    </main>
  );
}
