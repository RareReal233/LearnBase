'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

export type SwitchableDocument = {
  id: number;
  filename: string;
  status: string;
};

type Props = {
  documents: SwitchableDocument[];
  currentDocumentId: number;
};

function formatOf(filename: string): string {
  const extension = filename.toLowerCase().split('.').pop() ?? '';
  if (extension === 'markdown') return 'MD';
  return extension ? extension.toUpperCase() : 'FILE';
}

/** 阅读页顶部「切换文档」面板：按文件名或格式筛选，点击切换到对应文档阅读页。 */
export function DocumentSwitcher({ documents, currentDocumentId }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return documents;
    return documents.filter(
      (doc) =>
        doc.filename.toLowerCase().includes(keyword) ||
        formatOf(doc.filename).toLowerCase().includes(keyword),
    );
  }, [documents, query]);

  return (
    <div
      className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted transition-colors hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        切换文档
      </button>

      {open ? (
        <div className="app-pop absolute right-0 z-20 mt-2 w-80 rounded-card border border-line bg-surface p-3 shadow-popover">
          <label htmlFor="switcher-filter" className="block text-meta app-subtle">
            按文件名或格式筛选
          </label>
          <input
            id="switcher-filter"
            type="search"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="例如：信号 / pdf / pptx"
            className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />

          <ul className="mt-2 max-h-72 space-y-1 overflow-auto">
            {filtered.length === 0 ? (
              <li className="px-2 py-3 text-meta app-subtle">没有匹配的文档。</li>
            ) : (
              filtered.map((doc) => (
                <li key={doc.id}>
                  <Link
                    href={`/documents/${doc.id}`}
                    aria-current={doc.id === currentDocumentId ? 'page' : undefined}
                    className={`flex items-center gap-2 rounded-control px-2 py-1.5 text-body transition-colors ${
                      doc.id === currentDocumentId
                        ? 'bg-brand text-brand-contrast'
                        : 'text-muted hover:bg-canvas hover:text-ink'
                    }`}
                  >
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-meta ${
                        doc.id === currentDocumentId
                          ? 'border-brand-contrast/40'
                          : 'border-line bg-canvas app-subtle'
                      }`}
                    >
                      {formatOf(doc.filename)}
                    </span>
                    <span className="min-w-0 flex-1 truncate" title={doc.filename}>
                      {doc.filename}
                    </span>
                    {doc.status === 'original_only' ? (
                      <span className="shrink-0 text-meta">仅原文</span>
                    ) : null}
                  </Link>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
