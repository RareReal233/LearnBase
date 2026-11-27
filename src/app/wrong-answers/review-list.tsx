'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { AiTagButton } from '@/components/ai-tag-button';
import { LatexText } from '@/components/latex-text';
import { TagEditor, TagFilterBar, matchesTags, useItemTags } from '@/components/tag-controls';
import type { ItemTag } from '@/lib/tags/constants';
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
  favorited: boolean;
};

type Props = {
  items: WrongItem[];
  initialTags: ItemTag[];
  generatedFlashcardIds?: number[];
};

type Section = 'wrong' | 'favorited';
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

export function ReviewList({ items, initialTags, generatedFlashcardIds = [] }: Props) {
  const router = useRouter();
  const [section, setSection] = useState<Section>('wrong');
  const [typeFilter, setTypeFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortBy>('recent');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [removedIds, setRemovedIds] = useState<number[]>([]);
  const [favorites, setFavorites] = useState<Record<number, boolean>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [favoriteBusyId, setFavoriteBusyId] = useState<number | null>(null);
  const [flashcardBusyId, setFlashcardBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<ItemTag[]>(initialTags);
  const { tagsByItem, setItemTags } = useItemTags(
    'question',
    items.map((item) => item.questionId),
  );

  const generatedFlashcardSet = useMemo(
    () => new Set(generatedFlashcardIds),
    [generatedFlashcardIds],
  );

  const activeItems = useMemo(
    () => items.filter((item) => !removedIds.includes(item.id)),
    [items, removedIds],
  );

  function isFavorited(item: WrongItem): boolean {
    return favorites[item.questionId] ?? item.favorited;
  }

  const typeOptions = useMemo(() => {
    const present = new Set(activeItems.map((item) => item.type as string));
    const known = QUESTION_TYPES.map((type: QuestionType) => ({
      value: type as string,
      label: QUESTION_TYPE_LABELS[type],
    }));
    const extras = [...present]
      .filter((type) => !(QUESTION_TYPES as readonly string[]).includes(type))
      .map((type) => ({ value: type, label: type }));
    return [...known, ...extras];
  }, [activeItems]);

  const sectionItems = useMemo(
    () => activeItems.filter((item) => (section === 'wrong' ? true : isFavorited(item))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeItems, section, favorites],
  );

  const filteredItems = useMemo(
    () =>
      sectionItems.filter(
        (item) =>
          (typeFilter === 'all' || item.type === typeFilter) &&
          matchesTags(tagsByItem, item.questionId, selectedTags),
      ),
    [sectionItems, typeFilter, tagsByItem, selectedTags],
  );

  const untaggedVisible = useMemo(
    () =>
      filteredItems
        .filter((item) => (tagsByItem[item.questionId] ?? []).length === 0)
        .map((item) => ({
          id: item.questionId,
          label: item.stem.length > 60 ? `${item.stem.slice(0, 60)}…` : item.stem,
        })),
    [filteredItems, tagsByItem],
  );

  const sortedItems = useMemo(() => {
    const next = [...filteredItems];
    next.sort((a, b) => {
      if (sortBy === 'count') {
        return b.wrongCount - a.wrongCount || b.lastWrongAt.localeCompare(a.lastWrongAt);
      }
      return b.lastWrongAt.localeCompare(a.lastWrongAt) || b.wrongCount - a.wrongCount;
    });
    return next;
  }, [filteredItems, sortBy]);

  const groups = useMemo(() => {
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
  }, [sortedItems]);

  const favoriteCount = activeItems.filter((item) => isFavorited(item)).length;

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

  async function toggleFavorite(item: WrongItem) {
    const previous = isFavorited(item);
    const next = !previous;

    setFavoriteBusyId(item.questionId);
    setError(null);
    setFavorites((current) => ({ ...current, [item.questionId]: next }));

    try {
      const response = await fetch(`/api/questions/${item.questionId}/favorite`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ favorited: next }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setFavorites((current) => ({ ...current, [item.questionId]: previous }));
        setError(data?.error ?? `收藏失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setFavorites((current) => ({ ...current, [item.questionId]: previous }));
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setFavoriteBusyId(null);
    }
  }

  async function generateFlashcard(item: WrongItem) {
    setFlashcardBusyId(item.id);
    setError(null);

    try {
      const response = await fetch('/api/flashcards/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: 'wrong', wrongAnswerId: item.id }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `生成闪卡失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setFlashcardBusyId(null);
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
      <div role="tablist" aria-label="错题本视图" className="mt-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'wrong'}
          onClick={() => {
            setSection('wrong');
            setTypeFilter('all');
          }}
          className={optionClass(section === 'wrong')}
        >
          错题 <span className="ml-1 opacity-80">{activeItems.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'favorited'}
          onClick={() => {
            setSection('favorited');
            setTypeFilter('all');
          }}
          className={optionClass(section === 'favorited')}
        >
          已收藏 <span className="ml-1 opacity-80">{favoriteCount}</span>
        </button>
      </div>

      <section className="mt-4 app-card app-card-pad" aria-label="错题筛选与排序">
        <div className="flex flex-wrap items-center justify-between gap-3">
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
            当前 {filteredItems.length} 题
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-meta app-subtle">题型</span>
          <button
            type="button"
            aria-pressed={typeFilter === 'all'}
            onClick={() => setTypeFilter('all')}
            className={optionClass(typeFilter === 'all')}
          >
            全部
          </button>
          {typeOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={typeFilter === option.value}
              onClick={() => setTypeFilter(option.value)}
              className={optionClass(typeFilter === option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <TagFilterBar
            selected={selectedTags}
            onToggle={(tag) =>
              setSelectedTags((current) =>
                current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag],
              )
            }
            onClear={() => setSelectedTags([])}
          />
          <AiTagButton
            itemType="question"
            candidates={untaggedVisible}
            tagsByItem={tagsByItem}
            onApplied={(id, tags) => setItemTags(id, tags)}
          />
        </div>
      </section>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {filteredItems.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">
            {section === 'favorited' ? '还没有收藏的错题' : '错题本已清空'}
          </p>
          <p className="mt-1 text-body app-subtle">
            {section === 'favorited' ? '在下方错题卡上点击收藏。' : '后续刷题答错会自动重新收录。'}
          </p>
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
                  {group.items.map((item) => {
                    const favorited = isFavorited(item);
                    const flashcardGenerated = generatedFlashcardSet.has(item.id);

                    return (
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
                          <TagEditor
                            itemType="question"
                            itemId={item.questionId}
                            tags={tagsByItem[item.questionId] ?? []}
                            onChange={(tags) => setItemTags(item.questionId, tags)}
                          />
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
                          <button
                            type="button"
                            aria-pressed={favorited}
                            disabled={favoriteBusyId === item.questionId}
                            onClick={() => void toggleFavorite(item)}
                            className={
                              favorited
                                ? 'inline-flex h-8 items-center rounded-control border border-warning-line bg-warning-surface px-3 text-meta text-warning disabled:opacity-60'
                                : 'inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60'
                            }
                          >
                            {favorited ? '★ 已收藏' : '☆ 收藏'}
                          </button>
                          <button
                            type="button"
                            disabled={flashcardGenerated || flashcardBusyId === item.id}
                            onClick={() => void generateFlashcard(item)}
                            className={
                              flashcardGenerated
                                ? 'inline-flex h-8 items-center rounded-control border border-success-line bg-success-surface px-3 text-meta text-success disabled:opacity-100'
                                : 'inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60'
                            }
                          >
                            {flashcardGenerated
                              ? '已生成闪卡'
                              : flashcardBusyId === item.id
                                ? '生成中…'
                                : '生成闪卡'}
                          </button>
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
                    );
                  })}
                </ul>
              ) : null}
            </section>
          );
        })
      )}
    </>
  );
}
