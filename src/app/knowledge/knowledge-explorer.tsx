'use client';

import { useMemo, useState } from 'react';
import { ExtractPanel } from '@/app/documents/[id]/extract-panel';
import { KnowledgePanel } from '@/app/documents/[id]/knowledge-panel';

type KnowledgePointItem = {
  id: number;
  documentId: number;
  filename: string;
  title: string;
  content: string;
  location: string;
  status: string;
  createdAt: string;
};

type DocumentItem = {
  id: number;
  filename: string;
  passageCount: number;
  status: string;
};

type Props = {
  documents: DocumentItem[];
  points: KnowledgePointItem[];
  initialDocument: string;
};

/** 知识库：按文档分组展示抽取入口与知识点审核，可筛选文档与关键词。 */
export function KnowledgeExplorer({ documents, points, initialDocument }: Props) {
  const [query, setQuery] = useState('');
  const [documentFilter, setDocumentFilter] = useState(initialDocument);
  const keyword = query.trim().toLowerCase();

  const groups = useMemo(() => {
    const scoped =
      documentFilter === 'all'
        ? documents
        : documents.filter((document) => String(document.id) === documentFilter);

    return scoped
      .map((document) => {
        const documentPoints = points.filter((point) => point.documentId === document.id);
        const filenameMatches =
          keyword.length > 0 && document.filename.toLowerCase().includes(keyword);
        const items =
          keyword.length === 0
            ? documentPoints
            : documentPoints.filter(
                (point) =>
                  filenameMatches ||
                  point.title.toLowerCase().includes(keyword) ||
                  point.content.toLowerCase().includes(keyword),
              );

        return { document, items, filenameMatches };
      })
      .filter((group) => keyword.length === 0 || group.filenameMatches || group.items.length > 0);
  }, [documents, points, documentFilter, keyword]);

  const visibleCount = groups.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <div>
      <div className="mt-5 rounded-card border border-line bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="knowledge-document" className="block text-body font-medium text-ink">
              文档
            </label>
            <select
              id="knowledge-document"
              value={documentFilter}
              onChange={(event) => setDocumentFilter(event.target.value)}
              className="mt-2 block h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <option value="all">全部文档</option>
              {documents.map((document) => (
                <option key={document.id} value={String(document.id)}>
                  {document.filename}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="knowledge-search" className="block text-body font-medium text-ink">
              搜索知识点
            </label>
            <input
              id="knowledge-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="按标题、内容或文档名过滤"
              className="mt-2 block h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </div>
        </div>

        <p className="mt-3 text-meta app-subtle">
          共 {points.length} 条知识点，当前显示 {visibleCount} 条
        </p>
      </div>

      {groups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">没有匹配的知识点</p>
          <p className="mt-1 text-body app-subtle">换个关键词或文档筛选试试。</p>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.document.id} className="mt-6" aria-label={group.document.filename}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="app-subheading break-all">{group.document.filename}</h2>
              <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                {group.items.length} 条
                {group.document.status === 'original_only' ? ' · 仅原文' : ''}
              </span>
            </div>

            <div className="mt-3 space-y-3">
              <ExtractPanel
                documentId={group.document.id}
                passageCount={group.document.passageCount}
              />
              <KnowledgePanel documentId={group.document.id} points={group.items} />
            </div>
          </section>
        ))
      )}
    </div>
  );
}
