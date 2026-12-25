'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { AiTagButton } from '@/components/ai-tag-button';
import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/badge';
import { LatexText } from '@/components/latex-text';
import { TagEditor, TagFilterBar, matchesTags, useItemTags } from '@/components/tag-controls';
import { BATCH_SIZE } from '@/lib/extract/types';
import type { QuestionListItem } from '@/lib/questions/repository';
import type { ItemTag } from '@/lib/tags/constants';
import {
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  type QuestionType,
} from '@/lib/questions/types';
import { locationToFocusToken } from '@/lib/source-location';

type DocumentItem = {
  id: number;
  filename: string;
  groupAlias: string | null;
  /** 文档已软删（仅删文档模式）：仍可用于筛选，但不参与生成。 */
  deleted?: boolean;
};

type Props = {
  questions: QuestionListItem[];
  documents: DocumentItem[];
  knowledgeCounts: Record<number, number>;
  initialDocument: string;
  initialType: string;
  initialTags: ItemTag[];
};

type ApiResponse = { ok?: boolean; error?: string };
type GenerateResponse = ApiResponse & { generated?: number; skipped?: number };

function displayName(document: DocumentItem): string {
  const alias = document.groupAlias?.trim();
  return alias ? alias : document.filename;
}

function sourceHref(documentId: number, location: string): string {
  const token = locationToFocusToken(location);
  return token
    ? `/documents/${documentId}?focus=${encodeURIComponent(token)}`
    : `/documents/${documentId}`;
}

export function QuestionsBrowser({
  questions,
  documents,
  knowledgeCounts,
  initialDocument,
  initialType,
  initialTags,
}: Props) {
  const router = useRouter();
  const [documentFilter, setDocumentFilter] = useState(initialDocument);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [favoriteFilter, setFavoriteFilter] = useState<'all' | 'favorited'>('all');
  const [favorites, setFavorites] = useState<Record<number, boolean>>({});
  const [favoriteBusyId, setFavoriteBusyId] = useState<number | null>(null);
  const [selectedTags, setSelectedTags] = useState<ItemTag[]>(initialTags);
  const { tagsByItem, setItemTags } = useItemTags(
    'question',
    questions.map((question) => question.id),
  );

  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [generatorDoc, setGeneratorDoc] = useState('');
  const [generateTypes, setGenerateTypes] = useState<QuestionType[]>([...QUESTION_TYPES]);
  const [typeCounts, setTypeCounts] = useState<Record<QuestionType, number>>(
    () =>
      Object.fromEntries(QUESTION_TYPES.map((type) => [type, 2])) as Record<QuestionType, number>,
  );
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [summary, setSummary] = useState<{ generated: number; skipped: number } | null>(null);
  const [generatorError, setGeneratorError] = useState<string | null>(null);

  const typeOptions = useMemo(() => {
    const present = new Set(questions.map((question) => question.type));
    const known = QUESTION_TYPES.map((type: QuestionType) => ({
      value: type as string,
      label: QUESTION_TYPE_LABELS[type],
    }));
    const extras = [...present]
      .filter((type) => !(QUESTION_TYPES as readonly string[]).includes(type))
      .map((type) => ({ value: type, label: type }));
    return [...known, ...extras];
  }, [questions]);

  function isFavorited(question: QuestionListItem): boolean {
    return favorites[question.id] ?? question.favorited;
  }

  const filtered = useMemo(
    () =>
      questions.filter((question) => {
        if (favoriteFilter === 'favorited' && !isFavorited(question)) return false;
        if (documentFilter !== 'all' && question.documentId !== Number(documentFilter)) return false;
        if (typeFilter !== 'all' && question.type !== typeFilter) return false;
        if (!matchesTags(tagsByItem, question.id, selectedTags)) return false;
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [questions, documentFilter, typeFilter, favoriteFilter, favorites, tagsByItem, selectedTags],
  );

  const favoriteCount = questions.filter((question) => isFavorited(question)).length;

  const untaggedVisible = useMemo(
    () =>
      filtered
        .filter((question) => (tagsByItem[question.id] ?? []).length === 0)
        .map((question) => ({
          id: question.id,
          label: question.stem.length > 60 ? `${question.stem.slice(0, 60)}…` : question.stem,
        })),
    [filtered, tagsByItem],
  );

  const visibleSelected = useMemo(
    () => filtered.filter((question) => selected.includes(question.id)).map((question) => question.id),
    [filtered, selected],
  );
  const allSelected = filtered.length > 0 && visibleSelected.length === filtered.length;

  const groups = useMemo(() => {
    const map = new Map<
      number,
      {
        documentId: number;
        filename: string;
        displayName: string;
        documentDeleted: boolean;
        items: QuestionListItem[];
      }
    >();

    for (const question of filtered) {
      const document = documents.find((item) => item.id === question.documentId);
      const group = map.get(question.documentId) ?? {
        documentId: question.documentId,
        filename: question.filename,
        displayName: document ? displayName(document) : question.filename,
        documentDeleted: question.documentDeleted,
        items: [],
      };
      group.items.push(question);
      map.set(question.documentId, group);
    }

    return [...map.values()];
  }, [filtered, documents]);

  const selectedDocument = documents.find((document) => String(document.id) === generatorDoc);
  const selectedPublishedCount = selectedDocument
    ? (knowledgeCounts[selectedDocument.id] ?? 0)
    : 0;
  const generateBatches = Math.max(1, Math.ceil(selectedPublishedCount / BATCH_SIZE));
  const generateTotal = generateTypes.reduce(
    (sum, type) => sum + (Number.isFinite(typeCounts[type]) ? typeCounts[type] : 0),
    0,
  );
  const maxGenerateTotal = generateBatches * 12;

  function toggleGenerateType(type: QuestionType) {
    setGenerateTypes((current) => {
      if (current.includes(type)) return current.filter((value) => value !== type);
      return QUESTION_TYPES.filter((item) => item === type || current.includes(item));
    });
    setTypeCounts((current) => ({ ...current, [type]: current[type] > 0 ? current[type] : 2 }));
  }

  const publishedCount = filtered.filter((question) => question.status === 'published').length;

  async function mutate(id: number, method: 'PATCH' | 'DELETE', body?: unknown): Promise<void> {
    setBusyId(id);
    setError(null);

    try {
      const response = await fetch(`/api/questions/${id}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `操作失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyId(null);
    }
  }

  async function runBatch(action: 'publish' | 'draft' | 'delete'): Promise<void> {
    if (visibleSelected.length === 0) return;
    if (action === 'delete' && !window.confirm(`删除选中的 ${visibleSelected.length} 道习题？`)) {
      return;
    }

    setBatchBusy(true);
    setError(null);

    try {
      const response = await fetch('/api/questions/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: visibleSelected, action }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `批量操作失败（HTTP ${response.status}）。`);
        return;
      }

      setSelected([]);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBatchBusy(false);
    }
  }

  function toggleSelection(id: number, checked: boolean) {
    setSelected((current) => (checked ? [...current, id] : current.filter((value) => value !== id)));
  }

  async function toggleFavorite(question: QuestionListItem) {
    const previous = isFavorited(question);
    const next = !previous;

    setFavoriteBusyId(question.id);
    setError(null);
    setFavorites((current) => ({ ...current, [question.id]: next }));

    try {
      const response = await fetch(`/api/questions/${question.id}/favorite`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ favorited: next }),
      });
      const data = (await response.json().catch(() => null)) as ApiResponse | null;

      if (!response.ok || !data?.ok) {
        setFavorites((current) => ({ ...current, [question.id]: previous }));
        setError(data?.error ?? `收藏失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setFavorites((current) => ({ ...current, [question.id]: previous }));
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setFavoriteBusyId(null);
    }
  }

  function toggleCollapsed(documentId: number) {
    setCollapsed((current) =>
      current.includes(documentId)
        ? current.filter((value) => value !== documentId)
        : [...current, documentId],
    );
  }

  async function startGeneration() {
    if (!selectedDocument) {
      setGeneratorError('请先选择要生成习题的文档。');
      return;
    }
    if (selectedPublishedCount === 0) {
      setGeneratorError('该文档还没有已发布知识点，请先在知识库发布。');
      return;
    }
    if (generateTypes.length === 0) {
      setGeneratorError('请至少选择一种题型。');
      return;
    }
    const invalidType = generateTypes.find(
      (type) =>
        !Number.isInteger(typeCounts[type]) || typeCounts[type] < 1 || typeCounts[type] > 20,
    );
    if (invalidType) {
      setGeneratorError(`「${QUESTION_TYPE_LABELS[invalidType]}」的数量需为 1–20 的整数。`);
      return;
    }
    const totalRequested = generateTypes.reduce((sum, type) => sum + typeCounts[type], 0);
    if (totalRequested > generateBatches * 12) {
      setGeneratorError(
        `本文档已发布知识点可分 ${generateBatches} 批，每批最多 12 题，总题数上限为 ${generateBatches * 12} 题。`,
      );
      return;
    }
    const typesPayload = generateTypes.map((type) => ({ type, count: typeCounts[type] }));

    setRunning(true);
    setGeneratorError(null);
    setSummary(null);

    let startBatch = 0;
    let totalBatches = Math.max(1, Math.ceil(selectedPublishedCount / BATCH_SIZE));
    let generated = 0;
    let skipped = 0;

    try {
      const taskResponse = await fetch(
        `/api/documents/${selectedDocument.id}/tasks?kind=generate_questions`,
      );
      const taskData = (await taskResponse.json().catch(() => null)) as
        | { ok?: boolean; task?: { status: string; nextBatch: number; totalBatches: number } }
        | null;
      if (
        taskData?.task &&
        taskData.task.status !== 'completed' &&
        taskData.task.nextBatch < taskData.task.totalBatches
      ) {
        startBatch = taskData.task.nextBatch;
        totalBatches = taskData.task.totalBatches;
      }

      for (let batch = startBatch; batch < totalBatches; batch += 1) {
        setProgress({ current: batch + 1, total: totalBatches });

        const response = await fetch(
          `/api/documents/${selectedDocument.id}/questions/generate`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ batchIndex: batch, types: typesPayload }),
          },
        );
        const data = (await response.json().catch(() => null)) as GenerateResponse | null;

        if (!response.ok || !data?.ok) {
          setGeneratorError(
            data?.error ?? `第 ${batch + 1} 批生成失败（HTTP ${response.status}）。`,
          );
          return;
        }

        generated += data.generated ?? 0;
        skipped += data.skipped ?? 0;
      }

      setSummary({ generated, skipped });
      setGeneratorOpen(false);
      router.refresh();
    } catch {
      setGeneratorError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }

  const favoriteTabClass = (active: boolean) =>
    `inline-flex h-8 items-center gap-1 rounded-control border px-3 text-meta transition-colors ${
      active
        ? 'border-brand bg-brand text-brand-contrast'
        : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
    }`;

  return (
    <div>
      <div role="tablist" aria-label="收藏筛选" className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-selected={favoriteFilter === 'all'}
          onClick={() => setFavoriteFilter('all')}
          className={favoriteTabClass(favoriteFilter === 'all')}
        >
          全部 <span className="opacity-80">{questions.length}</span>
        </button>
        <button
          type="button"
          aria-selected={favoriteFilter === 'favorited'}
          onClick={() => setFavoriteFilter('favorited')}
          className={favoriteTabClass(favoriteFilter === 'favorited')}
        >
          已收藏 <span className="opacity-80">{favoriteCount}</span>
        </button>
      </div>

      <section className="mt-4 app-card app-card-pad" aria-labelledby="generate-main-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="generate-main-heading" className="app-subheading">
              生成习题
            </h2>
            <p className="mt-1 text-body app-muted">
              选择一份资料后按已发布知识点分批生成；结果进入下方对应分组等待审核。
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setGeneratorOpen((value) => !value);
              setGeneratorError(null);
            }}
            className="app-btn app-btn-primary control-lg"
          >
            {generatorOpen ? '收起表单' : 'AI 生成习题'}
          </button>
        </div>

        {generatorOpen ? (
          <div className="mt-4 rounded-control border border-line bg-canvas p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="generate-document" className="block text-body font-medium text-ink">
                  选择文档
                </label>
                <select
                  id="generate-document"
                  value={generatorDoc}
                  onChange={(event) => setGeneratorDoc(event.target.value)}
                  className="control-lg mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink"
                >
                  <option value="">请选择文档</option>
                  {documents
                    .filter((document) => !document.deleted)
                    .map((document) => (
                      <option key={document.id} value={String(document.id)}>
                        {displayName(document)} · 已发布知识点 {knowledgeCounts[document.id] ?? 0} 条
                      </option>
                    ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void startGeneration()}
                disabled={running || !selectedDocument || selectedPublishedCount === 0}
                className="app-btn app-btn-primary control-lg"
              >
                {running ? '生成中…' : '开始生成'}
              </button>
            </div>
            <div className="mt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body font-medium text-ink">题型与数量</span>
                <span className="text-meta app-subtle">
                  已选 {generateTypes.length} 种 · 合计 {generateTotal} 题
                  {selectedDocument
                    ? ` · 可分 ${generateBatches} 批（总题数上限 ${maxGenerateTotal} 题）`
                    : ''}
                </span>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {QUESTION_TYPES.map((type) => {
                  const checked = generateTypes.includes(type);
                  return (
                    <div
                      key={type}
                      className={`flex items-center justify-between gap-2 rounded-control border px-3 py-2 transition-colors ${
                        checked ? 'border-brand/40 bg-brand/5' : 'border-line bg-surface'
                      }`}
                    >
                      <label className="flex min-w-0 cursor-pointer items-center gap-2 text-body text-ink">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleGenerateType(type)}
                          disabled={running}
                        />
                        {QUESTION_TYPE_LABELS[type]}
                      </label>
                      {checked ? (
                        <label className="flex shrink-0 items-center gap-1 text-meta app-subtle">
                          数量
                          <input
                            type="number"
                            min={1}
                            max={20}
                            step={1}
                            value={typeCounts[type]}
                            disabled={running}
                            onChange={(event) =>
                              setTypeCounts((current) => ({
                                ...current,
                                [type]: Number(event.target.value),
                              }))
                            }
                            aria-label={`${QUESTION_TYPE_LABELS[type]}数量`}
                            className="control-sm w-16 rounded-control border border-line-strong bg-surface px-2 text-center text-body text-ink"
                          />
                        </label>
                      ) : (
                        <span className="text-meta app-subtle">不出</span>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-meta app-subtle">
                只生成勾选的题型，未勾选的题型不会出现在结果中；每批最多 12 题，总题数会按批次自动分配。
              </p>
            </div>
            <p className="mt-2 text-meta app-subtle">
              生成会把所选文档的已发布知识点发送到你配置的模型服务商。
            </p>
            {generatorError ? (
              <p role="alert" className="mt-2 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
                {generatorError}
              </p>
            ) : null}
          </div>
        ) : null}

        <div aria-live="polite" className="mt-2 space-y-2 empty:mt-0">
          {progress ? (
            <p className="text-body app-muted">
              正在生成：第 {progress.current}/{progress.total} 批…
            </p>
          ) : null}
          {summary ? (
            <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
              本次生成完成：新增 {summary.generated} 条，跳过 {summary.skipped} 条。
            </p>
          ) : null}
        </div>
      </section>

      <div className="mt-4 rounded-card border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
            <span>
              共 {filtered.length} 道 · 已发布 {publishedCount} 道
            </span>
            {documentFilter !== 'all' || typeFilter !== 'all' ? <span>已应用筛选</span> : null}
          </div>
          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((value) => !value)}
            className="app-btn app-btn-secondary control-sm"
          >
            <span aria-hidden>{filtersOpen ? '▾' : '▸'}</span>
            筛选
          </button>
        </div>

        {filtersOpen ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="questions-document" className="block text-body font-medium text-ink">
                文档
              </label>
              <select
                id="questions-document"
                value={documentFilter}
                onChange={(event) => setDocumentFilter(event.target.value)}
                className="control-lg mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink"
              >
                <option value="all">全部文档</option>
                {documents.map((document) => (
                  <option key={document.id} value={String(document.id)}>
                    {displayName(document)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="questions-type" className="block text-body font-medium text-ink">
                题型
              </label>
              <select
                id="questions-type"
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value)}
                className="control-lg mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink"
              >
                <option value="all">全部题型</option>
                {typeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
              <TagFilterBar
                selected={selectedTags}
                onToggle={(tag) =>
                  setSelectedTags((current) =>
                    current.includes(tag)
                      ? current.filter((value) => value !== tag)
                      : [...current, tag],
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
          </div>
        ) : null}
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {filtered.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-control border border-line bg-surface px-3 py-2 text-meta app-muted">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) =>
                setSelected(event.target.checked ? filtered.map((question) => question.id) : [])
              }
            />
            全选
          </label>
          <span>已选 {visibleSelected.length} 道</span>
          <button
            type="button"
            disabled={visibleSelected.length === 0 || batchBusy}
            onClick={() => void runBatch('publish')}
            className="app-btn app-btn-secondary control-sm px-2"
          >
            批量发布
          </button>
          <button
            type="button"
            disabled={visibleSelected.length === 0 || batchBusy}
            onClick={() => void runBatch('draft')}
            className="app-btn app-btn-secondary control-sm px-2"
          >
            批量退回
          </button>
          <button
            type="button"
            disabled={visibleSelected.length === 0 || batchBusy}
            onClick={() => void runBatch('delete')}
            className="app-btn app-btn-danger control-sm px-2"
          >
            批量删除
          </button>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">没有匹配的习题</p>
          <p className="mt-1 text-body app-subtle">换个文档或题型筛选，或先在题库生成习题。</p>
        </div>
      ) : (
        groups.map((group) => {
          const groupPublished = group.items.filter((item) => item.status === 'published').length;
          const isCollapsed = collapsed.includes(group.documentId);

          return (
            <section key={group.documentId} className="mt-6" aria-label={group.displayName}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleCollapsed(group.documentId)}
                    className="app-btn app-btn-secondary control-sm px-2"
                  >
                    <span aria-hidden>{isCollapsed ? '▸' : '▾'}</span>
                    {isCollapsed ? '展开' : '收起'}
                  </button>
                  <h2 className="app-subheading break-all">{group.displayName}</h2>
                  <Badge tone="neutral">
                    {group.items.length} 道 · 已发布 {groupPublished} 道
                  </Badge>
                  {group.documentDeleted ? (
                    <Badge tone="warning">文档已删除</Badge>
                  ) : null}
                </div>
                {group.documentDeleted ? null : (
                  <Link
                    href={`/documents/${group.documentId}/practice`}
                    className="app-btn app-btn-primary control-sm"
                  >
                    进入答题
                  </Link>
                )}
              </div>

              {!isCollapsed ? (
                <ul className="mt-3 space-y-2">
                  {group.items.map((question) => {
                    const busy = busyId === question.id;

                    return (
                      <li
                        key={question.id}
                        className={`app-card app-card-pad relative overflow-hidden border-l-[3px] ${
                          question.status === 'published'
                            ? 'border-l-success/60'
                            : 'border-l-warning/70'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selected.includes(question.id)}
                              onChange={(event) => toggleSelection(question.id, event.target.checked)}
                              aria-label={`选择习题 ${question.id}`}
                            />
                            <Badge tone="accent">
                              {QUESTION_TYPE_LABELS[question.type] ?? question.type}
                            </Badge>
                            <Badge tone={question.status === 'published' ? 'success' : 'warning'}>
                              {question.status === 'published' ? '已发布' : '草稿'}
                            </Badge>
                          </div>
                          <AppLink
                            href={sourceHref(question.documentId, question.location)}
                            title="在原文中定位"
                            className="app-badge border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink"
                          >
                            {question.location}
                          </AppLink>
                          <TagEditor
                            itemType="question"
                            itemId={question.id}
                            tags={tagsByItem[question.id] ?? []}
                            onChange={(tags) => setItemTags(question.id, tags)}
                          />
                        </div>

                        <p className="mt-2 text-body leading-6 text-ink">
                          <LatexText text={question.stem} />
                        </p>

                        <p className="mt-1 text-meta app-subtle">来源知识点：{question.kpTitle}</p>

                        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                          <button
                            type="button"
                            aria-pressed={isFavorited(question)}
                            disabled={favoriteBusyId === question.id}
                            onClick={() => void toggleFavorite(question)}
                            className={
                              isFavorited(question)
                                ? 'inline-flex h-8 items-center rounded-control border border-warning-line bg-warning-surface px-3 text-meta text-warning disabled:opacity-60'
                                : 'inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60'
                            }
                          >
                            {isFavorited(question) ? '★ 已收藏' : '☆ 收藏'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void mutate(question.id, 'PATCH', {
                                status: question.status === 'published' ? 'draft' : 'published',
                              })
                            }
                            className="app-btn app-btn-secondary control-sm"
                          >
                            {question.status === 'published' ? '退回草稿' : '发布'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm('删除该习题？')) {
                                void mutate(question.id, 'DELETE');
                              }
                            }}
                            className="app-btn app-btn-danger control-sm"
                          >
                            删除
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
    </div>
  );
}
