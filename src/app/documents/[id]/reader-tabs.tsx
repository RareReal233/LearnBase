'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

type Props = {
  /** 解析件正文（服务端渲染的流式阅读内容）。 */
  children: ReactNode;
  /** 原件内嵌视图（PDF embed）。 */
  original: ReactNode;
};

/** 解析件 / 原件对照切换：解析件保持挂载，来回切换不丢失滚动位置与状态。 */
export function ReaderTabs({ children, original }: Props) {
  const [view, setView] = useState<'parsed' | 'original'>('parsed');

  const tabClass = (active: boolean) =>
    `inline-flex h-8 items-center rounded-control border px-3 text-meta transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
      active
        ? 'border-brand bg-brand text-brand-contrast'
        : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
    }`;

  return (
    <div>
      <div role="tablist" aria-label="原文视图" className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'parsed'}
          onClick={() => setView('parsed')}
          className={tabClass(view === 'parsed')}
        >
          解析件
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'original'}
          onClick={() => setView('original')}
          className={tabClass(view === 'original')}
        >
          查看原件
        </button>
        <span className="text-meta app-subtle">解析件为阅读流排版，原件保留 PDF 翻页浏览。</span>
      </div>

      <div hidden={view !== 'parsed'} className="mt-3">
        {children}
      </div>

      {view === 'original' ? (
        <div className="mt-3" role="tabpanel" aria-label="PDF 原件">
          {original}
        </div>
      ) : null}
    </div>
  );
}
