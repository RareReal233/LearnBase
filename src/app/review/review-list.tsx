'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { LatexText } from '@/components/latex-text';
import {
  formatAnswer,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  type QuestionAnswer,
  type QuestionType,
} from '@/lib/questions/types';

type WrongItem = {
  id: number;
  questionId: number;
  documentId: number;
  wrongCount: number;
  lastAnswer: QuestionAnswer;
  lastWrongAt: string;
  stem: string;
  type: QuestionType;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  filename: string;
  groupAlias: string | null;
};

type Props = {
  items: WrongItem[];
};

type GroupBy = 'document' | 'type';
type SortBy = 'recent' | 'count';

type Group = {
  key: string;
  label: string;
  hint?: string;
  items: WrongItem[];
};

function displayName(item: WrongItem): string {
  const alias = item.groupAlias?.trim();
  return alias ? alias : item.filename;
}

function typeLabel(type: QuestionType | string): string {
  return QUESTION_TYPE_LABELS[type as QuestionType] ?? type;
}

function typeOrder(type: string): number {
  const index = (QUESTION_TYPES as readonly string[]).indexOf(type);
  return index >= 0 ? index : QUESTION_TYPES.length;
}

export function ReviewList({ items }: Props) {
  const router = useRouter();
  const [groupBy, setGroupBy] = useState<GroupBy>('document');
  const [sortBy, setSortBy] = useState<SortBy>('recent');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [removedIds, setRemovedIds] = useState<number[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeItems = useMemo(
    () => items.filter((item) => !removedIds.includes(item.id)),
    [items, removedIds],
  );

  const sortedItems = useMemo(() => {
    const next = [...activeItems];
    next.sort((a, b) => {
      if (sortBy === 'count') {
        return b.wrongCount - a.wrongCount || b.lastWrongAt.localeCompare(a.lastWrongAt);
      }
      return b.lastWrongAt.localeCompare(a.lastWrongAt) || b.wrongCount - a.wrongCount;
    });
    return next;
  }, [activeItems, sortBy]);

  const groups = useMemo(() => {
    if (groupBy === 'type') {
      const map = new Map<string, Group>();
      for (const item of sortedItems) {
        const key = `type-${item.type}`;
        const group = map.get(key) ?? {
          key,
          label: typeLabel(item.type),
          items: [],
        };
        group.items.push(item);
        map.set(key, group);
      }
      return [...map.values()].sort(
        (a, b) =>
          typeOrder(a.key.slice('type-'.length)) - typeOrder(b.key.slice('type-'.length)) ||
          a.label.localeCompare(b.label, 'zh-CN'),
      );
    }

    const map = new Map<number, Group>();
    for (const item of sortedItems) {
      const group = map.get(item.documentId) ?? {
        key: `document-${item.documentId}`,
        label: displayName(item),
        hint: displayName(item) === item.filename ? undefined : item.filename,
        items: [],
      };
      group.items.push(item);
      map.set(item.documentId, group);
    }

    return [...map.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([, group]) => group);
  }, [sortedItems, groupBy]);

  function toggleCollapsed(key: string) {
    setCollapsed((current) =>
      current.includes(key) ? current.filter((value) => value !== key) : [...current, key],
    );
  }

  async function remove(id: number) {
    setBusyId(id);
    setError(null);
    setRemovedIds((current) => [...current, id]);

    try {
      const response = await fetch(`/api/wrong-answers/${id}`, { method: 'DELETE' });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setRemovedIds((current) => current.filter((value) => value !== id));
        setError(data?.error ?? `移出失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setRemovedIds((current) => current.filter((value) => value !== id));
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyId(null);
    }
  }

  const optionClass = (active: boolean) =>
    `inline-flex h-8 items-center rounded-control border px-3 text-meta transition-colors ${
      active
        ? 'border-brand bg-brand text-brand-contrast'
        : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
    }`;

  return (
    <>
      <section className="mt-5 app-card app-card-pad" aria-label="错题视图设置">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-meta app-subtle">分组</span>
            <button
              type="button"
              aria-pressed={groupBy === 'document'}
              onClick={() => setGroupBy('document')}
              className={optionClass(groupBy === 'document')}
            >
              按资料
            </button>
            <button
              type="button"
              aria-pressed={groupBy === 'type'}
              onClick={() => setGroupBy('type')}
              className={optionClass(groupBy === 'type')}
            >
              按题型
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-meta app-subtle">排序</span>
            <button
              type="button"
              aria-pressed={sortBy === 'recent'}
              onClick={() => setSortBy('recent')}
              className={optionClass(sortBy === 'recent')}
            >
              最近错的
            </button>
            <button
              type="button"
              aria-pressed={sortBy === 'count'}
              onClick={() => setSortBy('count')}
              className={optionClass(sortBy === 'count')}
            >
              错得最多
            </button>
          </div>

          <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
            当前 {activeItems.length} 题
          </span>
        </div>
      </section>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {activeItems.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">错题本已清空</p>
          <p className="mt-1 text-body app-subtle">后续刷题答错会自动重新收录。</p>
        </div>
      ) : (
        groups.map((group) => {
          const isCollapsed = collapsed.includes(group.key);

          return (
            <section key={group.key} className="mt-6" aria-label={group.label}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleCollapsed(group.key)}
                    className="inline-flex h-8 items-center gap-1 rounded-control border border-line-strong bg-surface px-2 text-meta text-muted hover:bg-canvas hover:text-ink"
                  >
                    <span aria-hidden>{isCollapsed ? '▸' : '▾'}</span>
                    {isCollapsed ? '展开' : '收起'}
                  </button>
                  <h2 className="app-subheading break-all">{group.label}</h2>
                  {group.hint ? (
                    <span className="text-meta app-subtle" title={group.hint}>
                      （{group.hint}）
                    </span>
                  ) : null}
                  <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                    {group.items.length} 题
                  </span>
                </div>
              </div>

              {!isCollapsed ? (
                <ul className="mt-3 space-y-3">
                  {group.items.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-card border border-line bg-surface p-5 shadow-card"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent">
                            {typeLabel(item.type)}
                          </span>
                          <span className="rounded border border-danger-line bg-danger-surface px-2 py-0.5 text-meta text-danger">
                            错 {item.wrongCount} 次
                          </span>
                          <span className="text-meta app-subtle">
                            最近答错：{new Date(item.lastWrongAt).toLocaleString('zh-CN')}
                          </span>
                        </div>
                        <span className="rounded border border-line bg-canvas px-2 py-0.5 text-meta app-muted">
                          {item.location}
                        </span>
                      </div>

                      <p className="mt-2 text-body font-medium leading-6 text-ink">
                        <LatexText text={item.stem} />
                      </p>

                      {item.options ? (
                        <ul className="mt-2 space-y-1 text-body text-slate-700">
                          {item.options.map((option, index) => (
                            <li key={`${item.id}-${index}`}>
                              {String.fromCharCode(65 + index)}. <LatexText text={option} />
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      <div className="mt-2 space-y-1 text-body">
                        <p className="app-muted">
                          <span className="font-medium text-slate-800">你的答案：</span>
                          <LatexText
                            text={formatAnswer({
                              type: item.type,
                              options: item.options,
                              answer: item.lastAnswer,
                            })}
                          />
                        </p>
                        <p className="text-slate-700">
                          <span className="font-medium text-ink">正确答案：</span>
                          <LatexText
                            text={formatAnswer({
                              type: item.type,
                              options: item.options,
                              answer: item.answer,
                            })}
                          />
                        </p>
                        {item.explanation ? (
                          <p className="app-muted">
                            <span className="font-medium text-slate-800">解析：</span>
                            <LatexText text={item.explanation} />
                          </p>
                        ) : null}
                      </div>

                      <p className="mt-2 text-meta text-subtle">来源：{item.filename}</p>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link
                          href={`/documents/${item.documentId}/practice`}
                          className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
                        >
                          去刷题
                        </Link>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void remove(item.id)}
                          className="inline-flex h-8 items-center rounded-control border border-danger-line px-3 text-meta text-danger hover:bg-danger-surface disabled:opacity-60"
                        >
                          移出错题本
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          );
        })
      )}
    </>
  );
}
