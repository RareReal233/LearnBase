import type { Metadata } from 'next';
import Link from 'next/link';
import { listDocumentsForKnowledge } from '@/lib/documents';
import { listAllKnowledgePoints } from '@/lib/extract/knowledge';
import { listFlashcardSourceIds } from '@/lib/flashcards/repository';
import { parseTagsParam } from '@/lib/tags/constants';
import { KnowledgeExplorer } from './knowledge-explorer';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '知识库',
};

export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<{ document?: string | string[]; tag?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialDocument =
    (Array.isArray(params.document) ? params.document[0] : params.document) ?? 'all';
  const initialTags = parseTagsParam(params.tag);

  const documents = listDocumentsForKnowledge().map((document) => ({
    id: document.id,
    filename: document.filename,
    groupAlias: document.groupAlias,
    passageCount: document.passageCount,
    status: document.status,
  }));
  const points = listAllKnowledgePoints();
  const flashcardSourceIds = listFlashcardSourceIds('knowledge_point');

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">知识库</h1>
        <p className="mt-1 text-body app-muted">
          全库知识点按文档分组，保留原文位置依据；可在对应文档分组发起 AI 抽取并审核发布。
        </p>
      </header>

      {initialTags.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted">
          <span>来自概览的标签筛选：{initialTags.join(' + ')}</span>
          <Link href="/overview" className="underline decoration-line-strong underline-offset-4 hover:decoration-ink">
            返回概览
          </Link>
          <Link
            href={`/knowledge${initialDocument !== 'all' ? `?document=${encodeURIComponent(initialDocument)}` : ''}`}
            className="underline decoration-line-strong underline-offset-4 hover:decoration-ink"
          >
            清除标签筛选
          </Link>
        </div>
      ) : null}

      {documents.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">知识库还是空的</p>
          <p className="mt-1 text-body app-subtle">先导入资料，再在文档分组中抽取知识点。</p>
          <Link
            href="/documents"
            className="mt-4 inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast hover:bg-brand/85"
          >
            去导入资料
          </Link>
        </div>
      ) : (
        <KnowledgeExplorer
          documents={documents}
          points={points}
          initialDocument={initialDocument}
          initialTags={initialTags}
          flashcardSourceIds={flashcardSourceIds}
        />
      )}
    </main>
  );
}
