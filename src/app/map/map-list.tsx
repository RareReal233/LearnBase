'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  SEARCH_CHANNEL_HINT,
  searchChannelLabel,
  type SearchChannel,
} from '@/lib/search/channel';

const GROUP_STATE_KEY = 'learnbase.map.list.groups';

export type MapListItem = {
  id: number;
  filename: string;
  mapId: number | null;
  subject: string | null;
  nodeCount: number;
  updatedAt: string | null;
  /** 章级聚合后的进度区间与掌握度；无地图时为 null。 */
  progress: {
    readingStart: number | null;
    readingEnd: number | null;
    review: number | null;
    practice: number | null;
  } | null;
};

type Props = {
  documents: MapListItem[];
  searchAvailable: boolean;
  searchChannel: SearchChannel | null;
};

type WizardStep = 'choose' | 'subject';

function readingPercent(
  progress: NonNullable<MapListItem['progress']>,
  unit: number,
): number | null {
  const { readingStart, readingEnd } = progress;
  if (readingStart === null || readingEnd === null) return null;
  if (unit < readingStart) return 0;
  const span = Math.max(1, readingEnd - readingStart + 1);
  return Math.round(((Math.min(unit, readingEnd) - readingStart + 1) / span) * 100);
}

function overallPercent(
  progress: NonNullable<MapListItem['progress']>,
  unit: number,
): number | null {
  const values = [readingPercent(progress, unit), progress.review, progress.practice].filter(
    (value): value is number => value !== null,
  );
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function MapList({ documents, searchAvailable, searchChannel }: Props) {
  const router = useRouter();
  const [readerUnits, setReaderUnits] = useState<Record<number, number>>({});

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<WizardStep>('choose');
  const [wizardDoc, setWizardDoc] = useState<MapListItem | null>(null);
  const [wizardSubject, setWizardSubject] = useState('');
  const [wizardEdition, setWizardEdition] = useState('');
  const [wizardHasCatalog, setWizardHasCatalog] = useState(false);
  const [wizardChapters, setWizardChapters] = useState<string[]>([]);
  const [wizardNotice, setWizardNotice] = useState<string | null>(null);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [useSearch, setUseSearch] = useState(false);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'built' | 'unbuilt'>('all');
  const [sortMode, setSortMode] = useState<'built' | 'updated' | 'name'>('built');
  const [groupBySubject, setGroupBySubject] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);

  function persistGroups(enabled: boolean, collapsed: string[]) {
    try {
      window.localStorage.setItem(
        GROUP_STATE_KEY,
        JSON.stringify({ enabled, collapsed }),
      );
    } catch {
      // localStorage 不可用时仅当前会话生效。
    }
  }

  function updateGroupBySubject(next: boolean) {
    setGroupBySubject(next);
    persistGroups(next, collapsedGroups);
  }

  function toggleGroup(subject: string) {
    const next = collapsedGroups.includes(subject)
      ? collapsedGroups.filter((value) => value !== subject)
      : [...collapsedGroups, subject];
    setCollapsedGroups(next);
    persistGroups(groupBySubject, next);
  }

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(GROUP_STATE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { enabled?: unknown; collapsed?: unknown };
      setGroupBySubject(Boolean(parsed.enabled));
      if (Array.isArray(parsed.collapsed)) {
        setCollapsedGroups(
          parsed.collapsed.filter((value): value is string => typeof value === 'string'),
        );
      }
    } catch {
      // 忽略损坏的分组状态。
    }
  }, []);

  const builtCount = useMemo(
    () => documents.filter((document) => document.mapId !== null).length,
    [documents],
  );

  const visibleDocuments = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const filtered = documents.filter((document) => {
      if (statusFilter === 'built' && document.mapId === null) return false;
      if (statusFilter === 'unbuilt' && document.mapId !== null) return false;
      if (keyword && !document.filename.toLowerCase().includes(keyword)) return false;
      return true;
    });

    const sorted = [...filtered];
    if (sortMode === 'name') {
      sorted.sort((a, b) => a.filename.localeCompare(b.filename, 'zh-Hans-CN'));
    } else if (sortMode === 'updated') {
      sorted.sort((a, b) => {
        if ((a.mapId !== null) !== (b.mapId !== null)) return a.mapId !== null ? -1 : 1;
        if (a.mapId !== null && b.mapId !== null) {
          return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || b.id - a.id;
        }
        return b.id - a.id;
      });
    }
    // 「有图优先」沿用服务端排序（有图 → 最近更新 → 文档 id）。
    return sorted;
  }, [documents, query, statusFilter, sortMode]);

  const subjectGroups = useMemo(() => {
    if (!groupBySubject) return null;
    const groups = new Map<string, MapListItem[]>();
    for (const document of visibleDocuments) {
      const key =
        document.mapId === null ? '未建图' : document.subject?.trim() || '未填写学科';
      const list = groups.get(key) ?? [];
      list.push(document);
      groups.set(key, list);
    }
    return [...groups.entries()].sort(([a], [b]) => {
      if ((a === '未建图') !== (b === '未建图')) return a === '未建图' ? 1 : -1;
      return a.localeCompare(b, 'zh-Hans-CN');
    });
  }, [visibleDocuments, groupBySubject]);

  // 阅读进度只存在 localStorage（按 documentId 记当前页/slide），列表在客户端汇总。
  useEffect(() => {
    const next: Record<number, number> = {};
    for (const document of documents) {
      if (document.mapId === null) continue;
      try {
        const raw = window.localStorage.getItem(`learnbase.reader.page.${document.id}`);
        const value = raw ? Number(raw) : NaN;
        if (Number.isInteger(value) && value > 0) next[document.id] = value;
      } catch {
        // localStorage 不可用时按无阅读记录处理。
      }
    }
    setReaderUnits(next);
  }, [documents]);

  function openWizard(document: MapListItem) {
    setWizardOpen(true);
    setWizardStep('choose');
    setWizardDoc(document);
    setWizardSubject(document.subject ?? '');
    setWizardEdition('');
    setWizardHasCatalog(false);
    setWizardChapters([]);
    setWizardNotice(null);
    setWizardError(null);
    setUseSearch(false);
  }

  async function startDetect() {
    if (!wizardDoc) return;
    setWizardBusy(true);
    setWizardError(null);
    try {
      const response = await fetch('/api/map/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'detect', documentId: wizardDoc.id }),
      });
      const data = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            hasCatalog?: boolean;
            subject?: string;
            edition?: string | null;
            chapters?: string[];
            error?: string;
          }
        | null;

      if (!response.ok || !data?.ok) {
        setWizardError(data?.error ?? `识别失败（HTTP ${response.status}）。`);
        return;
      }

      setWizardHasCatalog(Boolean(data.hasCatalog));
      setWizardChapters(data.chapters ?? []);
      setWizardSubject(data.subject ?? '');
      setWizardEdition(data.edition ?? '');
      setWizardNotice(
        data.hasCatalog
          ? `已识别目录（${(data.chapters ?? []).length} 个章）。请确认学科与版本后开始规划。`
          : '未从原文中识别出目录，请填写这份资料涉及的科目（与版本）后继续。',
      );
      setWizardStep('subject');
    } catch {
      setWizardError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setWizardBusy(false);
    }
  }

  async function startPlan() {
    if (!wizardDoc) return;
    const subject = wizardSubject.trim();
    if (!subject) {
      setWizardError('请填写资料所属学科。');
      return;
    }

    setWizardBusy(true);
    setWizardError(null);
    try {
      const response = await fetch('/api/map/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'plan',
          documentId: wizardDoc.id,
          subject,
          edition: wizardEdition.trim(),
          useSearch,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; mapId?: number; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.mapId) {
        setWizardError(data?.error ?? `规划失败（HTTP ${response.status}）。`);
        return;
      }

      setWizardOpen(false);
      router.push(`/map/${data.mapId}`);
      router.refresh();
    } catch {
      setWizardError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setWizardBusy(false);
    }
  }

  function renderDocumentRow(document: MapListItem) {
    const unit = readerUnits[document.id] ?? 0;
    const overall = document.progress ? overallPercent(document.progress, unit) : null;
    return (
      <li
        key={document.id}
        className="app-card app-card-hover flex flex-wrap items-center gap-3 px-4 py-3"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium text-ink">{document.filename}</p>
          <p className="mt-0.5 text-meta app-subtle">
            {document.mapId === null
              ? '未建图'
              : `${document.subject ?? '未填写学科'} · ${document.nodeCount} 个节点`}
          </p>
        </div>

        {document.mapId === null ? (
          <span className="shrink-0 rounded-full border border-line bg-canvas px-3 py-1 text-meta text-muted">
            未建图
          </span>
        ) : (
          <div className="flex w-40 shrink-0 items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-track">
              <div className="h-full bg-brand" style={{ width: `${overall ?? 0}%` }} />
            </div>
            <span className="w-10 text-right text-meta tabular-nums app-subtle">
              {overall === null ? '—' : `${overall}%`}
            </span>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-2">
          {document.mapId === null ? (
            <button
              type="button"
              onClick={() => openWizard(document)}
              className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85"
            >
              去建图
            </button>
          ) : (
            <>
              <Link
                href={`/map/${document.mapId}`}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85"
              >
                查看地图
              </Link>
              <button
                type="button"
                onClick={() => openWizard(document)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
              >
                重新建图
              </button>
            </>
          )}
        </div>
      </li>
    );
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
          资料 {documents.length} 份 · 已建图 {builtCount} 份
        </span>
        <span className="text-meta app-subtle">有地图的资料排在前面；点击「去建图」按资料生成路线。</span>
      </div>

      {documents.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索资料名"
            aria-label="搜索资料名"
            className="h-8 w-56 rounded-control border border-line-strong bg-surface px-2 text-meta text-ink"
          />
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as 'all' | 'built' | 'unbuilt')
            }
            aria-label="按建图状态筛选"
            className="h-8 rounded-control border border-line-strong bg-surface px-2 text-meta text-ink"
          >
            <option value="all">全部状态</option>
            <option value="built">已建图</option>
            <option value="unbuilt">未建图</option>
          </select>
          <select
            value={sortMode}
            onChange={(event) => setSortMode(event.target.value as 'built' | 'updated' | 'name')}
            aria-label="排序方式"
            className="h-8 rounded-control border border-line-strong bg-surface px-2 text-meta text-ink"
          >
            <option value="built">有图优先</option>
            <option value="updated">最近更新</option>
            <option value="name">名称 A→Z</option>
          </select>
          <label className="inline-flex items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5 py-1.5 text-meta text-muted">
            <input
              type="checkbox"
              checked={groupBySubject}
              onChange={(event) => updateGroupBySubject(event.target.checked)}
            />
            按学科分组
          </label>
          <span className="text-meta app-subtle">
            显示 {visibleDocuments.length} / 共 {documents.length}
          </span>
        </div>
      ) : null}

      {documents.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">还没有资料</p>
          <p className="mt-1 text-body app-subtle">
            先到资料库导入 PDF / PPT / DOCX / Markdown，再回来建图。
          </p>
          <Link
            href="/documents"
            className="mt-4 inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85"
          >
            去导入资料
          </Link>
        </div>
      ) : visibleDocuments.length === 0 ? (
        <p className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-10 text-center text-body app-subtle">
          没有符合条件的资料，调整搜索或筛选条件试试。
        </p>
      ) : subjectGroups ? (
        <div className="mt-3 space-y-5">
          {subjectGroups.map(([subject, docs]) => {
            const collapsed = collapsedGroups.includes(subject);
            return (
              <section key={subject}>
                <button
                  type="button"
                  aria-expanded={!collapsed}
                  onClick={() => toggleGroup(subject)}
                  className="flex w-full items-center gap-2 rounded-control px-1 py-1 text-left text-meta text-muted hover:text-ink"
                >
                  <span
                    className={`inline-block transition-transform ${collapsed ? '-rotate-90' : ''}`}
                    aria-hidden
                  >
                    ▾
                  </span>
                  <span className="font-medium">
                    {subject}（{docs.length}）
                  </span>
                  <span className="text-meta app-subtle">{collapsed ? '已折叠' : '收起'}</span>
                </button>
                {collapsed ? null : (
                  <ul className="mt-2 space-y-2">
                    {docs.map((document) => renderDocumentRow(document))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {visibleDocuments.map((document) => renderDocumentRow(document))}
        </ul>
      )}

      {wizardOpen && wizardDoc ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="app-pop w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-overlay">
            <h3 className="text-body font-semibold text-ink">建图向导</h3>
            <p className="mt-1 break-all text-meta app-subtle">资料：{wizardDoc.filename}</p>

            {wizardStep === 'choose' ? (
              <div className="mt-3 space-y-3">
                <p className="text-body app-muted">
                  第一步会用资料目录判断学科；若识别不到目录，会请你填写科目与版本。
                </p>
                {wizardDoc.mapId !== null ? (
                  <p className="rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-meta text-warning">
                    该资料已有地图；继续建图会覆盖原地图的节点与自定义位置。
                  </p>
                ) : null}
                {wizardError ? <p className="text-meta text-danger">{wizardError}</p> : null}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setWizardOpen(false)}
                    className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={wizardBusy}
                    onClick={() => void startDetect()}
                    className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
                  >
                    {wizardBusy ? '识别中…' : '开始建图'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <p className="rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted">
                  {wizardNotice}
                </p>
                <div>
                  <label htmlFor="wizard-subject" className="block text-body font-medium text-ink">
                    资料所属学科
                  </label>
                  <input
                    id="wizard-subject"
                    value={wizardSubject}
                    onChange={(event) => setWizardSubject(event.target.value)}
                    placeholder="如：高等数学"
                    className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="wizard-edition" className="block text-body font-medium text-ink">
                    版本（可选）
                  </label>
                  <input
                    id="wizard-edition"
                    value={wizardEdition}
                    onChange={(event) => setWizardEdition(event.target.value)}
                    placeholder="如：同济第七版"
                    className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                  />
                </div>
                <label className="flex items-start gap-2 rounded-control border border-line bg-canvas px-3 py-2 text-body text-ink">
                  <input
                    type="checkbox"
                    checked={useSearch}
                    disabled={!searchAvailable}
                    onChange={(event) => setUseSearch(event.target.checked)}
                    className="mt-1"
                  />
                  <span>
                    <span className="font-medium">网上检索（可选）</span>
                    <span className="mt-0.5 block text-meta app-subtle">
                      {searchAvailable
                        ? `当前通道：${searchChannelLabel(searchChannel)}。勾选后按科目/章节标题检索网课与资料摘要，仅发送派生文本；检索失败会自动降级为仅用模型知识。`
                        : `联网检索未配置：${SEARCH_CHANNEL_HINT}。`}
                    </span>
                  </span>
                </label>

                {wizardHasCatalog && wizardChapters.length > 0 ? (
                  <details className="rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted">
                    <summary className="cursor-pointer">已识别章节（{wizardChapters.length}）</summary>
                    <ul className="mt-2 list-inside list-disc space-y-1">
                      {wizardChapters.map((chapter) => (
                        <li key={chapter}>{chapter}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <p className="text-meta app-subtle">
                  第二步会把资料原文摘录发送到你配置的模型服务商，用于规划路线（不会生成资料之外的内容为节点）。
                </p>
                {wizardError ? <p className="text-meta text-danger">{wizardError}</p> : null}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={wizardBusy}
                    onClick={() => setWizardStep('choose')}
                    className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
                  >
                    上一步
                  </button>
                  <button
                    type="button"
                    disabled={wizardBusy}
                    onClick={() => void startPlan()}
                    className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
                  >
                    {wizardBusy ? '规划中…' : '开始规划'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
