import type { Metadata } from 'next';
import Link from 'next/link';
import { listDocuments } from '@/lib/documents';
import { getPublishedKnowledgeCounts } from '@/lib/extract/knowledge';
import { listAllQuestions } from '@/lib/questions/repository';
import { parseTagsParam } from '@/lib/tags/constants';
import { QuestionsBrowser } from './questions-browser';
import { QuizOverview } from './quiz-overview';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '题库',
};

function normalizeTab(value: string | string[] | undefined): 'questions' | 'quiz' {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === 'quiz' ? 'quiz' : 'questions';
}

export default async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    document?: string | string[];
    type?: string | string[];
    tab?: string | string[];
    tag?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const tab = normalizeTab(params.tab);
  const initialDocument = (Array.isArray(params.document) ? params.document[0] : params.document) ?? 'all';
  const initialType = (Array.isArray(params.type) ? params.type[0] : params.type) ?? 'all';
  const initialTags = parseTagsParam(params.tag);

  const questions = listAllQuestions();
  const documents = listDocuments().map((document) => ({
    id: document.id,
    filename: document.filename,
    groupAlias: document.groupAlias,
    deleted: false,
  }));

  // 「仅删除文档」模式下习题仍保留，需要能按该文档筛选（生成入口不展示已删文档）。
  for (const question of questions) {
    if (question.documentDeleted && !documents.some((item) => item.id === question.documentId)) {
      documents.push({
        id: question.documentId,
        filename: question.filename,
        groupAlias: null,
        deleted: true,
      });
    }
  }
  const knowledgeCounts = getPublishedKnowledgeCounts();

  const tabClass = (active: boolean) =>
    `inline-flex h-9 items-center rounded-control border px-4 text-body transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
      active
        ? 'border-brand bg-brand text-brand-contrast'
        : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
    }`;

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">题库</h1>
        <p className="mt-1 text-body app-muted">
          习题审核与刷题入口集中在这里：在「习题」中生成、筛选并进入答题，在「刷题」中查看各文档进度。
        </p>
      </header>

      {initialTags.length > 0 && tab === 'questions' ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted">
          <span>来自概览的标签筛选：{initialTags.join(' + ')}</span>
          <Link href="/overview" className="underline decoration-line-strong underline-offset-4 hover:decoration-ink">
            返回概览
          </Link>
          <Link
            href={`/questions${initialDocument !== 'all' ? `?document=${encodeURIComponent(initialDocument)}` : ''}${
              initialType !== 'all'
                ? `${initialDocument !== 'all' ? '&' : '?'}type=${encodeURIComponent(initialType)}`
                : ''
            }`}
            className="underline decoration-line-strong underline-offset-4 hover:decoration-ink"
          >
            清除标签筛选
          </Link>
        </div>
      ) : null}

      <div role="tablist" aria-label="题库视图" className="mt-5 flex flex-wrap items-center gap-2">
        <Link
          href="/questions"
          role="tab"
          aria-selected={tab === 'questions'}
          className={tabClass(tab === 'questions')}
        >
          习题
        </Link>
        <Link
          href="/questions?tab=quiz"
          role="tab"
          aria-selected={tab === 'quiz'}
          className={tabClass(tab === 'quiz')}
        >
          刷题
        </Link>
      </div>

      {tab === 'quiz' ? (
        <div className="mt-5">
          <QuizOverview />
        </div>
      ) : (
        <QuestionsBrowser
          questions={questions}
          documents={documents}
          knowledgeCounts={knowledgeCounts}
          initialDocument={initialDocument}
          initialType={initialType}
          initialTags={initialTags}
        />
      )}
    </main>
  );
}
