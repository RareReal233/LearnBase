'use client';

import Link from 'next/link';
import { useState } from 'react';
import { locationToFocusToken } from '@/lib/source-location';
import type { ReviewBrowse, ReviewBrowseItem, ReviewBrowseStatus } from '@/lib/review/repository';

type Props = {
  browse: ReviewBrowse;
};

const PAGE_SIZE = 20;

const STATUS_META: Record<
  ReviewBrowseStatus,
  { label: string; className: string }
> = {
  due: { label: '到期', className: 'border-warning-line bg-warning-surface text-warning' },
  reviewed: { label: '已复习', className: 'border-success-line bg-success-surface text-success' },
  tomorrow: { label: '明天到期', className: 'border-accent-line bg-accent-surface text-accent' },
  new: { label: '新卡', className: 'border-brand bg-brand/10 text-brand' },
};

function countStatus(items: ReviewBrowseItem[], status: ReviewBrowseStatus): number {
  return items.filter((item) => item.status === status).length;
}

/** 浏览区只读跳转：回到来源文档；能解析位置时带上 focus 定位。 */
function sourceHref(item: ReviewBrowseItem): string | null {
  if (!item.documentId) return null;
  const token = item.location ? locationToFocusToken(item.location) : null;
  return token
    ? `/documents/${item.documentId}?focus=${token}`
    : `/documents/${item.documentId}`;
}

export function ReviewBrowsePanel({ browse }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [keyword, setKeyword] = useState('');
  const [shown, setShown] = useState<Record<string, number>>({});

  const groups: Array<{ key: string; title: string; hint: string; items: ReviewBrowseItem[] }> = [
    { key: 'question', title: '题目', hint: '错题与首答入队题目', items: browse.question },
    { key: 'flashcard', title: '闪卡', hint: '知识 / 错题 / 记忆闪卡', items: browse.flashcard },
  ];

  const normalizedKeyword = keyword.trim().toLowerCase();
  const filteredGroups = groups.map((group) => ({
    ...group,
    filtered: normalizedKeyword
      ? group.items.filter((item) =>
          `${item.summary} ${item.source ?? ''}`.toLowerCase().includes(normalizedKeyword),
        )
      : group.items,
  }));

  return (
    <section className="mt-6" aria-labelledby="review-browse-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="review-browse-heading" className="app-subheading">
            今日待复习
          </h2>
          <p className="mt-1 text-meta app-subtle">
            只读浏览区：查看今日到期与已评分项，不在此作答；可按题干或来源筛选。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={keyword}
            onChange={(event) => {
              setKeyword(event.target.value);
              setShown({});
            }}
            placeholder="筛选题干或来源"
            aria-label="筛选今日待复习"
            className="h-9 w-56 rounded-control border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
          {keyword ? (
            <button
              type="button"
              onClick={() => {
                setKeyword('');
                setShown({});
              }}
              className="inline-flex h-9 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
            >
              清除
            </button>
          ) : null}
        </div>
      </div>

      {filteredGroups.map((group) => {
        const isExpanded = normalizedKeyword.length > 0 || Boolean(expanded[group.key]);
        const due = countStatus(group.items, 'due');
        const reviewed = countStatus(group.items, 'reviewed');
        const tomorrow = countStatus(group.items, 'tomorrow');
        const fresh = countStatus(group.items, 'new');
        const visibleCount = shown[group.key] ?? PAGE_SIZE;
        const visibleItems = group.filtered.slice(0, visibleCount);
        const remaining = group.filtered.length - visibleItems.length;

        return (
          <div key={group.key} className="mt-3 rounded-card border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpanded((current) => ({ ...current, [group.key]: !current[group.key] }))
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-control border border-line-strong bg-surface px-2 text-meta text-muted hover:bg-canvas hover:text-ink"
                >
                  <span aria-hidden>{isExpanded ? '▾' : '▸'}</span>
                  {isExpanded ? '收起' : '展开'}
                </button>
                <h3 className="text-body font-semibold text-ink">{group.title}</h3>
                <span className="text-meta app-subtle">（{group.hint}）</span>
                <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
                  共 {group.items.length} 项
                  {normalizedKeyword ? ` · 匹配 ${group.filtered.length}` : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-meta">
                <span className="rounded border border-warning-line bg-warning-surface px-2 py-0.5 text-warning">
                  到期 {due}
                </span>
                <span className="rounded border border-success-line bg-success-surface px-2 py-0.5 text-success">
                  已复习 {reviewed}
                </span>
                <span className="rounded border border-accent-line bg-accent-surface px-2 py-0.5 text-accent">
                  明天到期 {tomorrow}
                </span>
                <span className="rounded border border-brand bg-brand/10 px-2 py-0.5 text-brand">
                  新卡 {fresh}
                </span>
              </div>
            </div>

            {isExpanded ? (
              group.filtered.length === 0 ? (
                <p className="mt-3 rounded-control border border-dashed border-line-strong px-3 py-4 text-center text-body app-subtle">
                  {normalizedKeyword ? '没有匹配的条目。' : `今日暂无${group.title}。`}
                </p>
              ) : (
                <>
                  <ul className="mt-3 grid gap-2 md:grid-cols-2">
                    {visibleItems.map((item) => {
                    const meta = STATUS_META[item.status];
                    const href = sourceHref(item);

                    return (
                      <li
                        key={`${item.kind}-${item.itemId}`}
                        className="rounded-control border border-line bg-canvas px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-meta app-subtle">
                            {item.kind === 'question'
                              ? item.wrongCount > 0
                                ? '错题'
                                : '题'
                              : '闪卡'}
                          </span>
                          <span className={`rounded border px-2 py-0.5 text-meta ${meta.className}`}>
                            {meta.label}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-body leading-5 text-ink">
                          {item.summary}
                        </p>
                        {item.source ? (
                          <p className="mt-1 truncate text-meta app-subtle" title={item.source}>
                            来源：{item.source}
                          </p>
                        ) : null}
                        {href ? (
                          <Link
                            href={href}
                            className="mt-1 inline-flex text-meta text-brand hover:underline"
                          >
                            查看原文
                          </Link>
                        ) : null}
                      </li>
                    );
                  })}
                  </ul>
                  {remaining > 0 ? (
                    <div className="mt-3 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setShown((current) => ({
                            ...current,
                            [group.key]: (current[group.key] ?? PAGE_SIZE) + PAGE_SIZE,
                          }))
                        }
                        className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-4 text-meta text-muted hover:bg-canvas hover:text-ink"
                      >
                        显示更多（剩余 {remaining} 项）
                      </button>
                    </div>
                  ) : null}
                </>
              )
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
