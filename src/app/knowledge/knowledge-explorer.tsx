'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { KnowledgePanel } from '@/app/documents/[id]/knowledge-panel';
import { AiTagButton } from '@/components/ai-tag-button';
import { TagFilterBar, matchesTags, useItemTags } from '@/components/tag-controls';
import { BATCH_SIZE } from '@/lib/extract/types';
import type { ItemTag } from '@/lib/tags/constants';

type KnowledgePointItem = {
  id: number;
  documentId: number;
  filename: string;
  title: string;
  content: string;
  location: string;
  status: string;
  createdAt: string;
  documentDeleted: boolean;
};

type DocumentItem = {
  id: number;
  filename: string;
  groupAlias: string | null;
  passageCount: number;
  status: string;
};

type Props = {
  documents: DocumentItem[];
  points: KnowledgePointItem[];
  initialDocument: string;
  initialTags: ItemTag[];
  flashcardSourceIds: number[];
};

type Progress = { documentId: number; current: number; total: number };
type Summary = { documentId: number; extracted: number; skipped: number };
type FlashcardSummary = { generated: number; skipped: number; failed: number };

function displayName(document: DocumentItem): string {
  const alias = document.groupAlias?.trim();
  return alias ? alias : document.filename;
}

/** 知识库：分组展示、分组重命名与折叠，顶部统一 AI 抽取表单。 */
export function KnowledgeExplorer({
  documents,
  points,
  initialDocument,
  initialTags,
  flashcardSourceIds,
}: Props) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [documentFilter, setDocumentFilter] = useState(initialDocument);
  const [selectedTags, setSelectedTags] = useState<ItemTag[]>(initialTags);
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [aliasValue, setAliasValue] = useState('');
  const [aliasBusy, setAliasBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [generatorDoc, setGeneratorDoc] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [generatorError, setGeneratorError] = useState<string | null>(null);

  const [flashcardRunning, setFlashcardRunning] = useState(false);
  const [flashcardProgress, setFlashcardProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [flashcardSummary, setFlashcardSummary] = useState<FlashcardSummary | null>(null);
  const [flashcardError, setFlashcardError] = useState<string | null>(null);

  const keyword = query.trim().toLowerCase();
  const { tagsByItem, setItemTags } = useItemTags(
    'knowledge_point',
    points.map((point) => point.id),
  );

  const generatedFlashcardSet = useMemo(() => new Set(flashcardSourceIds), [flashcardSourceIds]);
  const pendingFlashcardPoints = useMemo(
    () => points.filter((point) => !generatedFlashcardSet.has(point.id)),
    [points, generatedFlashcardSet],
  );

  const groups = useMemo(() => {
    const scoped =
      documentFilter === 'all'
        ? documents
        : documents.filter((document) => String(document.id) === documentFilter);

    return scoped
      .map((document) => {
        const documentPoints = points.filter((point) => point.documentId === document.id);
        const filenameMatches =
          keyword.length > 0 &&
          (document.filename.toLowerCase().includes(keyword) ||
            displayName(document).toLowerCase().includes(keyword));
        const items = (
          keyword.length === 0
            ? documentPoints
            : documentPoints.filter(
                (point) =>
                  filenameMatches ||
                  point.title.toLowerCase().includes(keyword) ||
                  point.content.toLowerCase().includes(keyword),
              )
        ).filter((point) => matchesTags(tagsByItem, point.id, selectedTags));

        return { document, items, filenameMatches };
      })
      .filter((group) => keyword.length === 0 || group.filenameMatches || group.items.length > 0);
  }, [documents, points, documentFilter, keyword, tagsByItem, selectedTags]);

  const visibleCount = groups.reduce((sum, group) => sum + group.items.length, 0);

  const untaggedVisible = useMemo(
    () =>
      groups
        .flatMap((group) => group.items)
        .filter((point) => (tagsByItem[point.id] ?? []).length === 0)
        .map((point) => ({ id: point.id, label: point.title })),
    [groups, tagsByItem],
  );

  const selectedDocument = documents.find((document) => String(document.id) === generatorDoc);

  function toggleCollapsed(documentId: number) {
    setCollapsed((current) =>
      current.includes(documentId)
        ? current.filter((value) => value !== documentId)
        : [...current, documentId],
    );
  }

  function startEditAlias(document: DocumentItem) {
    setEditingId(document.id);
    setAliasValue(document.groupAlias ?? '');
    setError(null);
  }

  async function saveAlias(documentId: number) {
    setAliasBusy(true);
    setError(null);

    try {
      const response = await fetch(`/api/documents/${documentId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ groupAlias: aliasValue.trim() || null }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `重命名失败（HTTP ${response.status}）。`);
        return;
      }

      setEditingId(null);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setAliasBusy(false);
    }
  }

  async function startExtraction() {
    if (!selectedDocument) {
      setGeneratorError('请先选择要抽取的文档。');
      return;
    }
    if (selectedDocument.passageCount === 0) {
      setGeneratorError('该文档没有可抽取的原文段落。');
      return;
    }

    setRunning(true);
    setGeneratorError(null);
    setSummary(null);
    setDocumentFilter(String(selectedDocument.id));
    setQuery('');
    setCollapsed((current) => current.filter((value) => value !== selectedDocument.id));

    let startBatch = 0;
    let totalBatches = Math.max(1, Math.ceil(selectedDocument.passageCount / BATCH_SIZE));
    let extracted = 0;
    let skipped = 0;

    try {
      // 续跑：读取上次未完成的任务。
      const taskResponse = await fetch(
        `/api/documents/${selectedDocument.id}/tasks?kind=extract`,
      );
      const taskData = (await taskResponse.json().catch(() => null)) as
        | { ok?: boolean; task?: { status: string; nextBatch: number; totalBatches: number } }
        | null;
      if (taskData?.task && taskData.task.status !== 'completed' && taskData.task.nextBatch < taskData.task.totalBatches) {
        startBatch = taskData.task.nextBatch;
        totalBatches = taskData.task.totalBatches;
      }

      for (let batch = startBatch; batch < totalBatches; batch += 1) {
        setProgress({ documentId: selectedDocument.id, current: batch + 1, total: totalBatches });

        const response = await fetch(`/api/documents/${selectedDocument.id}/extract`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ batchIndex: batch }),
        });
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; extracted?: number; skipped?: number; error?: string }
          | null;

        if (!response.ok || !data?.ok) {
          setGeneratorError(
            data?.error ?? `第 ${batch + 1} 批抽取失败（HTTP ${response.status}）。`,
          );
          return;
        }

        extracted += data.extracted ?? 0;
        skipped += data.skipped ?? 0;
      }

      setSummary({ documentId: selectedDocument.id, extracted, skipped });
      setGeneratorOpen(false);
      router.refresh();
    } catch {
      setGeneratorError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }

  async function startAllFlashcards() {
    if (pendingFlashcardPoints.length === 0) {
      setFlashcardError('所有知识点都已生成闪卡。');
      setFlashcardSummary(null);
      return;
    }

    setFlashcardRunning(true);
    setFlashcardError(null);
    setFlashcardSummary(null);

    let generated = 0;
    let skipped = 0;
    let failed = 0;
    const total = pendingFlashcardPoints.length;

    try {
      for (let index = 0; index < pendingFlashcardPoints.length; index += 1) {
        const point = pendingFlashcardPoints[index];
        setFlashcardProgress({ current: index + 1, total });

        try {
          const response = await fetch('/api/flashcards/generate', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ target: 'knowledge', knowledgePointId: point.id }),
          });
          const data = (await response.json().catch(() => null)) as
            | { ok?: boolean; skipped?: boolean; error?: string }
            | null;

          if (!response.ok || !data?.ok) {
            failed += 1;
            continue;
          }

          if (data.skipped) skipped += 1;
          else generated += 1;
        } catch {
          failed += 1;
        }
      }

      setFlashcardSummary({ generated, skipped, failed });
      router.refresh();
    } finally {
      setFlashcardRunning(false);
      setFlashcardProgress(null);
    }
  }

  return (
    <div>
      <section className="mt-5 app-card app-card-pad" aria-labelledby="extract-main-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="extract-main-heading" className="app-subheading">
              生成知识点
            </h2>
            <p className="mt-1 text-body app-muted">
              选择一份资料后按原文分批抽取；进度与结果会显示在对应资料分组内。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void startAllFlashcards()}
              disabled={flashcardRunning}
              className="inline-flex h-10 items-center rounded-control border border-line-strong bg-surface px-4 text-body font-medium text-ink transition-colors hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-60"
            >
              {flashcardRunning
                ? '生成闪卡中…'
                : `全部生成闪卡（${pendingFlashcardPoints.length}）`}
            </button>
            <button
              type="button"
              onClick={() => {
                setGeneratorOpen((value) => !value);
                setGeneratorError(null);
              }}
              className="inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {generatorOpen ? '收起表单' : 'AI 抽取知识点'}
            </button>
          </div>
        </div>

        {flashcardProgress ? (
          <p className="mt-3 rounded-control border border-accent-line bg-accent-surface px-3 py-2 text-body text-accent">
            正在生成闪卡：{flashcardProgress.current}/{flashcardProgress.total}…
          </p>
        ) : null}

        {flashcardSummary ? (
          <p className="mt-3 rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
            本次生成闪卡完成：新增 {flashcardSummary.generated} 张，跳过{' '}
            {flashcardSummary.skipped} 张
            {flashcardSummary.failed > 0 ? `，失败 ${flashcardSummary.failed} 张` : ''}。
          </p>
        ) : null}

        {flashcardError ? (
          <p role="alert" className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {flashcardError}
          </p>
        ) : null}

        {generatorOpen ? (
          <div className="mt-4 rounded-control border border-line bg-canvas p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="extract-document" className="block text-body font-medium text-ink">
                  选择文档
                </label>
                <select
                  id="extract-document"
                  value={generatorDoc}
                  onChange={(event) => setGeneratorDoc(event.target.value)}
                  className="mt-2 block h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <option value="">请选择文档</option>
                  {documents.map((document) => (
                    <option key={document.id} value={String(document.id)}>
                      {displayName(document)} · {document.passageCount} 段
                      {document.passageCount === 0 ? '（无可抽取段落）' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void startExtraction()}
                disabled={running || !selectedDocument || selectedDocument.passageCount === 0}
                className="inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {running ? '抽取中…' : '开始抽取'}
              </button>
            </div>
            <p className="mt-2 text-meta app-subtle">
              抽取会把所选文档的原文发送到你配置的模型服务商。
            </p>
            {generatorError ? (
              <p role="alert" className="mt-2 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
                {generatorError}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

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
                  {displayName(document)}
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
        <div className="mt-3">
          <TagFilterBar
            selected={selectedTags}
            onToggle={(tag) =>
              setSelectedTags((current) =>
                current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag],
              )
            }
            onClear={() => setSelectedTags([])}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-meta app-subtle">
            共 {points.length} 条知识点，当前显示 {visibleCount} 条
          </p>
          <AiTagButton
            itemType="knowledge_point"
            candidates={untaggedVisible}
            tagsByItem={tagsByItem}
            onApplied={(id, tags) => setItemTags(id, tags)}
          />
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
          {error}
        </p>
      ) : null}

      {groups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">没有匹配的知识点</p>
          <p className="mt-1 text-body app-subtle">换个关键词或文档筛选试试。</p>
        </div>
      ) : (
        groups.map((group) => {
          const isCollapsed = collapsed.includes(group.document.id);
          const isEditing = editingId === group.document.id;
          const groupProgress =
            progress && progress.documentId === group.document.id ? progress : null;
          const groupSummary =
            summary && summary.documentId === group.document.id ? summary : null;

          return (
            <section key={group.document.id} className="mt-6" aria-label={displayName(group.document)}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleCollapsed(group.document.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-control border border-line-strong bg-surface px-2 text-meta text-muted hover:bg-canvas hover:text-ink"
                  >
                    <span aria-hidden>{isCollapsed ? '▸' : '▾'}</span>
                    {isCollapsed ? '展开' : '收起'}
                  </button>

                  {isEditing ? (
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <input
                        value={aliasValue}
                        onChange={(event) => setAliasValue(event.target.value)}
                        maxLength={80}
                        placeholder="分组显示名（留空恢复文件名）"
                        aria-label="分组显示名"
                        className="h-8 w-56 rounded-control border border-line-strong bg-surface px-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      />
                      <button
                        type="button"
                        disabled={aliasBusy}
                        onClick={() => void saveAlias(group.document.id)}
                        className="inline-flex h-8 items-center rounded-control bg-brand px-3 text-meta text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        disabled={aliasBusy}
                        onClick={() => setEditingId(null)}
                        className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <>
                      <h2 className="app-subheading break-all">{displayName(group.document)}</h2>
                      <button
                        type="button"
                        onClick={() => startEditAlias(group.document)}
                        title="重命名分组显示名（不影响原文件名）"
                        className="rounded-control border border-line-strong bg-surface px-2 py-0.5 text-meta text-muted hover:bg-canvas hover:text-ink"
                      >
                        重命名
                      </button>
                    </>
                  )}

                  <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                    {group.items.length} 条
                    {group.document.status === 'original_only' ? ' · 仅原文' : ''}
                  </span>
                  {group.document.id > 0 && group.items.some((item) => item.documentDeleted) ? (
                    <span className="rounded-full border border-warning-line bg-warning-surface px-3 py-1 text-meta text-warning">
                      文档已删除
                    </span>
                  ) : null}
                </div>
              </div>

              {groupProgress ? (
                <p className="mt-2 rounded-control border border-accent-line bg-accent-surface px-3 py-2 text-body text-accent">
                  正在抽取：第 {groupProgress.current}/{groupProgress.total} 批…
                </p>
              ) : null}

              {groupSummary ? (
                <p className="mt-2 rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
                  本次抽取完成：新增 {groupSummary.extracted} 条，跳过 {groupSummary.skipped} 条。
                </p>
              ) : null}

              {!isCollapsed ? (
                <div className="mt-3">
                  <KnowledgePanel
                    documentId={group.document.id}
                    points={group.items}
                    generatedFlashcardIds={flashcardSourceIds}
                    tagsByItem={tagsByItem}
                    onTagsChange={setItemTags}
                  />
                </div>
              ) : null}
            </section>
          );
        })
      )}
    </div>
  );
}
