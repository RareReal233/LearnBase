'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type {
  LearningMap,
  LocationOption,
  MapLevel,
  MapNodeRecord,
  MapSummary,
} from '@/lib/map/repository';
import {
  buildZones,
  chapterLabel,
  computeLocks,
  nextStepForMap,
  type Track,
} from '@/lib/map/next-step';
import { locationToFocusToken } from '@/lib/source-location';

const FREE_MODE_KEY = 'learnbase.map.freeMode';

type DisplayMode = 'normal' | 'free' | 'sprint';

/** 地图显示模式：正常 / 自由模式（隐藏锁）/ 冲刺（隐藏锁 + 淡化完成）。 */
const DISPLAY_MODE_OPTIONS: Array<{ value: DisplayMode; label: string; hint: string }> = [
  { value: 'normal', label: '正常', hint: '显示锁与完成状态' },
  { value: 'free', label: '自由模式', hint: '隐藏全部锁，所有节点可直接进入' },
  { value: 'sprint', label: '冲刺', hint: '隐藏锁并淡化已完成节点，便于复习冲刺' },
];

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

type NodeVisualState = 'locked' | 'done' | 'next' | 'idle';

/** 节点卡视觉：锁定灰红、完成绿、下一步高亮描边；冲刺模式淡化已完成节点。 */
function nodeCardClass(state: NodeVisualState, dimmed = false): string {
  const base =
    'flex h-16 w-full items-center gap-2 rounded-control border px-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
  const dim = dimmed ? ' opacity-60' : '';
  if (state === 'locked') return `${base} border-danger-line bg-danger-surface/50 text-muted hover:bg-danger-surface${dim}`;
  if (state === 'done') return `${base} border-success-line bg-success-surface text-ink${dim}`;
  if (state === 'next') return `${base} border-brand bg-brand/5 text-ink ring-2 ring-brand/40${dim}`;
  return `${base} border-line bg-surface text-ink hover:border-line-strong hover:bg-canvas${dim}`;
}

/**
 * 轨道内相邻节点之间的 SVG 正交折线（固定生成，不做自动布线）。
 * href 非空时在折点显示圆点，并可点击跳转到来源原文位置。
 */
function TrackConnector({ href }: { href: string | null }) {
  const graphic = (
    <svg width="28" height="24" viewBox="0 0 28 24" fill="none" className="text-warning">
      <polyline
        points="14,0 14,6 20,6 20,18 14,18 14,24"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {href ? <circle cx="20" cy="12" r="2.5" className="fill-brand" /> : null}
    </svg>
  );

  if (!href) {
    return (
      <div className="flex h-6 items-center justify-center" aria-hidden>
        {graphic}
      </div>
    );
  }

  return (
    <div className="flex h-6 items-center justify-center">
      <Link
        href={href}
        title="打开来源原文位置"
        aria-label="打开来源原文位置"
        className="rounded-full p-0.5 transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {graphic}
      </Link>
    </div>
  );
}

function StatusIcon({ state }: { state: NodeVisualState }) {
  if (state === 'locked') {
    return (
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="text-danger" aria-hidden>
        <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M5.6 7V5.4a2.4 2.4 0 0 1 4.8 0V7" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    );
  }
  if (state === 'done') {
    return (
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="text-success" aria-hidden>
        <path d="M3 8.5 6.2 11.5 13 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return null;
}

function stateLabel(state: NodeVisualState): string {
  if (state === 'locked') return '未解锁';
  if (state === 'done') return '已完成';
  if (state === 'next') return '下一步';
  return '未完成';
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

  const [displayMode, setDisplayMode] = useState<DisplayMode>('normal');
  const [hideDone, setHideDone] = useState(false);
  const [focusNodeId, setFocusNodeId] = useState<number | null>(null);
  const focusReturnRef = useRef<HTMLElement | null>(null);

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
  const freeMode = displayMode !== 'normal';
  const zones = useMemo(() => buildZones(nodes), [nodes]);
  const locks = useMemo(() => computeLocks(nodes, freeMode), [nodes, freeMode]);
  const nextStep = useMemo(() => nextStepForMap(nodes, freeMode), [nodes, freeMode]);
  const focusNode = useMemo(
    () => (focusNodeId === null ? null : nodes.find((node) => node.id === focusNodeId) ?? null),
    [nodes, focusNodeId],
  );
  const focusLock = focusNode ? locks.get(focusNode.id) ?? null : null;
  // 聚焦面板内的「本章 AI 绑定」：小节向上回溯到所属章。
  const focusChapter = useMemo(() => {
    let current: MapNodeRecord | undefined = focusNode ?? undefined;
    let guard = 0;
    while (current && current.level !== 'chapter' && guard < 10) {
      const parentId: number | null = current.parentId;
      current = parentId === null ? undefined : nodes.find((item) => item.id === parentId);
      guard += 1;
    }
    return current && current.level === 'chapter' ? current : null;
  }, [focusNode, nodes]);

  // 「只看未完成」：过滤已完成节点；整条轨道或整章都完成时一并收起。
  const visibleZones = useMemo(() => {
    return zones.flatMap((zone, zoneIndex) => {
      if (!hideDone) return [{ zone, zoneIndex }];
      const tracks = zone.tracks
        .map((track) => ({ ...track, nodes: track.nodes.filter((node) => !node.doneByUser) }))
        .filter((track) => track.nodes.length > 0);
      return tracks.length > 0 ? [{ zone: { ...zone, tracks }, zoneIndex }] : [];
    });
  }, [zones, hideDone]);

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

  // 显示模式：正常 / 自由模式 / 冲刺，刷新后保持（localStorage）。
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FREE_MODE_KEY);
      setDisplayMode(raw === '2' ? 'sprint' : raw === '1' || raw === 'free' ? 'free' : 'normal');
    } catch {
      setDisplayMode('normal');
    }
  }, []);

  function updateDisplayMode(next: DisplayMode) {
    setDisplayMode(next);
    try {
      if (next === 'normal') window.localStorage.removeItem(FREE_MODE_KEY);
      else window.localStorage.setItem(FREE_MODE_KEY, next === 'sprint' ? '2' : '1');
    } catch {
      // localStorage 不可用时仅当前会话生效。
    }
  }

  /** 关闭聚焦面板并把焦点还给打开它的节点（Esc 与「关闭」共用）。 */
  const closeFocus = useCallback(() => {
    setFocusNodeId(null);
    const target = focusReturnRef.current;
    focusReturnRef.current = null;
    if (target && document.contains(target)) {
      window.setTimeout(() => target.focus(), 0);
    }
  }, []);

  useEffect(() => {
    if (!focusNode) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeFocus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focusNode, closeFocus]);

  /** 锁定节点先确认（锁只引导不拦截），确认后进入聚焦面板。 */
  function requestFocus(node: MapNodeRecord) {
    const info = locks.get(node.id);
    if (info?.locked) {
      const previous = info.previousTitle ?? '前置小节';
      if (!window.confirm(`前置小节「${previous}」还没完成，仍要进入？`)) return;
    }
    focusReturnRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFocusNodeId(node.id);
  }

  /** 聚焦面板里的顺序调整（复用同父级重排接口）。 */
  async function moveNode(node: MapNodeRecord, direction: -1 | 1) {
    const siblings = sortByOrdinal(nodes.filter((item) => item.parentId === node.parentId));
    const index = siblings.findIndex((item) => item.id === node.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= siblings.length) return;

    const ordered = siblings.map((item) => item.id);
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    await callNodes('PATCH', { parentId: node.parentId, orderedIds: ordered });
  }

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
    setFocusNodeId((current) => (current === node.id ? null : current));
  }

  async function toggleDone(node: MapNodeRecord) {
    await callNodes('PATCH', { nodeId: node.id, doneByUser: !node.doneByUser });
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

  /** 方向键在轨道内上下、跨轨道左右移动焦点；Enter / Space 由 button 原生打开面板。 */
  function handleNodeKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    zoneIndex: number,
    trackIndex: number,
    nodeIndex: number,
  ) {
    const deltas: Record<string, [number, number, number]> = {
      ArrowUp: [0, 0, -1],
      ArrowDown: [0, 0, 1],
      ArrowLeft: [0, -1, 0],
      ArrowRight: [0, 1, 0],
    };
    const delta = deltas[event.key];
    if (!delta) return;

    event.preventDefault();
    const zone = zoneIndex + delta[0];
    const track = trackIndex + delta[1];
    const index = nodeIndex + delta[2];
    const selector = `[data-map-zone="${zone}"][data-map-track="${track}"][data-map-node="${index}"]`;
    let target = document.querySelector<HTMLButtonElement>(selector);

    // 左右移动时相邻轨道节点更短，则落到该轨道最后一个节点。
    if (!target && delta[1] !== 0) {
      const inTrack = document.querySelectorAll<HTMLButtonElement>(
        `[data-map-zone="${zone}"][data-map-track="${track}"]`,
      );
      target = inTrack[inTrack.length - 1] ?? null;
    }

    target?.focus();
  }

  /** 单个节点卡（一行 64px）：序号 + 标题 + 难度徽标 + 完成状态。 */
  function renderNodeCard(
    node: MapNodeRecord,
    zoneIndex: number,
    trackIndex: number,
    nodeIndex: number,
  ) {
    const info = locks.get(node.id);
    const isNext = nextStep?.node.id === node.id;
    const state: NodeVisualState = info?.locked
      ? 'locked'
      : node.doneByUser
        ? 'done'
        : isNext
          ? 'next'
          : 'idle';
    const dimmed = displayMode === 'sprint' && node.doneByUser;

    return (
      <button
        type="button"
        onClick={() => requestFocus(node)}
        onKeyDown={(event) => handleNodeKeyDown(event, zoneIndex, trackIndex, nodeIndex)}
        className={nodeCardClass(state, dimmed)}
        title={node.title}
        data-map-zone={zoneIndex}
        data-map-track={trackIndex}
        data-map-node={nodeIndex}
        aria-label={`${LEVEL_LABELS[node.level]} ${node.title}（${stateLabel(state)}）`}
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-meta app-subtle">
          {node.ordinal + 1}
        </span>
        <span
          className={`min-w-0 flex-1 truncate text-body ${node.doneByUser ? 'line-through' : ''}`}
        >
          {node.title}
        </span>
        <span
          className={`shrink-0 rounded-full border px-1.5 py-0.5 text-meta ${difficultyClass(node.difficulty)}`}
          title={`难度 ${node.difficulty}（1 最易，5 最难）`}
        >
          {node.difficulty}
        </span>
        <span className="flex w-14 shrink-0 items-center justify-end gap-1 text-meta app-subtle">
          <StatusIcon state={state} />
          <span className={state === 'locked' ? 'text-danger' : state === 'next' ? 'text-brand' : ''}>
            {stateLabel(state)}
          </span>
        </span>
      </button>
    );
  }

  /** 一条轨道：节 + 其下小节自上而下排列，节点间用 SVG 正交折线连接。 */
  function renderTrack(
    track: Track<MapNodeRecord>,
    chapter: MapNodeRecord,
    zoneIndex: number,
    trackIndex: number,
  ) {
    if (!track.section) {
      return (
        <button
          key={`empty-${chapter.id}`}
          type="button"
          disabled={busy}
          onClick={() => openAdd(chapter, 'section')}
          className="flex h-16 w-72 shrink-0 items-center justify-center rounded-control border border-dashed border-line-strong bg-canvas text-meta text-muted hover:border-brand hover:text-brand disabled:opacity-60"
        >
          本章还没有节，点此新增
        </button>
      );
    }

    return (
      <div key={`track-${track.section.id}`} className="flex w-72 shrink-0 flex-col">
        {track.nodes.map((node, index) => {
          const previous = index > 0 ? track.nodes[index - 1] : null;
          const boundNode =
            previous?.documentId && previous.location
              ? previous
              : node.documentId && node.location
                ? node
                : null;
          return (
            <div key={node.id} className="flex flex-col">
              {index > 0 ? (
                <TrackConnector href={boundNode ? nodeTitleHref(boundNode) : null} />
              ) : null}
              {renderNodeCard(node, zoneIndex, trackIndex, index)}
            </div>
          );
        })}
      </div>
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
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-meta app-subtle">显示模式</span>
            <div
              role="group"
              aria-label="地图显示模式"
              className="inline-flex items-center rounded-control border border-line bg-surface p-0.5 text-meta"
            >
              {DISPLAY_MODE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={displayMode === option.value}
                  title={option.hint}
                  onClick={() => updateDisplayMode(option.value)}
                  className={`inline-flex h-7 items-center rounded-[6px] px-2.5 transition-colors ${
                    displayMode === option.value
                      ? 'bg-brand text-brand-contrast'
                      : 'text-muted hover:bg-canvas hover:text-ink'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-line bg-surface px-3 py-1.5 text-meta text-ink">
              <input
                type="checkbox"
                checked={hideDone}
                onChange={(event) => setHideDone(event.target.checked)}
              />
              只看未完成
            </label>
            <span className="flex flex-wrap items-center gap-3 text-meta app-subtle">
              <span className="inline-flex items-center gap-1">
                <StatusIcon state="locked" />
                未解锁
              </span>
              <span className="inline-flex items-center gap-1">
                <StatusIcon state="done" />
                已完成
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-4 rounded-sm border border-brand bg-brand/10" aria-hidden />
                下一步
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden />
                折线圆点 = 该段有原文绑定
              </span>
            </span>
          </div>

          <div className="mt-3 rounded-control border border-brand/40 bg-brand/5 px-3 py-2 text-body">
            {nextStep ? (
              <>
                下一步学什么：
                <button
                  type="button"
                  onClick={() => requestFocus(nextStep.node)}
                  className="font-semibold text-ink underline decoration-brand underline-offset-4 hover:text-brand"
                >
                  {nextStep.node.title}
                </button>
                <span className="ml-1 text-meta app-subtle">
                  （{LEVEL_LABELS[nextStep.node.level]} · {nextStep.chapter.title}）
                </span>
              </>
            ) : (
              <span className="app-muted">路线上的节点都已标记完成。</span>
            )}
          </div>

          <div className="mt-4 rounded-card border border-line bg-surface pb-4">
            {/* 资料根节点置顶 */}
            <div className="flex items-center gap-3 border-b border-line px-4 py-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-body font-semibold text-brand-contrast">
                根
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-semibold text-ink">{map.filename}</p>
                <p className="mt-0.5 text-meta app-subtle">
                  {map.subject}
                  {map.edition ? ` · ${map.edition}` : ''}
                </p>
              </div>
              <span className="hidden shrink-0 rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle sm:inline-flex">
                {map.hasCatalog ? '已识别目录' : '未识别目录（学科由你填写）'}
              </span>
            </div>

            {visibleZones.length === 0 ? (
              <p className="px-4 py-6 text-body app-subtle">
                {zones.length === 0
                  ? '这张地图还没有章，先点下方「+ 新增章」或重新建图。'
                  : '所有节点都已完成，取消「只看未完成」可查看全部。'}
              </p>
            ) : null}

            {visibleZones.map(({ zone, zoneIndex }) => (
              <section key={zone.chapter.id} className="relative" aria-label={zone.chapter.title}>
                {/* 章区块横贯虚线 + 章名（点击打开本章聚焦面板） */}
                <div className="relative mt-7 border-t border-dashed border-line-strong">
                  <button
                    type="button"
                    onClick={() => requestFocus(zone.chapter)}
                    className={`absolute -top-3.5 left-4 inline-flex items-center gap-1.5 rounded-full border bg-surface px-3 py-1 text-meta shadow-sm transition-colors ${
                      nextStep?.node.id === zone.chapter.id
                        ? 'border-brand text-brand ring-2 ring-brand/40'
                        : zone.chapter.doneByUser
                          ? 'border-success-line text-success'
                          : 'border-line-strong text-ink hover:border-brand hover:text-brand'
                    }`}
                    title="打开本章聚焦面板"
                  >
                    <span>{chapterLabel(zone.chapter.title, zoneIndex)}</span>
                    {zone.chapter.doneByUser ? <StatusIcon state="done" /> : null}
                  </button>
                </div>

                <div className="flex items-start gap-4 overflow-x-auto px-4 pb-2 pt-6">
                  {zone.tracks.map((track, trackIndex) =>
                    renderTrack(track, zone.chapter, zoneIndex, trackIndex),
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openAdd(zone.chapter, 'section')}
                    className="flex h-16 w-24 shrink-0 items-center justify-center rounded-control border border-dashed border-line-strong bg-canvas text-meta text-muted hover:border-brand hover:text-brand disabled:opacity-60"
                  >
                    + 新增节
                  </button>
                </div>
              </section>
            ))}

            <div className="mt-4 px-4">
              <button
                type="button"
                disabled={busy}
                onClick={() => openAdd(null, 'chapter')}
                className="inline-flex h-9 items-center rounded-control border border-dashed border-line-strong bg-canvas px-4 text-meta text-muted hover:border-brand hover:text-brand disabled:opacity-60"
              >
                + 新增章
              </button>
            </div>

            {/* 资料之外：排在最后一个章区块之后，同样用虚线分隔 */}
            <section className="relative mt-6" aria-labelledby="map-out-of-scope">
              <div className="border-t border-dashed border-line-strong pt-5">
                <span className="absolute -top-3 left-4 rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                  资料之外 · {map.outOfScope.length} 个主题
                </span>
              </div>
              <div className="px-4 pt-2">
                <p className="text-meta app-subtle">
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
              </div>
            </section>
          </div>
        </>
      )}

      {focusNode ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-meta app-subtle">
                  {LEVEL_LABELS[focusNode.level]}
                  {focusNode.parentId !== null
                    ? ` · ${nodes.find((item) => item.id === focusNode.parentId)?.title ?? ''}`
                    : ''}
                </p>
                <h3 className="mt-1 break-all text-body font-semibold text-ink">{focusNode.title}</h3>
              </div>
              <button
                type="button"
                onClick={closeFocus}
                className="shrink-0 rounded-control border border-line-strong px-2.5 py-1 text-meta text-muted hover:bg-canvas hover:text-ink"
              >
                关闭
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-meta">
              <span
                className={`rounded-full border px-2 py-0.5 ${difficultyClass(focusNode.difficulty)}`}
              >
                难度 {focusNode.difficulty}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void toggleDone(focusNode)}
                className={`inline-flex h-7 items-center rounded-control border px-2.5 disabled:opacity-60 ${
                  focusNode.doneByUser
                    ? 'border-success-line bg-success-surface text-success'
                    : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
                }`}
              >
                {focusNode.doneByUser ? '已完成（取消）' : '自判完成'}
              </button>
              {focusLock?.locked ? (
                <span className="inline-flex items-center gap-1 text-danger">
                  <StatusIcon state="locked" />
                  前置「{focusLock.previousTitle}」未完成
                </span>
              ) : null}
            </div>

            <div className="mt-3 rounded-control border border-line bg-canvas px-3 py-2">
              <MiniProgress node={focusNode} readerUnit={readerUnit} />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {nodeTitleHref(focusNode) ? (
                <Link
                  href={nodeTitleHref(focusNode)!}
                  className="inline-flex h-8 items-center rounded-control border border-brand px-3 text-meta text-brand hover:bg-brand/5"
                >
                  跳转到原文位置
                </Link>
              ) : (
                <span className="text-meta app-subtle">未绑定原文位置</span>
              )}
              {focusChapter ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void openBind(focusChapter)}
                  className="inline-flex h-8 items-center rounded-control border border-brand px-3 text-meta text-brand hover:bg-brand/5 disabled:opacity-60"
                >
                  本章 AI 绑定建议
                </button>
              ) : null}
              {focusNode.progress.bindingCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setBindingTarget(focusNode)}
                  className="inline-flex h-8 items-center rounded-control border border-accent-line bg-accent-surface px-3 text-meta text-accent"
                >
                  绑定资料 {focusNode.progress.bindingCount}
                </button>
              ) : null}
              {focusNode.resources.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setResourceTarget(focusNode)}
                  className="inline-flex h-8 items-center rounded-control border border-accent-line bg-accent-surface px-3 text-meta text-accent"
                >
                  外部资源 {focusNode.resources.length}
                </button>
              ) : null}
            </div>

            {bindTarget && focusChapter && bindTarget.id === focusChapter.id ? (
              <div className="mt-3 rounded-control border border-brand/40 bg-brand/5 px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-body font-medium text-ink">AI 绑定建议 · {bindTarget.title}</p>
                    <p className="mt-0.5 text-meta app-subtle">
                      仅处理本章，建议只绑定到本章小节；勾选后确认写入。
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={bindApplyBusy}
                    onClick={() => setBindTarget(null)}
                    className="shrink-0 text-meta app-subtle hover:text-ink"
                  >
                    收起
                  </button>
                </div>

                {bindLoading ? <p className="mt-2 text-meta app-muted">正在生成建议…</p> : null}
                {bindError ? <p className="mt-2 text-meta text-danger">{bindError}</p> : null}
                {!bindLoading && !bindError && bindSuggestions.length === 0 ? (
                  <p className="mt-2 text-meta app-subtle">AI 未给出可用的绑定建议。</p>
                ) : null}

                {bindSuggestions.length > 0 ? (
                  <>
                    <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto">
                      {bindSuggestions.map((suggestion) => {
                        const key = suggestionKey(suggestion);
                        return (
                          <li
                            key={key}
                            className="flex items-start gap-2 rounded-control border border-line bg-surface px-3 py-2"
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
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={bindApplyBusy}
                        onClick={() => setBindTarget(null)}
                        className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={bindLoading || bindApplyBusy || bindSelected.length === 0}
                        onClick={() => void confirmBindings()}
                        className="inline-flex h-8 items-center rounded-control bg-brand px-3 text-meta font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
                      >
                        {bindApplyBusy ? '写入中…' : `确认写入（${bindSelected.length}）`}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <span className="text-meta app-subtle">调整顺序</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void moveNode(focusNode, -1)}
                className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
              >
                上移
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void moveNode(focusNode, 1)}
                className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
              >
                下移
              </button>
              {focusNode.level !== 'subsection' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    openAdd(focusNode, focusNode.level === 'chapter' ? 'section' : 'subsection')
                  }
                  className="inline-flex h-8 items-center rounded-control border border-brand px-3 text-meta text-brand hover:bg-brand/5 disabled:opacity-60"
                >
                  + 新增{focusNode.level === 'chapter' ? '节' : '小节'}
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={() => openEdit(focusNode)}
                className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
              >
                编辑
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove(focusNode)}
                className="inline-flex h-8 items-center rounded-control border border-danger-line bg-surface px-3 text-meta text-danger hover:bg-danger-surface disabled:opacity-60"
              >
                删除
              </button>
            </div>

            <p className="mt-2 text-meta app-subtle">
              阅读/复习/习题进度取该节点及子节点的原文区间与绑定资料；锁只作引导，确认后仍可进入。
            </p>
          </div>
        </div>
      ) : null}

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
