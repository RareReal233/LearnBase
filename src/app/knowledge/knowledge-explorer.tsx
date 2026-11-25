'use client';

import { useMemo, useState } from 'react';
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

type Props = {
  points: KnowledgePointItem[];
};

export function KnowledgeExplorer({ points }: Props) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return points;
    return points.filter(
      (point) =>
        point.title.toLowerCase().includes(keyword) ||
        point.content.toLowerCase().includes(keyword) ||
        point.filename.toLowerCase().includes(keyword),
    );
  }, [points, query]);

  const groups = useMemo(() => {
    const map = new Map<number, { documentId: number; filename: string; items: KnowledgePointItem[] }>();

    for (const point of filtered) {
      const group = map.get(point.documentId) ?? {
        documentId: point.documentId,
        filename: point.filename,
        items: [],
      };
      group.items.push(point);
      map.set(point.documentId, group);
    }

    return [...map.values()];
  }, [filtered]);

  return (
    <div>
      <div className="mt-5 rounded-card border border-line bg-surface p-4">
        <label htmlFor="knowledge-search" className="block text-body font-medium text-ink">
          搜索知识点
        </label>
        <input
          id="knowledge-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按标题、内容或文档名过滤"
          className="mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        />
        <p className="mt-2 text-meta app-subtle">
          共 {points.length} 条，当前显示 {filtered.length} 条
        </p>
      </div>

      {groups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">没有匹配的知识点</p>
          <p className="mt-1 text-body app-subtle">换个关键词试试。</p>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.documentId} className="mt-6" aria-label={group.filename}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="app-subheading break-all">{group.filename}</h2>
              <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                {group.items.length} 条
              </span>
            </div>

            <div className="mt-3">
              <KnowledgePanel documentId={group.documentId} points={group.items} />
            </div>
          </section>
        ))
      )}
    </div>
  );
}
