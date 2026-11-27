'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type DragEvent } from 'react';
import type {
  LearningMap,
  LocationOption,
  MapLevel,
  MapNodeRecord,
  MapSummary,
} from '@/lib/map/repository';
import { locationToFocusToken } from '@/lib/source-location';

type DocumentOption = { id: number; filename: string };

type Props = {
  maps: MapSummary[];
  map: LearningMap | null;
  documents: DocumentOption[];
  searchAvailable: boolean;
  locations: LocationOption[];
};

type WizardStep = 'choose' | 'subject';

type AddTarget = {
  parentId: number | null;
  parentTitle: string | null;
  level: MapLevel;
};

const LEVEL_LABELS: Record<MapLevel, string> = {
  chapter: '章',
  section: '节',
  subsection: '小节',
};

const ITEM_TYPE_LABELS = {
  knowledge: '知识点',
  question: '题目',
  flashcard: '闪卡',
} as const;

const DIFFICULTY_OPTIONS = [1, 2, 3, 4, 5];

function sortByOrdinal(nodes: MapNodeRecord[]): MapNodeRecord[] {
  return [...nodes].sort((a, b) => a.ordinal - b.ordinal || a.id - b.id);
}

/** 阅读进度：localStorage 当前页相对节点页码区间的比例；无阅读记录按 0 计。 */
function readingPercent(node: MapNodeRecord, readerUnit: number | null): number | null {
  const { readingStart, readingEnd } = node.progress;
  if (readingStart === null || readingEnd === null) return null;
  const unit = readerUnit ?? 0;
  if (unit < readingStart) return 0;
  const span = Math.max(1, readingEnd - readingStart + 1);
  return Math.round(((Math.min(unit, readingEnd) - readingStart + 1) / span) * 100);
}

function overallPercent(node: MapNodeRecord, readerUnit: number | null): number | null {
  const values = [
    readingPercent(node, readerUnit),
    node.progress.review,
    node.progress.practice,
  ].filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function MiniProgress({ node, readerUnit }: { node: MapNodeRecord; readerUnit: number | null }) {
  const reading = readingPercent(node, readerUnit);
  const overall = overallPercent(node, readerUnit);
  const rows: Array<{ label: string; value: number | null; color: string }> = [
    { label: '阅读', value: reading, color: 'bg-brand' },
    { label: '复习', value: node.progress.review, color: 'bg-accent' },
    { label: '习题', value: node.progress.practice, color: 'bg-warning' },
  ];

  return (
    <div className="mt-1 space-y-0.5">
      <div className="flex items-center justify-between text-meta">
        <span className="app-subtle">总体</span>
        <span className="text-ink">{overall === null ? '—' : `${overall}%`}</span>
      </div>
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-1 text-meta">
          <span className="w-6 shrink-0 app-subtle">{row.label}</span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-canvas">
            <div className={`h-full ${row.color}`} style={{ width: `${row.value ?? 0}%` }} />
          </div>
          <span className="w-8 text-right app-subtle">
            {row.value === null ? '—' : `${row.value}%`}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * 下一步建议口径：按章顺序找第一个未自判完成、且尚未全部完成的章，
 * 在该章下按顺序取第一个未完成且总体进度 < 100% 的节/小节；没有子节点时取该章本身。
 */
function findNextNode(nodes: MapNodeRecord[], readerUnit: number | null): MapNodeRecord | null {
  const childrenOf = (parentId: number | null) =>
    sortByOrdinal(nodes.filter((node) => node.parentId === parentId));

  const collectDescendants = (parentId: number): MapNodeRecord[] => {
    const result: MapNodeRecord[] = [];
    for (const child of childrenOf(parentId)) {
      result.push(child, ...collectDescendants(child.id));
    }
    return result;
  };

  for (const chapter of childrenOf(null)) {
    if (chapter.doneByUser) continue;
    const descendants = collectDescendants(chapter.id);
    const candidate =
      descendants.find(
        (node) => !node.doneByUser && (overallPercent(node, readerUnit) ?? 0) < 100,
      ) ?? descendants.find((node) => !node.doneByUser);
    if (candidate) return candidate;
    if ((overallPercent(chapter, readerUnit) ?? 0) < 100) return chapter;
  }

  return null;
}

function nodeTitleHref(node: MapNodeRecord): string | null {
  if (!node.documentId || !node.location) return null;
  const token = locationToFocusToken(node.location);
  return token
    ? `/documents/${node.documentId}?focus=${encodeURIComponent(token)}`
    : `/documents/${node.documentId}`;
}

function difficultyClass(value: number): string {
  if (value <= 2) return 'border-success-line bg-success-surface text-success';
  if (value === 3) return 'border-warning-line bg-warning-surface text-warning';
  return 'border-danger-line bg-danger-surface text-danger';
}

export function MapWorkspace({ maps, map, documents, searchAvailable, locations }: Props) {
  const router = useRouter();

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<WizardStep>('choose');
  const [wizardDoc, setWizardDoc] = useState('');
  const [wizardSubject, setWizardSubject] = useState('');
  const [wizardEdition, setWizardEdition] = useState('');
  const [wizardHasCatalog, setWizardHasCatalog] = useState(false);
  const [wizardChapters, setWizardChapters] = useState<string[]>([]);
  const [wizardNotice, setWizardNotice] = useState<string | null>(null);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [useSearch, setUseSearch] = useState(false);

  const [resourceLevel, setResourceLevel] = useState<MapLevel>('chapter');
  const [resourceBusy, setResourceBusy] = useState(false);
  const [resourceNotice, setResourceNotice] = useState<string | null>(null);
  const [resourceTarget, setResourceTarget] = useState<MapNodeRecord | null>(null);

  const [editTarget, setEditTarget] = useState<MapNodeRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [addTarget, setAddTarget] = useState<AddTarget | null>(null);
  const [addTitle, setAddTitle] = useState('');
  const [addDifficulty, setAddDifficulty] = useState('3');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [drag, setDrag] = useState<{ id: number; parentId: number | null } | null>(null);

  const [readerUnit, setReaderUnit] = useState<number | null>(null);

  const [bindTarget, setBindTarget] = useState<MapNodeRecord | null>(null);
  const [bindLoading, setBindLoading] = useState(false);
  const [bindSuggestions, setBindSuggestions] = useState<
    Array<{
      nodeId: number;
      nodeTitle: string;
      itemType: 'knowledge' | 'question' | 'flashcard';
      itemId: number;
      itemTitle: string;
      reason: string;
    }>
  >([]);
  const [bindSelected, setBindSelected] = useState<string[]>([]);
  const [bindError, setBindError] = useState<string | null>(null);
  const [bindApplyBusy, setBindApplyBusy] = useState(false);

  const [bindingTarget, setBindingTarget] = useState<MapNodeRecord | null>(null);

  const nodes = map?.nodes ?? [];
  const chapters = useMemo(() => sortByOrdinal(nodes.filter((node) => node.level === 'chapter')), [nodes]);
  const nextNode = useMemo(() => findNextNode(nodes, readerUnit), [nodes, readerUnit]);

  const mapIds = useMemo(() => new Set(maps.map((item) => item.documentId)), [maps]);

  // 阅读进度来自阅读页写入的 localStorage（按文档记录当前页/slide）。
  useEffect(() => {
    if (!map) {
      setReaderUnit(null);
      return;
    }
    try {
      const raw = window.localStorage.getItem(`learnbase.reader.page.${map.documentId}`);
      const value = raw ? Number(raw) : NaN;
      setReaderUnit(Number.isInteger(value) && value > 0 ? value : null);
    } catch {
      setReaderUnit(null);
    }
  }, [map?.documentId, map?.updatedAt]);

  function openWizard() {
    setWizardOpen(true);
    setWizardStep('choose');
    setWizardDoc(map ? String(map.documentId) : documents[0] ? String(documents[0].id) : '');
    setWizardSubject('');
    setWizardEdition('');
    setWizardHasCatalog(false);
    setWizardChapters([]);
    setWizardNotice(null);
    setWizardError(null);
    setUseSearch(false);
  }

  async function startDetect() {
    const documentId = Number(wizardDoc);
    if (!Number.isInteger(documentId) || documentId <= 0) {
      setWizardError('请先选择要建图的资料。');
      return;
    }

    setWizardBusy(true);
    setWizardError(null);
    try {
      const response = await fetch('/api/map/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'detect', documentId }),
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
    const documentId = Number(wizardDoc);
    const subject = wizardSubject.trim();
    if (!Number.isInteger(documentId) || documentId <= 0) {
      setWizardError('请先选择要建图的资料。');
      return;
    }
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
          documentId,
          subject,
          edition: wizardEdition.trim(),
          useSearch,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            mapId?: number;
            nodeCount?: number;
            searchNotice?: string | null;
            error?: string;
          }
        | null;

      if (!response.ok || !data?.ok || !data.mapId) {
        setWizardError(data?.error ?? `规划失败（HTTP ${response.status}）。`);
        return;
      }

      setWizardOpen(false);
      setNotice(data.searchNotice ?? null);
      router.push(`/map?map=${data.mapId}`);
      router.refresh();
    } catch {
      setWizardError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setWizardBusy(false);
    }
  }

  async function callNodes(
    method: 'POST' | 'PATCH' | 'DELETE',
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    if (!map) return null;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/nodes`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as
        | (Record<string, unknown> & { ok?: boolean; error?: string })
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `操作失败（HTTP ${response.status}）。`);
        return null;
      }
      router.refresh();
      return data;
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
      return null;
    } finally {
      setBusy(false);
    }
  }

  function openAdd(parent: MapNodeRecord | null, level: MapLevel) {
    setAddTarget({ parentId: parent?.id ?? null, parentTitle: parent?.title ?? null, level });
    setAddTitle('');
    setAddDifficulty('3');
    setAddError(null);
  }

  async function submitAdd() {
    if (!addTarget) return;
    const title = addTitle.trim();
    if (!title) {
      setAddError('请填写节点名称。');
      return;
    }

    setAddBusy(true);
    setAddError(null);
    try {
      const response = await callNodes('POST', {
        parentId: addTarget.parentId,
        level: addTarget.level,
        title,
        difficulty: Number(addDifficulty),
      });
      if (response) setAddTarget(null);
    } finally {
      setAddBusy(false);
    }
  }

  function openEdit(node: MapNodeRecord) {
    setEditTarget(node);
    setEditTitle(node.title);
    setEditLocation(node.location ?? '');
    setEditError(null);
  }

  async function saveEdit() {
    if (!editTarget) return;
    const title = editTitle.trim();
    if (!title) {
      setEditError('节点名称不能为空。');
      return;
    }

    setEditBusy(true);
    setEditError(null);
    try {
      const response = await callNodes('PATCH', {
        nodeId: editTarget.id,
        title,
        location: editLocation,
      });
      if (response) setEditTarget(null);
    } finally {
      setEditBusy(false);
    }
  }

  /** 按层级分批（默认章级）搜索外部资源；失败只提示，不影响地图。 */
  async function searchResources() {
    if (!map) return;
    if (!searchAvailable) {
      setResourceNotice('联网检索未开启或未配置 API Key，请先到设置页配置。');
      return;
    }

    const targets = nodes.filter((node) => node.level === resourceLevel);
    if (targets.length === 0) {
      setResourceNotice('当前层级没有可检索的节点。');
      return;
    }

    setResourceBusy(true);
    setResourceNotice(null);
    setError(null);

    const groups = new Map<string, number[]>();
    for (const node of targets) {
      const key = resourceLevel === 'chapter' ? 'root' : String(node.parentId);
      const list = groups.get(key) ?? [];
      list.push(node.id);
      groups.set(key, list);
    }

    let added = 0;
    let failed = 0;
    let failure: string | null = null;

    try {
      for (const ids of groups.values()) {
        for (let index = 0; index < ids.length; index += 20) {
          const slice = ids.slice(index, index + 20);
          const response = await fetch(`/api/map/${map.id}/resources`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ level: resourceLevel, nodeIds: slice }),
          });
          const data = (await response.json().catch(() => null)) as
            | { ok?: boolean; added?: number; failed?: number; error?: string }
            | null;
          if (!response.ok || !data?.ok) {
            failure = data?.error ?? `检索失败（HTTP ${response.status}）。`;
            break;
          }
          added += data.added ?? 0;
          failed += data.failed ?? 0;
        }
        if (failure) break;
      }
    } catch {
      failure = '请求失败，请确认本地服务仍在运行。';
    } finally {
      setResourceBusy(false);
    }

    if (failure) {
      setResourceNotice(failure);
      return;
    }

    setResourceNotice(`已新增 ${added} 条外部资源${failed ? `，${failed} 个节点检索失败` : ''}。`);
    router.refresh();
  }

  async function removeResource(resourceId: number) {
    if (!map) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      setResourceTarget(null);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  async function remove(node: MapNodeRecord) {
    if (!window.confirm(`删除「${node.title}」及其子节点？可在回收站恢复。`)) return;
    await callNodes('DELETE', { nodeId: node.id });
  }

  async function toggleDone(node: MapNodeRecord) {
    await callNodes('PATCH', { nodeId: node.id, doneByUser: !node.doneByUser });
  }

  function dropProps(node: MapNodeRecord) {
    return {
      draggable: true,
      onDragStart: (event: DragEvent) => {
        setDrag({ id: node.id, parentId: node.parentId });
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(node.id));
      },
      onDragEnd: () => setDrag(null),
      onDragOver: (event: DragEvent) => {
        if (drag && drag.parentId === node.parentId && drag.id !== node.id) {
          event.preventDefault();
        }
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        void handleDrop(node);
      },
    };
  }

  async function handleDrop(target: MapNodeRecord) {
    if (!drag || drag.parentId !== target.parentId || drag.id === target.id) return;

    const siblings = sortByOrdinal(nodes.filter((node) => node.parentId === target.parentId));
    const ordered = siblings.map((node) => node.id).filter((id) => id !== drag.id);
    const targetIndex = ordered.indexOf(target.id);
    if (targetIndex < 0) return;
    ordered.splice(targetIndex, 0, drag.id);

    setDrag(null);
    await callNodes('PATCH', { parentId: target.parentId, orderedIds: ordered });
  }

  function suggestionKey(suggestion: {
    nodeId: number;
    itemType: string;
    itemId: number;
  }): string {
    return `${suggestion.nodeId}:${suggestion.itemType}:${suggestion.itemId}`;
  }

  async function openBind(chapter: MapNodeRecord) {
    if (!map) return;
    setBindTarget(chapter);
    setBindLoading(true);
    setBindError(null);
    setBindSuggestions([]);
    setBindSelected([]);

    try {
      const response = await fetch(`/api/map/${map.id}/bindings/suggest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chapterId: chapter.id }),
      });
      const data = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            suggestions?: Array<{
              nodeId: number;
              nodeTitle: string;
              itemType: 'knowledge' | 'question' | 'flashcard';
              itemId: number;
              itemTitle: string;
              reason: string;
            }>;
            error?: string;
          }
        | null;

      if (!response.ok || !data?.ok) {
        setBindError(data?.error ?? `生成建议失败（HTTP ${response.status}）。`);
        return;
      }
      const suggestions = data.suggestions ?? [];
      setBindSuggestions(suggestions);
      setBindSelected(suggestions.map((item) => suggestionKey(item)));
    } catch {
      setBindError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBindLoading(false);
    }
  }

  async function confirmBindings() {
    if (!map || !bindTarget) return;
    const picked = bindSuggestions.filter((item) => bindSelected.includes(suggestionKey(item)));
    if (picked.length === 0) {
      setBindTarget(null);
      return;
    }

    setBindApplyBusy(true);
    setBindError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/bindings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chapterId: bindTarget.id,
          bindings: picked.map((item) => ({
            nodeId: item.nodeId,
            itemType: item.itemType,
            itemId: item.itemId,
          })),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; added?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setBindError(data?.error ?? `写入失败（HTTP ${response.status}）。`);
        return;
      }
      setBindTarget(null);
      setNotice(`已写入 ${data.added ?? 0} 条绑定。`);
      router.refresh();
    } catch {
      setBindError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBindApplyBusy(false);
    }
  }

  function renderChildren(parent: MapNodeRecord, level: MapLevel) {
    const children = sortByOrdinal(nodes.filter((node) => node.parentId === parent.id));

    return (
      <ul className="mt-2 space-y-2">
        {children.map((child) => {
          const grandchildren = sortByOrdinal(nodes.filter((node) => node.parentId === child.id));
          return (
            <li key={child.id} className="rounded-control border border-line bg-canvas p-2">
              <div
                {...dropProps(child)}
                className={`flex flex-wrap items-center gap-2 text-meta ${
                  child.doneByUser ? 'opacity-60' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={child.doneByUser}
                  onChange={() => void toggleDone(child)}
                  aria-label={`完成 ${child.title}`}
                />
                <span className="cursor-grab text-subtle" title="拖动调整顺序">
                  ⋮⋮
                </span>
                {nodeTitleHref(child) ? (
                  <Link
                    href={nodeTitleHref(child)!}
                    className={`min-w-0 flex-1 text-body text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink ${
                      child.doneByUser ? 'line-through' : ''
                    }`}
                    title="跳转到原文位置"
                  >
                    {child.title}
                  </Link>
                ) : (
                  <span
                    className={`min-w-0 flex-1 text-body text-ink ${
                      child.doneByUser ? 'line-through' : ''
                    }`}
                  >
                    {child.title}
                  </span>
                )}
                <span
                  className={`inline-flex h-6 items-center rounded-full border px-2 text-meta ${difficultyClass(
                    child.difficulty,
                  )}`}
                  title="难度（1 最易，5 最难）"
                >
                  难度 {child.difficulty}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(child)}
                    className="rounded-control border border-line-strong px-2 py-0.5 text-meta text-muted hover:bg-surface hover:text-ink"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(child)}
                    className="rounded-control border border-danger-line px-2 py-0.5 text-meta text-danger hover:bg-danger-surface"
                  >
                    删除
                  </button>
                  {child.resources.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setResourceTarget(child)}
                      className="rounded-control border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent"
                    >
                      资源 {child.resources.length}
                    </button>
                  ) : null}
                </div>
              </div>

              <MiniProgress node={child} readerUnit={readerUnit} />
              {child.progress.bindingCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setBindingTarget(child)}
                  className="mt-1 rounded-control border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent"
                >
                  绑定 {child.progress.bindingCount}
                </button>
              ) : null}

              {grandchildren.length > 0 ? (
                <ul className="mt-2 space-y-1 border-l border-line pl-3">
                  {grandchildren.map((sub) => (
                    <li
                      key={sub.id}
                      {...dropProps(sub)}
                      className={`flex flex-wrap items-center gap-2 rounded-control bg-surface px-2 py-1 text-meta ${
                        sub.doneByUser ? 'opacity-60' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={sub.doneByUser}
                        onChange={() => void toggleDone(sub)}
                        aria-label={`完成 ${sub.title}`}
                      />
                      <span className="cursor-grab text-subtle" title="拖动调整顺序">
                        ⋮⋮
                      </span>
                      {nodeTitleHref(sub) ? (
                        <Link
                          href={nodeTitleHref(sub)!}
                          className={`min-w-0 flex-1 text-body text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink ${
                            sub.doneByUser ? 'line-through' : ''
                          }`}
                          title="跳转到原文位置"
                        >
                          {sub.title}
                        </Link>
                      ) : (
                        <span
                          className={`min-w-0 flex-1 text-body text-ink ${
                            sub.doneByUser ? 'line-through' : ''
                          }`}
                        >
                          {sub.title}
                        </span>
                      )}
                      <span
                        className={`inline-flex h-5 items-center rounded-full border px-2 text-meta ${difficultyClass(
                          sub.difficulty,
                        )}`}
                      >
                        难度 {sub.difficulty}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEdit(sub)}
                        className="rounded-control border border-line-strong px-2 py-0.5 text-meta text-muted hover:bg-canvas hover:text-ink"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void remove(sub)}
                        className="rounded-control border border-danger-line px-2 py-0.5 text-meta text-danger hover:bg-danger-surface"
                      >
                        删除
                      </button>
                      {sub.resources.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setResourceTarget(sub)}
                          className="rounded-control border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent"
                        >
                          资源 {sub.resources.length}
                        </button>
                      ) : null}
                      <div className="w-full">
                        <MiniProgress node={sub} readerUnit={readerUnit} />
                        {sub.progress.bindingCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => setBindingTarget(sub)}
                            className="mt-1 rounded-control border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent"
                          >
                            绑定 {sub.progress.bindingCount}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {level === 'section' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openAdd(child, 'subsection')}
                  className="mt-2 text-meta text-brand hover:underline"
                >
                  + 新增小节
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-2">
        {maps.length > 0 ? (
          <>
            <label htmlFor="map-select" className="text-meta app-subtle">
              地图
            </label>
            <select
              id="map-select"
              value={map ? String(map.id) : ''}
              onChange={(event) => {
                const value = event.target.value;
                router.push(value ? `/map?map=${value}` : '/map');
              }}
              className="h-9 max-w-xs rounded-control border border-line-strong bg-surface px-2 text-body text-ink"
            >
              {maps.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.filename} · {item.subject}（{item.nodeCount} 节点）
                </option>
              ))}
            </select>
          </>
        ) : (
          <span className="text-meta app-subtle">还没有学习地图</span>
        )}

        <button
          type="button"
          onClick={openWizard}
          className="ml-auto inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85"
        >
          {map ? '重新建图' : '建图向导'}
        </button>
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
            {notice}
          </p>
        ) : null}
      </div>

      {map ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface px-3 py-2">
          <label htmlFor="resource-level" className="text-meta app-subtle">
            外部资源层级
          </label>
          <select
            id="resource-level"
            value={resourceLevel}
            onChange={(event) => setResourceLevel(event.target.value as MapLevel)}
            className="h-8 rounded-control border border-line-strong bg-surface px-2 text-meta text-ink"
          >
            <option value="chapter">章</option>
            <option value="section">节</option>
            <option value="subsection">小节</option>
          </select>
          <button
            type="button"
            disabled={resourceBusy || !searchAvailable}
            title={searchAvailable ? '按所选层级搜索网课/资料' : '联网检索未开启或未配置 API Key'}
            onClick={() => void searchResources()}
            className="inline-flex h-8 items-center rounded-control border border-brand px-3 text-meta text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {resourceBusy ? '检索中…' : '外部资源'}
          </button>
          {!searchAvailable ? (
            <span className="text-meta app-subtle">
              联网检索未开启或未配置 Key，
              <Link href="/settings" className="underline decoration-line-strong underline-offset-4 hover:decoration-ink">
                去设置
              </Link>
            </span>
          ) : null}
          {resourceNotice ? <span className="text-meta app-muted">{resourceNotice}</span> : null}
        </div>
      ) : null}

      {!map ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">还没有学习地图</p>
          <p className="mt-1 text-body app-subtle">
            选择一份已解析的资料，让 AI 按「章 → 节 → 小节」规划路线；也可以稍后手工增删节点。
          </p>
        </div>
      ) : (
        <>
          <div className="mt-5 rounded-card border border-line bg-surface px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="app-subheading break-all">{map.filename}</h2>
              <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
                {map.subject}
                {map.edition ? ` · ${map.edition}` : ''}
              </span>
              <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
                {map.hasCatalog ? '已识别目录' : '未识别目录（学科由你填写）'}
              </span>
            </div>
            <p className="mt-2 text-body app-muted">
              {nextNode ? (
                <>
                  下一步学什么：<strong className="text-ink">{nextNode.title}</strong>
                  <span className="ml-1 text-meta app-subtle">（{LEVEL_LABELS[nextNode.level]}）</span>
                </>
              ) : (
                '路线上的节点都已标记完成。'
              )}
            </p>
            {nextNode?.location ? (
              <p className="mt-1 text-meta app-subtle">原文位置：{nextNode.location}</p>
            ) : null}
          </div>

          <div className="mt-5 flex items-start gap-4 overflow-x-auto pb-3">
            {chapters.map((chapter) => (
              <section
                key={chapter.id}
                className="flex w-72 shrink-0 flex-col rounded-card border border-line bg-surface p-3"
                aria-label={chapter.title}
              >
                <div
                  {...dropProps(chapter)}
                  className={`flex flex-wrap items-center gap-2 ${chapter.doneByUser ? 'opacity-60' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={chapter.doneByUser}
                    onChange={() => void toggleDone(chapter)}
                    aria-label={`完成 ${chapter.title}`}
                  />
                  <span className="cursor-grab text-subtle" title="拖动调整顺序">
                    ⋮⋮
                  </span>
                  {nodeTitleHref(chapter) ? (
                    <Link
                      href={nodeTitleHref(chapter)!}
                      className={`min-w-0 flex-1 text-body font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink ${
                        chapter.doneByUser ? 'line-through' : ''
                      }`}
                      title="跳转到原文位置"
                    >
                      {chapter.title}
                    </Link>
                  ) : (
                    <h3
                      className={`min-w-0 flex-1 text-body font-semibold text-ink ${
                        chapter.doneByUser ? 'line-through' : ''
                      }`}
                    >
                      {chapter.title}
                    </h3>
                  )}
                  <span
                    className={`inline-flex h-6 items-center rounded-full border px-2 text-meta ${difficultyClass(
                      chapter.difficulty,
                    )}`}
                    title="难度（1 最易，5 最难）"
                  >
                    难度 {chapter.difficulty}
                  </span>
                </div>

                <MiniProgress node={chapter} readerUnit={readerUnit} />

                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void openBind(chapter)}
                    className="rounded-control border border-brand px-2 py-0.5 text-meta text-brand hover:bg-brand/5 disabled:opacity-60"
                  >
                    AI 绑定
                  </button>
                  {chapter.progress.bindingCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setBindingTarget(chapter)}
                      className="rounded-control border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent"
                    >
                      绑定 {chapter.progress.bindingCount}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(chapter)}
                    className="rounded-control border border-line-strong px-2 py-0.5 text-meta text-muted hover:bg-canvas hover:text-ink"
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(chapter)}
                    className="rounded-control border border-danger-line px-2 py-0.5 text-meta text-danger hover:bg-danger-surface"
                  >
                    删除
                  </button>
                  {chapter.resources.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setResourceTarget(chapter)}
                      className="rounded-control border border-accent-line bg-accent-surface px-2 py-0.5 text-meta text-accent"
                    >
                      资源 {chapter.resources.length}
                    </button>
                  ) : null}
                </div>

                {renderChildren(chapter, 'section')}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openAdd(chapter, 'section')}
                  className="mt-3 text-meta text-brand hover:underline"
                >
                  + 新增节
                </button>
              </section>
            ))}

            <button
              type="button"
              onClick={() => openAdd(null, 'chapter')}
              className="flex h-32 w-40 shrink-0 items-center justify-center rounded-card border border-dashed border-line-strong bg-surface text-meta text-muted hover:border-brand hover:text-brand"
            >
              + 新增章
            </button>
          </div>

          <section className="mt-6 app-card app-card-pad" aria-labelledby="map-out-of-scope">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="map-out-of-scope" className="app-subheading">
                资料之外
              </h2>
              <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
                {map.outOfScope.length} 个主题
              </span>
            </div>
            <p className="mt-1 text-meta app-subtle">
              按学科常规应有、但你手上这份资料没有覆盖的后续主题（不在上方路线中）。
            </p>
            {map.outOfScope.length === 0 ? (
              <p className="mt-3 text-body app-subtle">AI 未给出资料之外的主题。</p>
            ) : (
              <ul className="mt-3 grid gap-2 md:grid-cols-2">
                {map.outOfScope.map((topic) => (
                  <li
                    key={topic.title}
                    className="rounded-control border border-dashed border-line-strong bg-canvas px-3 py-2"
                  >
                    <p className="text-body font-medium text-ink">{topic.title}</p>
                    {topic.reason ? <p className="mt-1 text-meta app-muted">{topic.reason}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {wizardOpen ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-card">
            <h3 className="text-body font-semibold text-ink">建图向导</h3>

            {wizardStep === 'choose' ? (
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="wizard-doc" className="block text-body font-medium text-ink">
                    选择资料
                  </label>
                  <select
                    id="wizard-doc"
                    value={wizardDoc}
                    onChange={(event) => setWizardDoc(event.target.value)}
                    className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                  >
                    <option value="">请选择文档</option>
                    {documents.map((document) => (
                      <option key={document.id} value={document.id}>
                        {document.filename}
                        {mapIds.has(document.id) ? '（已有地图，将覆盖）' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-meta app-subtle">
                  第一步会用资料目录判断学科；若识别不到目录，会请你填写科目与版本。
                </p>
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
                        ? '勾选后按科目/章节标题检索网课与资料摘要，仅发送派生文本；检索失败会自动降级为仅用模型知识。'
                        : '联网检索未开启或未配置 API Key，请先到设置页开启后使用。'}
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

      {bindTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-card">
            <h3 className="text-body font-semibold text-ink">AI 绑定建议</h3>
            <p className="mt-1 text-meta app-subtle">
              当前章：{bindTarget.title}。仅处理这一章：建议只绑定到本章下的小节，勾选后确认写入。
            </p>

            {bindLoading ? <p className="mt-4 text-body app-muted">正在生成建议…</p> : null}
            {bindError ? <p className="mt-3 text-meta text-danger">{bindError}</p> : null}
            {!bindLoading && !bindError && bindSuggestions.length === 0 ? (
              <p className="mt-4 text-body app-subtle">AI 未给出可用的绑定建议。</p>
            ) : null}

            {bindSuggestions.length > 0 ? (
              <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
                {bindSuggestions.map((suggestion) => {
                  const key = suggestionKey(suggestion);
                  return (
                    <li
                      key={key}
                      className="flex items-start gap-2 rounded-control border border-line bg-canvas px-3 py-2"
                    >
                      <input
                        type="checkbox"
                        checked={bindSelected.includes(key)}
                        onChange={() =>
                          setBindSelected((current) =>
                            current.includes(key)
                              ? current.filter((value) => value !== key)
                              : [...current, key],
                          )
                        }
                        className="mt-1"
                        aria-label={`绑定 ${suggestion.itemTitle}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-body text-ink">{suggestion.itemTitle}</p>
                        <p className="mt-1 text-meta app-subtle">
                          {ITEM_TYPE_LABELS[suggestion.itemType]} → {suggestion.nodeTitle}
                          {suggestion.reason ? ` · ${suggestion.reason}` : ''}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={bindApplyBusy}
                onClick={() => setBindTarget(null)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                取消
              </button>
              <button
                type="button"
                disabled={bindLoading || bindApplyBusy || bindSelected.length === 0}
                onClick={() => void confirmBindings()}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
              >
                {bindApplyBusy ? '写入中…' : `确认写入（${bindSelected.length}）`}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {bindingTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="w-full max-w-md rounded-card border border-line bg-surface p-5 shadow-card">
            <h3 className="text-body font-semibold text-ink">已绑定条目</h3>
            <p className="mt-1 break-all text-meta app-subtle">{bindingTarget.title}</p>
            <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
              {bindingTarget.bindings.map((item) => (
                <li
                  key={item.id}
                  className="rounded-control border border-line bg-canvas px-3 py-2 text-meta app-muted"
                >
                  <span className="text-ink">{ITEM_TYPE_LABELS[item.itemType]}</span>· {item.title}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-meta app-subtle">
              复习进度取绑定闪卡/题目的掌握度均值；习题进度取绑定题目的作答正确率。
            </p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setBindingTarget(null)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="w-full max-w-md rounded-card border border-line bg-surface p-5 shadow-card">
            <h3 className="text-body font-semibold text-ink">编辑节点</h3>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="edit-title" className="block text-body font-medium text-ink">
                  名称
                </label>
                <input
                  id="edit-title"
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                />
              </div>
              <div>
                <label htmlFor="edit-location" className="block text-body font-medium text-ink">
                  原文位置
                </label>
                <select
                  id="edit-location"
                  value={editLocation}
                  onChange={(event) => setEditLocation(event.target.value)}
                  className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                >
                  <option value="">未绑定（不跳转）</option>
                  {locations.map((option) => (
                    <option key={option.location} value={option.location}>
                      {option.location}
                      {option.preview ? ` · ${option.preview}` : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-meta app-subtle">
                  绑定后点击节点标题会跳转到该资料的阅读页并定位；只能选择当前资料下的位置。
                </p>
              </div>
              {editError ? <p className="text-meta text-danger">{editError}</p> : null}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={editBusy}
                onClick={() => setEditTarget(null)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                取消
              </button>
              <button
                type="button"
                disabled={editBusy}
                onClick={() => void saveEdit()}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
              >
                {editBusy ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {resourceTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-card">
            <h3 className="text-body font-semibold text-ink">外部资源</h3>
            <p className="mt-1 break-all text-meta app-subtle">{resourceTarget.title}</p>
            <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
              {resourceTarget.resources.map((resource) => (
                <li
                  key={resource.id}
                  className="flex items-start gap-2 rounded-control border border-line bg-canvas px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <a
                      href={resource.url}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all text-body text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
                    >
                      {resource.title}
                    </a>
                    <p className="mt-1 text-meta app-subtle">来源：{resource.kind}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void removeResource(resource.id)}
                    className="rounded-control border border-danger-line px-2 py-0.5 text-meta text-danger hover:bg-danger-surface disabled:opacity-60"
                  >
                    删除
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setResourceTarget(null)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {addTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="w-full max-w-sm rounded-card border border-line bg-surface p-5 shadow-card">
            <h3 className="text-body font-semibold text-ink">
              新增{LEVEL_LABELS[addTarget.level]}
            </h3>
            {addTarget.parentTitle ? (
              <p className="mt-1 text-meta app-subtle">上级：{addTarget.parentTitle}</p>
            ) : null}
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="add-title" className="block text-body font-medium text-ink">
                  名称
                </label>
                <input
                  id="add-title"
                  value={addTitle}
                  onChange={(event) => setAddTitle(event.target.value)}
                  className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                />
              </div>
              <div>
                <label htmlFor="add-difficulty" className="block text-body font-medium text-ink">
                  难度（1 最易，5 最难）
                </label>
                <select
                  id="add-difficulty"
                  value={addDifficulty}
                  onChange={(event) => setAddDifficulty(event.target.value)}
                  className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                >
                  {DIFFICULTY_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              {addError ? <p className="text-meta text-danger">{addError}</p> : null}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={addBusy}
                onClick={() => setAddTarget(null)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                取消
              </button>
              <button
                type="button"
                disabled={addBusy}
                onClick={() => void submitAdd()}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
              >
                {addBusy ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
