'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type {
  LearningMap,
  LocationOption,
  MapLevel,
  MapNodeRecord,
  MapNoteRecord,
  NodeResource,
} from '@/lib/map/repository';
import { Badge } from '@/components/badge';
import { ManualResourceForm } from './manual-resource-form';
import { computeLocks, nextStepForMap } from '@/lib/map/next-step';
import { layoutTree, ROOT_ID, type Box } from '@/lib/map/layout';
import type { ResourceCandidate } from '@/lib/map/resource-ai';
import { locationToFocusToken } from '@/lib/source-location';
import {
  SEARCH_CHANNEL_HINT,
  searchChannelLabel,
  type SearchChannel,
} from '@/lib/search/channel';

const FREE_MODE_KEY = 'learnbase.map.freeMode';
const VIEWPORT_PREFIX = 'learnbase.map.canvas.';
const DRAG_SUBTREE_KEY = 'learnbase.map.dragSubtree';
const RESOURCE_PAGE_SIZE = 8;

type CandidateFilter = 'all' | 'search' | 'ai_pick';

const CANDIDATE_FILTERS: Array<{ value: CandidateFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'search', label: 'AI 搜索' },
  { value: 'ai_pick', label: 'AI 推荐' },
];

type DisplayMode = 'normal' | 'free' | 'sprint';

/** 地图显示模式：正常 / 自由模式（隐藏锁）/ 冲刺（隐藏锁 + 淡化完成）。 */
const DISPLAY_MODE_OPTIONS: Array<{ value: DisplayMode; label: string; hint: string }> = [
  { value: 'normal', label: '正常', hint: '显示锁与完成状态' },
  { value: 'free', label: '自由模式', hint: '隐藏全部锁，所有节点可直接进入' },
  { value: 'sprint', label: '冲刺', hint: '隐藏锁并淡化已完成节点，便于复习冲刺' },
];

type Props = {
  map: LearningMap;
  notes: MapNoteRecord[];
  searchAvailable: boolean;
  searchChannel: SearchChannel | null;
  aiConfigured: boolean;
  locations: LocationOption[];
};

type AddTarget = {
  parentId: number | null;
  parentTitle: string | null;
  level: MapLevel;
};

type CandidateDraft = {
  candidate: ResourceCandidate;
  checked: boolean;
  targetNodeId: number;
};

type MergeDecision = 'append' | 'keep' | 'replace';

function candidateMergeKey(candidate: ResourceCandidate, targetNodeId: number): string {
  return `${candidate.url.trim().toLowerCase()}|${targetNodeId}`;
}

/** 字符级前后缀 diff，用于合并预览高亮。 */
function diffNoteParts(
  a: string,
  b: string,
): { prefix: string; aMid: string; bMid: string; suffix: string } {
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return {
    prefix: a.slice(0, prefix),
    aMid: a.slice(prefix, a.length - suffix),
    bMid: b.slice(prefix, b.length - suffix),
    suffix: suffix > 0 ? a.slice(a.length - suffix) : '',
  };
}

type Viewport = { x: number; y: number; scale: number };

type NodeDragState = {
  id: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  /** 与主节点一起移动的节点（子树或多选），含初始坐标。 */
  group: Array<{ id: number; x: number; y: number }>;
};

type NoteDragState = {
  id: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  lastX: number;
  lastY: number;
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
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-track">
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
    'flex w-full items-center gap-2 rounded-control border px-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
  const dim = dimmed ? ' opacity-60' : '';
  if (state === 'locked') return `${base} border-danger-line bg-danger-surface/50 text-muted hover:bg-danger-surface${dim}`;
  if (state === 'done') return `${base} border-success-line bg-success-surface text-ink${dim}`;
  if (state === 'next') return `${base} border-brand bg-brand/5 text-ink ring-2 ring-brand/40${dim}`;
  return `${base} border-line bg-surface text-ink hover:border-line-strong hover:bg-canvas${dim}`;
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

/** 导出 SVG 时的状态配色。 */
const EXPORT_STATE: Record<NodeVisualState, { fill: string; stroke: string; text: string }> = {
  locked: { fill: '#fef2f2', stroke: '#f87171', text: '#b91c1c' },
  done: { fill: '#f0fdf4', stroke: '#4ade80', text: '#15803d' },
  next: { fill: '#eff6ff', stroke: '#3b82f6', text: '#1d4ed8' },
  idle: { fill: '#ffffff', stroke: '#cbd5e1', text: '#334155' },
};

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => XML_ESCAPES[character] ?? character);
}

function truncateText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/** 便签文本按 14 字换行，最多 8 行（导出用）。 */
function wrapNoteText(text: string): string[] {
  const lines = text
    .replace(/\r/g, '')
    .split('\n')
    .flatMap((line) => {
      const chunks: string[] = [];
      for (let index = 0; index < line.length; index += 14) {
        chunks.push(line.slice(index, index + 14));
      }
      return chunks.length > 0 ? chunks : [''];
    });
  return lines.slice(0, 8);
}

/** 通用按字数换行（导出「资料之外」用）。 */
function wrapText(value: string, maxChars: number, maxLines: number): string[] {
  const text = value.replace(/\s+/g, ' ').trim();
  const lines: string[] = [];
  for (let index = 0; index < text.length && lines.length < maxLines; index += maxChars) {
    lines.push(text.slice(index, index + maxChars));
  }
  return lines;
}

type ExportOptions = {
  includeOutOfScope: boolean;
  includeLegend: boolean;
  scope: 'full' | 'viewport';
};

const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  includeOutOfScope: true,
  includeLegend: true,
  scope: 'full',
};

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

/** 资源排序：置顶优先，其余按 id 升序。 */
function sortResourceItems(items: NodeResource[]): NodeResource[] {
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.id - b.id);
}

export function MapCanvas({
  map,
  notes: initialNotes,
  searchAvailable,
  searchChannel,
  aiConfigured,
  locations,
}: Props) {
  const router = useRouter();

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [resourceLevel, setResourceLevel] = useState<MapLevel>('chapter');
  const [resourceNotice, setResourceNotice] = useState<string | null>(null);
  const [resourceTarget, setResourceTarget] = useState<MapNodeRecord | null>(null);
  const [candidateDrafts, setCandidateDrafts] = useState<CandidateDraft[] | null>(null);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [candidateSaving, setCandidateSaving] = useState(false);
  const [candidateNote, setCandidateNote] = useState<string | null>(null);
  const [candidateFilter, setCandidateFilter] = useState<CandidateFilter>('all');
  const [candidateKeyword, setCandidateKeyword] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<number[]>([]);
  const [crossDuplicateMode, setCrossDuplicateMode] = useState<'skip' | 'merge' | 'write'>('skip');
  const [mergeDecisions, setMergeDecisions] = useState<Record<string, MergeDecision>>({});

  const [resourcePage, setResourcePage] = useState(1);
  const [resourceEditId, setResourceEditId] = useState<number | null>(null);
  const [resourceEditTitle, setResourceEditTitle] = useState('');
  const [resourceEditNote, setResourceEditNote] = useState('');
  const [resourceEditBusy, setResourceEditBusy] = useState(false);
  const [resourceBusyId, setResourceBusyId] = useState<number | null>(null);
  const [resourceSelected, setResourceSelected] = useState<number[]>([]);
  const [resourceBulkBusy, setResourceBulkBusy] = useState(false);
  const [resourceError, setResourceError] = useState<string | null>(null);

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
  const [dragSubtree, setDragSubtree] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectionBox, setSelectionBox] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const selectionRef = useRef<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    moved: boolean;
  } | null>(null);
  const selectionLockRef = useRef(false);
  const [focusNodeId, setFocusNodeId] = useState<number | null>(null);
  const focusReturnRef = useRef<HTMLElement | null>(null);
  const focusQueryHandledRef = useRef(false);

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

  // 画布视口与交互状态。
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 1 });
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const viewportReadyRef = useRef(false);
  const panRef = useRef<{ startClientX: number; startClientY: number; originX: number; originY: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const nodeDragRef = useRef<NodeDragState | null>(null);
  const [draggingNodeId, setDraggingNodeId] = useState<number | null>(null);
  const suppressClickRef = useRef(0);
  const [localPositions, setLocalPositions] = useState<Record<number, { x: number; y: number }>>({});
  const [outOfScopeOpen, setOutOfScopeOpen] = useState(false);

  // 便签：本地状态与服务端同步，支持乐观新增与内联编辑。
  const [noteItems, setNoteItems] = useState<MapNoteRecord[]>(initialNotes);
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [undoNote, setUndoNote] = useState<MapNoteRecord | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportOptions, setExportOptions] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);
  const noteDragRef = useRef<NoteDragState | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<number | null>(null);

  const nodes = map.nodes;
  const freeMode = displayMode !== 'normal';
  const locks = useMemo(() => computeLocks(nodes, freeMode), [nodes, freeMode]);
  const nextStep = useMemo(() => nextStepForMap(nodes, freeMode), [nodes, freeMode]);

  // 从资源汇总页跳转时通过 ?focus=<nodeId> 直接打开对应节点。
  useEffect(() => {
    if (focusQueryHandledRef.current) return;
    focusQueryHandledRef.current = true;
    const raw = new URLSearchParams(window.location.search).get('focus');
    const focusId = Number(raw);
    if (!Number.isInteger(focusId) || focusId <= 0) return;
    if (nodes.some((node) => node.id === focusId)) setFocusNodeId(focusId);
  }, [nodes]);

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

  const layout = useMemo(
    () =>
      layoutTree(
        nodes.map((node) => {
          const override = localPositions[node.id];
          return {
            id: node.id,
            parentId: node.parentId,
            level: node.level,
            ordinal: node.ordinal,
            posX: override ? override.x : node.posX,
            posY: override ? override.y : node.posY,
          };
        }),
      ),
    [nodes, localPositions],
  );

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  const childrenIds = useMemo(() => {
    const map = new Map<number | null, number[]>();
    for (const node of nodes) {
      const list = map.get(node.parentId) ?? [];
      list.push(node.id);
      map.set(node.parentId, list);
    }
    return map;
  }, [nodes]);

  const descendantIds = useCallback(
    (id: number): number[] => {
      const result: number[] = [];
      const walk = (parentId: number) => {
        for (const childId of childrenIds.get(parentId) ?? []) {
          result.push(childId);
          walk(childId);
        }
      };
      walk(id);
      return result;
    },
    [childrenIds],
  );

  const subsectionNodes = useMemo(
    () => nodes.filter((node) => node.level === 'subsection'),
    [nodes],
  );
  const defaultSubsectionFor = useCallback(
    (nodeId: number): number => {
      const node = nodeById.get(nodeId);
      if (node?.level === 'subsection') return node.id;
      const descendant = descendantIds(nodeId)
        .map((id) => nodeById.get(id))
        .find((item) => item?.level === 'subsection');
      return descendant?.id ?? subsectionNodes[0]?.id ?? 0;
    },
    [nodeById, descendantIds, subsectionNodes],
  );

  /** 全图已有资源按 URL 建索引，用于候选跨节点重复提示与合并。 */
  const resourceUrlIndex = useMemo(() => {
    const index = new Map<
      string,
      { nodeId: number; nodeTitle: string; resourceId: number; note: string; title: string; kind: string }
    >();
    for (const node of nodes) {
      for (const resource of node.resources) {
        const key = resource.url.trim().toLowerCase();
        if (!key || index.has(key)) continue;
        index.set(key, {
          nodeId: node.id,
          nodeTitle: node.title,
          resourceId: resource.id,
          note: resource.note,
          title: resource.title,
          kind: resource.kind,
        });
      }
    }
    return index;
  }, [nodes]);

  const duplicateForCandidate = useCallback(
    (
      candidate: ResourceCandidate,
      targetNodeId: number,
    ): { nodeId: number; nodeTitle: string; resourceId: number; note: string; title: string; kind: string } | null => {
      const key = candidate.url.trim().toLowerCase();
      if (!key) return null;
      const hit = resourceUrlIndex.get(key);
      return hit && hit.nodeId !== targetNodeId ? hit : null;
    },
    [resourceUrlIndex],
  );

  const filteredCandidates = useMemo(() => {
    if (!candidateDrafts) return [];
    const keyword = candidateKeyword.trim().toLowerCase();
    const result: Array<{ draft: CandidateDraft; index: number }> = [];
    candidateDrafts.forEach((draft, index) => {
      if (candidateFilter !== 'all' && draft.candidate.source !== candidateFilter) return;
      if (keyword) {
        const nodeTitle = nodeById.get(draft.candidate.nodeId)?.title ?? '';
        const haystack = `${draft.candidate.title} ${draft.candidate.kind} ${draft.candidate.note ?? ''} ${nodeTitle}`.toLowerCase();
        if (!haystack.includes(keyword)) return;
      }
      result.push({ draft, index });
    });
    return result;
  }, [candidateDrafts, candidateFilter, candidateKeyword, nodeById]);

  const candidateGroups = useMemo(() => {
    const groups = new Map<
      number,
      { nodeId: number; title: string; level: MapLevel; items: Array<{ draft: CandidateDraft; index: number }> }
    >();

    filteredCandidates.forEach(({ draft, index }) => {
      const node = nodeById.get(draft.candidate.nodeId);
      const existing = groups.get(draft.candidate.nodeId) ?? {
        nodeId: draft.candidate.nodeId,
        title: node?.title ?? '未知节点',
        level: node?.level ?? 'subsection',
        items: [],
      };
      existing.items.push({ draft, index });
      groups.set(draft.candidate.nodeId, existing);
    });

    return [...groups.values()];
  }, [filteredCandidates, nodeById]);

  const candidateSourceCounts = useMemo(() => {
    const counts = { search: 0, ai_pick: 0 };
    for (const draft of candidateDrafts ?? []) {
      if (draft.candidate.source === 'ai_pick') counts.ai_pick += 1;
      else counts.search += 1;
    }
    return counts;
  }, [candidateDrafts]);

  const candidateCheckedCount = useMemo(
    () => (candidateDrafts ?? []).filter((draft) => draft.checked).length,
    [candidateDrafts],
  );

  const candidateCrossDuplicateCount = useMemo(
    () =>
      (candidateDrafts ?? []).filter(
        (draft) => draft.checked && duplicateForCandidate(draft.candidate, draft.targetNodeId),
      ).length,
    [candidateDrafts, duplicateForCandidate],
  );

  const candidateDuplicates = useMemo(
    () =>
      (candidateDrafts ?? [])
        .map((draft, index) => ({
          draft,
          index,
          hit: duplicateForCandidate(draft.candidate, draft.targetNodeId),
        }))
        .filter(
          (item): item is {
            draft: CandidateDraft;
            index: number;
            hit: { nodeId: number; nodeTitle: string; resourceId: number; note: string; title: string; kind: string };
          } => item.draft.checked && item.hit !== null,
        ),
    [candidateDrafts, duplicateForCandidate],
  );

  const resourceItems = resourceTarget?.resources ?? [];
  const resourcePageCount = Math.max(1, Math.ceil(resourceItems.length / RESOURCE_PAGE_SIZE));
  const resourceCurrentPage = Math.min(resourcePage, resourcePageCount);
  const resourceVisibleItems = resourceItems.slice(
    (resourceCurrentPage - 1) * RESOURCE_PAGE_SIZE,
    resourceCurrentPage * RESOURCE_PAGE_SIZE,
  );

  // DOM/键盘顺序按树深度优先，保证 Tab 顺序与思维导图结构一致。
  const renderNodes = useMemo(() => {
    const byParent = new Map<number | null, MapNodeRecord[]>();
    for (const node of nodes) {
      const list = byParent.get(node.parentId) ?? [];
      list.push(node);
      byParent.set(node.parentId, list);
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.ordinal - b.ordinal || a.id - b.id);
    }
    const ordered: MapNodeRecord[] = [];
    const walk = (parentId: number | null) => {
      for (const node of byParent.get(parentId) ?? []) {
        ordered.push(node);
        walk(node.id);
      }
    };
    walk(null);
    const seen = new Set(ordered.map((node) => node.id));
    for (const node of nodes) {
      if (!seen.has(node.id)) ordered.push(node);
    }
    return ordered;
  }, [nodes]);

  // 服务端刷新后同步便签；节点坐标落库后清掉本地拖拽覆盖。
  useEffect(() => {
    setNoteItems(initialNotes);
    setNoteDrafts({});
  }, [initialNotes]);

  useEffect(() => {
    setLocalPositions((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of Object.keys(current)) {
        const id = Number(key);
        const node = nodeById.get(id);
        const pos = current[id];
        if (!node || (node.posX === Math.round(pos.x) && node.posY === Math.round(pos.y))) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [nodeById]);

  // 阅读进度来自阅读页写入的 localStorage（按文档记录当前页/slide）。
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(`learnbase.reader.page.${map.documentId}`);
      const value = raw ? Number(raw) : NaN;
      setReaderUnit(Number.isInteger(value) && value > 0 ? value : null);
    } catch {
      setReaderUnit(null);
    }
  }, [map.documentId, map.updatedAt]);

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

  // 「带动子树」开关持久化。
  useEffect(() => {
    try {
      setDragSubtree(window.localStorage.getItem(DRAG_SUBTREE_KEY) === '1');
    } catch {
      setDragSubtree(false);
    }
  }, []);

  function updateDragSubtree(next: boolean) {
    setDragSubtree(next);
    try {
      window.localStorage.setItem(DRAG_SUBTREE_KEY, next ? '1' : '0');
    } catch {
      // localStorage 不可用时仅当前会话生效。
    }
  }

  // 便签撤销提示的定时清理。
  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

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

  // Delete / Backspace 删除框选节点（输入框内不拦截）。
  useEffect(() => {
    if (selectedIds.length === 0 || focusNode) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      void deleteSelected();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, focusNode]);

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

  // ── 画布视口：平移、缩放、复位与持久化 ──────────────────────────

  const fitView = useCallback(() => {
    const element = canvasRef.current;
    if (!element) return;
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (width <= 0 || height <= 0) return;
    const { bounds } = layout;
    const pad = 72;
    const scale = Math.min(
      1.15,
      Math.max(
        0.3,
        Math.min(
          (width - pad * 2) / Math.max(bounds.width, 1),
          (height - pad * 2) / Math.max(bounds.height, 1),
        ),
      ),
    );
    setViewport({
      scale,
      x: width / 2 - (bounds.minX + bounds.width / 2) * scale,
      y: height / 2 - (bounds.minY + bounds.height / 2) * scale,
    });
  }, [layout]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setCanvasSize({ width: rect.width, height: rect.height });
    });
    observer.observe(element);
    setCanvasSize({ width: element.clientWidth, height: element.clientHeight });
    return () => observer.disconnect();
  }, []);

  // 首次挂载：优先恢复 localStorage 视口，否则适配画布。
  useEffect(() => {
    if (viewportReadyRef.current || canvasSize.width === 0 || canvasSize.height === 0) return;
    viewportReadyRef.current = true;
    try {
      const raw = window.localStorage.getItem(`${VIEWPORT_PREFIX}${map.id}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Viewport>;
        if (
          typeof parsed.x === 'number' &&
          Number.isFinite(parsed.x) &&
          typeof parsed.y === 'number' &&
          Number.isFinite(parsed.y) &&
          typeof parsed.scale === 'number' &&
          Number.isFinite(parsed.scale) &&
          parsed.scale > 0
        ) {
          setViewport({ x: parsed.x, y: parsed.y, scale: parsed.scale });
          return;
        }
      }
    } catch {
      // 忽略损坏的视口缓存。
    }
    fitView();
  }, [canvasSize, fitView, map.id]);

  useEffect(() => {
    if (!viewportReadyRef.current) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(`${VIEWPORT_PREFIX}${map.id}`, JSON.stringify(viewport));
      } catch {
        // localStorage 不可用时只保留当前会话视口。
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [viewport, map.id]);

  // 滚轮缩放：以指针为锚点，原生监听以阻止页面滚动。
  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const target = element;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const rect = target.getBoundingClientRect();
      setViewport((current) => {
        const pointerX = event.clientX - rect.left;
        const pointerY = event.clientY - rect.top;
        const nextScale = Math.min(
          1.8,
          Math.max(0.3, current.scale * (event.deltaY < 0 ? 1.12 : 1 / 1.12)),
        );
        const worldX = (pointerX - current.x) / current.scale;
        const worldY = (pointerY - current.y) / current.scale;
        return {
          scale: nextScale,
          x: pointerX - worldX * nextScale,
          y: pointerY - worldY * nextScale,
        };
      });
    }
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  // 拖拽/框选期间锁定页面文本选择，避免整个页面被刷蓝。
  function lockTextSelection() {
    if (selectionLockRef.current) return;
    selectionLockRef.current = true;
    document.body.style.setProperty('user-select', 'none');
    document.body.style.setProperty('-webkit-user-select', 'none');
  }

  function unlockTextSelection() {
    if (!selectionLockRef.current) return;
    selectionLockRef.current = false;
    document.body.style.removeProperty('user-select');
    document.body.style.removeProperty('-webkit-user-select');
  }

  useEffect(() => {
    const unlock = () => {
      if (!selectionLockRef.current) return;
      selectionLockRef.current = false;
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('-webkit-user-select');
    };
    window.addEventListener('pointerup', unlock);
    window.addEventListener('pointercancel', unlock);
    return () => {
      window.removeEventListener('pointerup', unlock);
      window.removeEventListener('pointercancel', unlock);
      unlock();
    };
  }, []);

  function beginPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    lockTextSelection();

    if (selectionMode) {
      const rect = event.currentTarget.getBoundingClientRect();
      const startX = event.clientX - rect.left;
      const startY = event.clientY - rect.top;
      selectionRef.current = { startX, startY, currentX: startX, currentY: startY, moved: false };
      setSelectionBox({ x: startX, y: startY, width: 0, height: 0 });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    // 点击空白处取消多选。
    if (selectedIds.length > 0) setSelectedIds([]);
    event.currentTarget.setPointerCapture(event.pointerId);
    panRef.current = {
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: viewport.x,
      originY: viewport.y,
    };
    setIsPanning(true);
  }

  function movePan(event: ReactPointerEvent<HTMLDivElement>) {
    const selection = selectionRef.current;
    if (selection) {
      const rect = event.currentTarget.getBoundingClientRect();
      const currentX = event.clientX - rect.left;
      const currentY = event.clientY - rect.top;
      selection.currentX = currentX;
      selection.currentY = currentY;
      selection.moved = true;
      setSelectionBox({
        x: Math.min(selection.startX, currentX),
        y: Math.min(selection.startY, currentY),
        width: Math.abs(currentX - selection.startX),
        height: Math.abs(currentY - selection.startY),
      });
      return;
    }

    const pan = panRef.current;
    if (!pan) return;
    setViewport((current) => ({
      ...current,
      x: pan.originX + (event.clientX - pan.startClientX),
      y: pan.originY + (event.clientY - pan.startClientY),
    }));
  }

  function endPan(event: ReactPointerEvent<HTMLDivElement>) {
    const selection = selectionRef.current;
    if (selection) {
      selectionRef.current = null;
      setSelectionBox(null);
      if (selection.moved) {
        const worldX1 = (Math.min(selection.startX, selection.currentX) - viewport.x) / viewport.scale;
        const worldX2 = (Math.max(selection.startX, selection.currentX) - viewport.x) / viewport.scale;
        const worldY1 = (Math.min(selection.startY, selection.currentY) - viewport.y) / viewport.scale;
        const worldY2 = (Math.max(selection.startY, selection.currentY) - viewport.y) / viewport.scale;
        const ids = nodes
          .filter((node) => {
            const box = layout.byId.get(node.id);
            if (!box) return false;
            return (
              box.x < worldX2 &&
              box.x + box.width > worldX1 &&
              box.y < worldY2 &&
              box.y + box.height > worldY1
            );
          })
          .map((node) => node.id);
        if (event.shiftKey) {
          setSelectedIds((current) => [...new Set([...current, ...ids])]);
        } else {
          setSelectedIds(ids);
        }
      } else {
        setSelectedIds([]);
      }
      return;
    }

    panRef.current = null;
    setIsPanning(false);
  }

  function handleCanvasDoubleClick(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.closest('[data-canvas-item]')) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const worldX = (event.clientX - rect.left - viewport.x) / viewport.scale;
    const worldY = (event.clientY - rect.top - viewport.y) / viewport.scale;
    void createNote(null, worldX, worldY);
  }

  // ── 节点拖拽定位 ────────────────────────────────────────────

  function beginNodeDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    node: MapNodeRecord,
    box: Box,
  ) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    lockTextSelection();

    const isSelected = selectedIds.includes(node.id);
    if (!isSelected && selectedIds.length > 0) setSelectedIds([]);

    const groupIds =
      isSelected && selectedIds.length > 1
        ? selectedIds
        : dragSubtree
          ? [node.id, ...descendantIds(node.id)]
          : [node.id];

    const group = groupIds.flatMap((id) => {
      const target = layout.byId.get(id);
      return target ? [{ id, x: target.x, y: target.y }] : [];
    });

    nodeDragRef.current = {
      id: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: box.x,
      originY: box.y,
      lastX: box.x,
      lastY: box.y,
      moved: false,
      group,
    };
    suppressClickRef.current = 0;
    setDraggingNodeId(node.id);
  }

  function moveNodeDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = nodeDragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startClientX) / viewport.scale;
    const dy = (event.clientY - drag.startClientY) / viewport.scale;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    drag.lastX = drag.originX + dx;
    drag.lastY = drag.originY + dy;
    setLocalPositions((current) => {
      const next = { ...current };
      for (const item of drag.group) {
        next[item.id] = { x: item.x + dx, y: item.y + dy };
      }
      return next;
    });
  }

  async function endNodeDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    node: MapNodeRecord,
  ) {
    const drag = nodeDragRef.current;
    if (!drag) return;
    nodeDragRef.current = null;
    setDraggingNodeId(null);
    unlockTextSelection();
    if (!drag.moved) return;

    suppressClickRef.current = Date.now() + 300;
    const dx = drag.lastX - drag.originX;
    const dy = drag.lastY - drag.originY;
    const result =
      drag.group.length > 1
        ? await callNodes('PATCH', {
            positions: drag.group.map((item) => ({
              id: item.id,
              x: Math.round(item.x + dx),
              y: Math.round(item.y + dy),
            })),
          })
        : await callNodes('PATCH', {
            nodeId: node.id,
            posX: Math.round(drag.lastX),
            posY: Math.round(drag.lastY),
          });

    if (!result) {
      setLocalPositions((current) => {
        const next = { ...current };
        for (const item of drag.group) delete next[item.id];
        return next;
      });
    }
  }

  async function resetPositions() {
    if (!window.confirm('清空全部自定义节点位置，回到自动树布局？')) return;
    setLocalPositions({});
    await callNodes('PATCH', { resetPositions: true });
  }

  async function resetSubtreePositions(node: MapNodeRecord) {
    if (!window.confirm(`清空「${node.title}」及其子节点的自定义位置，让子树回到自动布局？`)) return;
    setLocalPositions({});
    await callNodes('PATCH', { resetSubtreePositions: node.id });
  }

  /** 框选后批量删除（进回收站，沿用 map_node 恢复能力）。 */
  async function deleteSelected() {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`删除选中的 ${selectedIds.length} 个节点及其子节点？可在回收站恢复。`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/nodes`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nodeIds: selectedIds }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; deleted?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      setSelectedIds([]);
      setFocusNodeId((current) => (current !== null && selectedIds.includes(current) ? null : current));
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  function visualStateOf(node: MapNodeRecord): NodeVisualState {
    const info = locks.get(node.id);
    if (info?.locked) return 'locked';
    if (node.doneByUser) return 'done';
    if (nextStep?.node.id === node.id) return 'next';
    return 'idle';
  }

  /** 生成当前画布的独立 SVG（节点 + 连线 + 便签，可选图例/资料之外/视口范围）。 */
  function buildExportSvg(options: ExportOptions = DEFAULT_EXPORT_OPTIONS): {
    svg: string;
    width: number;
    height: number;
  } {
    const pad = 56;
    let minX = layout.bounds.minX;
    let minY = layout.bounds.minY;
    let maxX = layout.bounds.maxX;
    let maxY = layout.bounds.maxY;

    const noteBoxes = noteItems.flatMap((note) => {
      if (note.nodeId !== null && !layout.byId.get(note.nodeId)) return [];
      const pos = notePosition(note);
      const lines = wrapNoteText(note.text);
      const height = 34 + lines.length * 15;
      minX = Math.min(minX, pos.x);
      minY = Math.min(minY, pos.y);
      maxX = Math.max(maxX, pos.x + 208);
      maxY = Math.max(maxY, pos.y + height);
      return [{ note, pos, lines, height }];
    });

    const fullX = minX - pad;
    const fullY = minY - pad;
    const fullWidth = Math.max(1, maxX - minX + pad * 2);
    const fullHeight = Math.max(1, maxY - minY + pad * 2);

    const frame =
      options.scope === 'viewport'
        ? {
            x: -viewport.x / viewport.scale,
            y: -viewport.y / viewport.scale,
            width: Math.max(1, canvasSize.width / viewport.scale),
            height: Math.max(1, canvasSize.height / viewport.scale),
          }
        : { x: fullX, y: fullY, width: fullWidth, height: fullHeight };

    const outTopics = options.includeOutOfScope
      ? map.outOfScope.map((topic) => ({
          title: truncateText(topic.title, 20),
          lines: wrapText(topic.reason, 22, 3),
        }))
      : [];
    const outPanelWidth = 300;
    const outPanelHeight =
      outTopics.length > 0
        ? 44 + outTopics.reduce((sum, topic) => sum + 16 + topic.lines.length * 13 + 8, 0)
        : 0;
    const footer = options.scope === 'full' && outTopics.length > 0 ? outPanelHeight + 24 : 0;

    const width = options.scope === 'viewport' ? Math.max(1, canvasSize.width) : fullWidth;
    const height =
      options.scope === 'viewport' ? Math.max(1, canvasSize.height) : fullHeight + footer;
    const viewHeight = options.scope === 'viewport' ? frame.height : fullHeight + footer;
    const parts: string[] = [];

    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="${Math.round(frame.x)} ${Math.round(frame.y)} ${Math.round(frame.width)} ${Math.round(viewHeight)}">`,
    );
    parts.push(
      `<rect x="${Math.round(frame.x)}" y="${Math.round(frame.y)}" width="${Math.round(frame.width)}" height="${Math.round(viewHeight)}" fill="#ffffff"/>`,
    );

    for (const edge of layout.edges) {
      parts.push(
        `<path d="${edge.path}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>`,
      );
    }
    for (const edge of layout.edges) {
      if (!edgeHref(edge)) continue;
      parts.push(
        `<circle cx="${edge.midX}" cy="${edge.midY}" r="4" fill="#2563eb" stroke="#ffffff" stroke-width="1.5"/>`,
      );
    }

    parts.push(
      `<rect x="${layout.root.x}" y="${layout.root.y}" width="${layout.root.width}" height="${layout.root.height}" rx="12" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>`,
    );
    parts.push(
      `<text x="${layout.root.x + 16}" y="${layout.root.y + 30}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="14" font-weight="600" fill="#0f172a">${escapeXml(truncateText(map.filename, 22))}</text>`,
    );
    parts.push(
      `<text x="${layout.root.x + 16}" y="${layout.root.y + 50}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="12" fill="#64748b">${escapeXml(truncateText(`${map.subject}${map.edition ? ` · ${map.edition}` : ''}`, 26))}</text>`,
    );

    for (const node of nodes) {
      const box = layout.byId.get(node.id);
      if (!box) continue;
      const state = visualStateOf(node);
      const colors = EXPORT_STATE[state];
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" fill="${colors.fill}" stroke="${colors.stroke}" stroke-width="1.5"/>`,
      );
      parts.push(
        `<text x="${box.x + 12}" y="${box.y + 26}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="13" fill="${colors.text}">${escapeXml(truncateText(`${node.ordinal + 1}. ${node.title}`, 16))}</text>`,
      );
      parts.push(
        `<text x="${box.x + 12}" y="${box.y + 46}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="11" fill="#64748b">${escapeXml(`难度 ${node.difficulty} · ${stateLabel(state)}`)}</text>`,
      );
    }

    for (const box of noteBoxes) {
      parts.push(
        `<rect x="${box.pos.x}" y="${box.pos.y}" width="208" height="${box.height}" rx="8" fill="#fffbeb" stroke="#fcd34d" stroke-width="1.5"/>`,
      );
      box.lines.forEach((line, index) => {
        parts.push(
          `<text x="${box.pos.x + 10}" y="${box.pos.y + 20 + index * 15}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="11" fill="#92400e">${escapeXml(line)}</text>`,
        );
      });
    }

    if (options.includeLegend) {
      const lx = frame.x + 16;
      const ly = frame.y + 16;
      parts.push(
        `<rect x="${lx}" y="${ly}" width="276" height="84" rx="8" fill="#ffffff" fill-opacity="0.94" stroke="#cbd5e1"/>`,
      );
      parts.push(
        `<text x="${lx + 12}" y="${ly + 20}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="12" font-weight="600" fill="#334155">图例</text>`,
      );
      const legend = [
        { label: '未解锁', fill: '#fef2f2', stroke: '#f87171' },
        { label: '已完成', fill: '#f0fdf4', stroke: '#4ade80' },
        { label: '下一步', fill: '#eff6ff', stroke: '#3b82f6' },
        { label: '连线圆点 = 原文', fill: '#ffffff', stroke: '#2563eb' },
      ];
      legend.forEach((item, index) => {
        const ix = lx + 12 + (index % 2) * 130;
        const iy = ly + 36 + Math.floor(index / 2) * 24;
        parts.push(
          `<rect x="${ix}" y="${iy}" width="12" height="12" rx="3" fill="${item.fill}" stroke="${item.stroke}" stroke-width="1.5"/>`,
        );
        parts.push(
          `<text x="${ix + 18}" y="${iy + 10}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="11" fill="#475569">${escapeXml(item.label)}</text>`,
        );
      });
    }

    if (outTopics.length > 0) {
      const panelX =
        options.scope === 'full'
          ? frame.x + 16
          : frame.x + frame.width - outPanelWidth - 16;
      const panelY =
        options.scope === 'full'
          ? frame.y + fullHeight + 24
          : Math.max(frame.y + 16, frame.y + frame.height - outPanelHeight - 16);
      parts.push(
        `<rect x="${panelX}" y="${panelY}" width="${outPanelWidth}" height="${outPanelHeight}" rx="10" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>`,
      );
      parts.push(
        `<text x="${panelX + 12}" y="${panelY + 22}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="12" font-weight="600" fill="#334155">资料之外（${outTopics.length}）</text>`,
      );
      let cursor = panelY + 40;
      for (const topic of outTopics) {
        parts.push(
          `<text x="${panelX + 12}" y="${cursor}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="11" fill="#0f172a">${escapeXml(topic.title)}</text>`,
        );
        cursor += 16;
        for (const line of topic.lines) {
          parts.push(
            `<text x="${panelX + 12}" y="${cursor}" font-family="system-ui, -apple-system, Segoe UI, Microsoft YaHei, sans-serif" font-size="10" fill="#64748b">${escapeXml(line)}</text>`,
          );
          cursor += 13;
        }
        cursor += 8;
      }
    }

    parts.push('</svg>');
    return { svg: parts.join(''), width, height };
  }

  function triggerDownload(href: string, filename: string) {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  function exportSvgFile() {
    const { svg } = buildExportSvg(exportOptions);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `learnbase-map-${map.id}.svg`);
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /** 打印 / 另存为 PDF：使用完整画布与打印样式，不引入依赖。 */
  function printExportPdf() {
    const { svg } = buildExportSvg({
      ...exportOptions,
      scope: 'full',
      includeOutOfScope: true,
    });
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>学习地图</title><style>@page{size:landscape;margin:10mm}body{margin:0;background:#fff}svg{width:100%;height:auto;display:block}</style></head><body>${svg}</body></html>`;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.srcdoc = html;
    iframe.onload = () => {
      const win = iframe.contentWindow;
      if (!win) {
        setError('打印窗口初始化失败，请改用导出 SVG。');
        iframe.remove();
        return;
      }
      win.focus();
      win.print();
      window.setTimeout(() => iframe.remove(), 5000);
    };
    document.body.appendChild(iframe);
  }

  async function exportPngFile() {
    setExporting(true);
    setError(null);
    const url = URL.createObjectURL(
      new Blob([buildExportSvg(exportOptions).svg], { type: 'image/svg+xml;charset=utf-8' }),
    );
    try {
      const image = new Image();
      image.decoding = 'async';
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('svg load failed'));
        image.src = url;
      });
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale) || 1;
      canvas.height = Math.round(image.height * scale) || 1;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('canvas context unavailable');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.scale(scale, scale);
      context.drawImage(image, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('png encode failed');
      const pngUrl = URL.createObjectURL(blob);
      triggerDownload(pngUrl, `learnbase-map-${map.id}.png`);
      window.setTimeout(() => URL.revokeObjectURL(pngUrl), 2000);
    } catch {
      setError('导出 PNG 失败，可先导出 SVG 后再转换。');
    } finally {
      URL.revokeObjectURL(url);
      setExporting(false);
    }
  }

  // ── 便签 CRUD 与拖拽 ───────────────────────────────────────

  function notePosition(note: MapNoteRecord): { x: number; y: number } {
    if (note.nodeId === null) return { x: note.x, y: note.y };
    const box = layout.byId.get(note.nodeId);
    return box ? { x: box.x + note.x, y: box.y + note.y } : { x: note.x, y: note.y };
  }

  async function patchNote(
    noteId: number,
    patch: { text?: string; x?: number; y?: number },
  ): Promise<boolean> {
    try {
      const response = await fetch(`/api/map/${map.id}/notes`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ noteId, ...patch }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存便签失败（HTTP ${response.status}）。`);
        router.refresh();
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
      return false;
    }
  }

  async function createNote(
    nodeId: number | null,
    x: number,
    y: number,
    text = '',
  ) {
    setError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nodeId, x, y, text }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; id?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.id) {
        setError(data?.error ?? `新建便签失败（HTTP ${response.status}）。`);
        return;
      }
      const note: MapNoteRecord = {
        id: data.id,
        mapId: map.id,
        nodeId,
        x: Math.round(x),
        y: Math.round(y),
        text,
        createdAt: new Date().toISOString(),
      };
      setNoteItems((current) => [...current, note]);
      setNoteDrafts((current) => ({ ...current, [note.id]: text }));
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    }
  }

  function addNoteForNode(node: MapNodeRecord) {
    const count = noteItems.filter((note) => note.nodeId === node.id).length;
    void createNote(node.id, 252, 10 + count * 62);
  }

  async function saveNoteText(note: MapNoteRecord) {
    const draft = noteDrafts[note.id];
    if (draft === undefined || draft.trim() === note.text) return;
    const text = draft.trim();
    if (!text) {
      setNotice('便签内容不能为空，已恢复上一次内容。');
      setNoteDrafts((current) => ({ ...current, [note.id]: note.text }));
      return;
    }
    setNoteItems((current) =>
      current.map((item) => (item.id === note.id ? { ...item, text } : item)),
    );
    await patchNote(note.id, { text });
  }

  async function removeNote(note: MapNoteRecord) {
    if (!window.confirm('删除这条便签？')) return;
    try {
      const response = await fetch(`/api/map/${map.id}/notes`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ noteId: note.id }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除便签失败（HTTP ${response.status}）。`);
        return;
      }
      setNoteItems((current) => current.filter((item) => item.id !== note.id));
      setUndoNote(note);
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => {
        setUndoNote(null);
        undoTimerRef.current = null;
      }, 8000);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    }
  }

  async function undoDeleteNote() {
    const note = undoNote;
    if (!note) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoNote(null);
    try {
      const response = await fetch(`/api/map/${map.id}/notes`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ noteId: note.id, restore: true }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `恢复便签失败（HTTP ${response.status}）。`);
        return;
      }
      setNoteItems((current) =>
        current.some((item) => item.id === note.id) ? current : [...current, note],
      );
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    }
  }

  function beginNoteDrag(event: ReactPointerEvent<HTMLElement>, note: MapNoteRecord) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    lockTextSelection();
    noteDragRef.current = {
      id: note.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: note.x,
      originY: note.y,
      lastX: note.x,
      lastY: note.y,
    };
    setDraggingNoteId(note.id);
  }

  function moveNoteDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = noteDragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startClientX) / viewport.scale;
    const dy = (event.clientY - drag.startClientY) / viewport.scale;
    drag.lastX = drag.originX + dx;
    drag.lastY = drag.originY + dy;
    setNoteItems((current) =>
      current.map((note) =>
        note.id === drag.id ? { ...note, x: drag.lastX, y: drag.lastY } : note,
      ),
    );
  }

  async function endNoteDrag(event: ReactPointerEvent<HTMLElement>, note: MapNoteRecord) {
    const drag = noteDragRef.current;
    if (!drag) return;
    noteDragRef.current = null;
    setDraggingNoteId(null);
    unlockTextSelection();
    if (Math.hypot(drag.lastX - drag.originX, drag.lastY - drag.originY) < 1) return;
    await patchNote(note.id, { x: Math.round(drag.lastX), y: Math.round(drag.lastY) });
  }

  async function callNodes(
    method: 'POST' | 'PATCH' | 'DELETE',
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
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

  /** 生成候选草稿（不写库）：AI 搜索或 AI 挑资源。 */
  async function requestCandidates(
    mode: 'search' | 'ai_pick',
    options: { level?: MapLevel; nodeIds?: number[] } = {},
  ) {
    if (subsectionNodes.length === 0) {
      setResourceNotice('地图还没有小节节点，请先补充小节后再绑定资源。');
      return;
    }
    if (mode === 'search' && !searchAvailable) {
      setResourceNotice(`联网检索未配置：${SEARCH_CHANNEL_HINT}。`);
      return;
    }
    if (mode === 'ai_pick' && !aiConfigured) {
      setResourceNotice('模型未配置，AI 挑资源不可用；请先到设置页配置模型服务商与 Key。');
      return;
    }

    setCandidateLoading(true);
    setResourceNotice(null);
    setError(null);
    setCandidateNote(null);

    const payload = options.nodeIds?.length
      ? { mode, nodeIds: options.nodeIds }
      : { mode, level: options.level ?? resourceLevel };

    try {
      const response = await fetch(`/api/map/${map.id}/resources/suggest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            candidates?: ResourceCandidate[];
            failed?: number;
            batchCount?: number;
            maxBatchNodes?: number;
            error?: string;
          }
        | null;

      if (!response.ok || !data?.ok || !Array.isArray(data.candidates)) {
        setResourceNotice(data?.error ?? `候选生成失败（HTTP ${response.status}）。`);
        return;
      }
      if (data.candidates.length === 0) {
        setResourceNotice(
          data.failed
            ? `候选生成失败（${data.failed} 批未返回结果），请稍后重试。`
            : '没有获取到候选资源。',
        );
        return;
      }

      setCandidateFilter('all');
      setCandidateKeyword('');
      setCollapsedGroups([]);
      setCrossDuplicateMode('skip');
      setMergeDecisions({});
      setCandidateDrafts(
        data.candidates.map((candidate) => ({
          candidate,
          checked: true,
          targetNodeId: defaultSubsectionFor(candidate.nodeId),
        })),
      );
    } catch {
      setResourceNotice('请求失败，请确认本地服务仍在运行。');
    } finally {
      setCandidateLoading(false);
    }
  }

  function updateCandidate(index: number, patch: Partial<CandidateDraft>) {
    setCandidateDrafts((current) =>
      current ? current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)) : current,
    );
  }

  function cancelAllCandidates() {
    setCandidateDrafts((current) =>
      current ? current.map((draft) => ({ ...draft, checked: false })) : current,
    );
    setCandidateNote('已取消全部勾选，未写入任何资源。');
  }

  /** 当前筛选下全选 / 全不选。 */
  function toggleVisibleCandidates(checked: boolean) {
    const visible = new Set(filteredCandidates.map((item) => item.index));
    setCandidateDrafts((current) =>
      current
        ? current.map((draft, index) => (visible.has(index) ? { ...draft, checked } : draft))
        : current,
    );
    setCandidateNote(null);
  }

  /** 把已勾选候选批量改绑到指定小节。 */
  function applyBatchTarget(nodeId: number) {
    if (!nodeId) return;
    setCandidateDrafts((current) =>
      current
        ? current.map((draft) => (draft.checked ? { ...draft, targetNodeId: nodeId } : draft))
        : current,
    );
    setCandidateNote('已把勾选的候选改绑到新的目标小节。');
  }

  async function confirmCandidates() {
    if (!candidateDrafts || candidateDrafts.length === 0) return;
    const selected = candidateDrafts.filter((draft) => draft.checked && draft.targetNodeId > 0);
    if (selected.length === 0) {
      setCandidateNote('请至少勾选一条资源，或直接关闭弹层。');
      return;
    }

    const duplicates = selected
      .map((draft) => ({
        draft,
        hit: duplicateForCandidate(draft.candidate, draft.targetNodeId),
      }))
      .filter(
        (item): item is {
          draft: CandidateDraft;
          hit: { nodeId: number; nodeTitle: string; resourceId: number; note: string; title: string; kind: string };
        } => item.hit !== null,
      );
    const duplicateDrafts = new Set(duplicates.map((item) => item.draft));
    const crossSkipped =
      crossDuplicateMode === 'skip' ? duplicates.length : 0;
    const finalSelected =
      crossDuplicateMode === 'write'
        ? selected
        : selected.filter((draft) => !duplicateDrafts.has(draft));
    if (finalSelected.length === 0 && !(crossDuplicateMode === 'merge' && duplicates.length > 0)) {
      setCandidateNote(
        crossDuplicateMode === 'skip'
          ? '勾选的资源都已在其他小节存在，已全部跳过；可改为「合并备注」或「仍然写入」后重试。'
          : '请至少勾选一条资源，或直接关闭弹层。',
      );
      return;
    }

    setCandidateSaving(true);
    setCandidateNote(null);
    try {
      let merged = 0;
      if (crossDuplicateMode === 'merge') {
        for (const { draft, hit } of duplicates) {
          const decision =
            mergeDecisions[candidateMergeKey(draft.candidate, draft.targetNodeId)] ?? 'append';
          if (decision === 'keep') continue;
          const extra = (draft.candidate.note ?? '').trim();
          let nextNote: string;
          if (decision === 'replace') {
            nextNote = extra.slice(0, 240);
          } else {
            if (!extra || hit.note.includes(extra)) continue;
            nextNote = (hit.note ? `${hit.note} / ${extra}` : extra).slice(0, 240);
          }
          if (nextNote === hit.note) continue;
          const mergeResponse = await fetch(`/api/map/${map.id}/resources`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ resourceId: hit.resourceId, note: nextNote }),
          });
          const mergeData = (await mergeResponse.json().catch(() => null)) as
            | { ok?: boolean; error?: string }
            | null;
          if (!mergeResponse.ok || !mergeData?.ok) {
            setCandidateNote(
              mergeData?.error ?? `合并备注失败（HTTP ${mergeResponse.status}）。`,
            );
            return;
          }
          merged += 1;
        }
      }

      if (finalSelected.length === 0) {
        setCandidateDrafts(null);
        setResourceNotice(`已合并 ${merged} 条备注到已有资源，没有新增资源。`);
        router.refresh();
        return;
      }

      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: finalSelected.map((draft) => ({
            nodeId: draft.targetNodeId,
            title: draft.candidate.title,
            url: draft.candidate.url,
            kind: draft.candidate.kind,
            source: draft.candidate.source,
            note: draft.candidate.note,
          })),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; added?: number; skipped?: number; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setCandidateNote(data?.error ?? `写入失败（HTTP ${response.status}）。`);
        return;
      }

      setCandidateDrafts(null);
      setResourceNotice(
        `已新增 ${data.added ?? 0} 条外部资源${data.skipped ? `，跳过 ${data.skipped} 条重复` : ''}${
          crossSkipped ? `，跳过 ${crossSkipped} 条跨节点重复` : ''
        }${merged ? `，合并 ${merged} 条备注到已有资源` : ''}。`,
      );
      router.refresh();
    } catch {
      setCandidateNote('请求失败，请确认本地服务仍在运行。');
    } finally {
      setCandidateSaving(false);
    }
  }

  function openResourceTarget(node: MapNodeRecord) {
    setResourceTarget(node);
    setResourcePage(1);
    setResourceEditId(null);
    setResourceError(null);
    setResourceSelected([]);
  }

  function closeResourceTarget() {
    setResourceTarget(null);
    setResourceEditId(null);
    setResourceError(null);
    setResourceSelected([]);
  }

  async function removeResource(resourceId: number) {
    if (!map) return;
    setBusy(true);
    setResourceError(null);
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
        setResourceError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      setResourceTarget((current) =>
        current
          ? { ...current, resources: current.resources.filter((item) => item.id !== resourceId) }
          : current,
      );
      setResourceSelected((current) => current.filter((id) => id !== resourceId));
      router.refresh();
    } catch {
      setResourceError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  function startEditResource(resource: NodeResource) {
    setResourceEditId(resource.id);
    setResourceEditTitle(resource.title);
    setResourceEditNote(resource.note);
    setResourceError(null);
  }

  async function saveResourceEdit(resourceId: number) {
    if (!map) return;
    const title = resourceEditTitle.trim();
    if (!title) {
      setResourceError('标题不能为空。');
      return;
    }
    const note = resourceEditNote.trim();
    setResourceEditBusy(true);
    setResourceError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId, title, note }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setResourceError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }
      setResourceTarget((current) =>
        current
          ? {
              ...current,
              resources: current.resources.map((item) =>
                item.id === resourceId ? { ...item, title, note } : item,
              ),
            }
          : current,
      );
      setResourceEditId(null);
      router.refresh();
    } catch {
      setResourceError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setResourceEditBusy(false);
    }
  }

  async function toggleResourceBroken(resource: NodeResource) {
    if (!map) return;
    const nextBroken = !resource.broken;
    setResourceBusyId(resource.id);
    setResourceError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId: resource.id, broken: nextBroken }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setResourceError(data?.error ?? `更新失败（HTTP ${response.status}）。`);
        return;
      }
      setResourceTarget((current) =>
        current
          ? {
              ...current,
              resources: current.resources.map((item) =>
                item.id === resource.id ? { ...item, broken: nextBroken } : item,
              ),
            }
          : current,
      );
      router.refresh();
    } catch {
      setResourceError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setResourceBusyId(null);
    }
  }

  function toggleResourceSelected(resourceId: number) {
    setResourceSelected((current) =>
      current.includes(resourceId)
        ? current.filter((id) => id !== resourceId)
        : [...current, resourceId],
    );
  }

  function toggleVisibleResourcesSelected(checked: boolean) {
    const visible = resourceVisibleItems.map((item) => item.id);
    setResourceSelected((current) => {
      if (!checked) return current.filter((id) => !visible.includes(id));
      const merged = new Set([...current, ...visible]);
      return [...merged];
    });
  }

  async function toggleResourcePinned(resource: NodeResource) {
    if (!map) return;
    const nextPinned = !resource.pinned;
    setResourceBusyId(resource.id);
    setResourceError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId: resource.id, pinned: nextPinned }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setResourceError(data?.error ?? `更新失败（HTTP ${response.status}）。`);
        return;
      }
      setResourceTarget((current) =>
        current
          ? {
              ...current,
              resources: sortResourceItems(
                current.resources.map((item) =>
                  item.id === resource.id ? { ...item, pinned: nextPinned } : item,
                ),
              ),
            }
          : current,
      );
      router.refresh();
    } catch {
      setResourceError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setResourceBusyId(null);
    }
  }

  async function markSelectedResourcesBroken(broken: boolean) {
    if (!map || resourceSelected.length === 0) return;
    setResourceBulkBusy(true);
    setResourceError(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceIds: resourceSelected, broken }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; updated?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setResourceError(data?.error ?? `批量更新失败（HTTP ${response.status}）。`);
        return;
      }
      const selected = new Set(resourceSelected);
      setResourceTarget((current) =>
        current
          ? {
              ...current,
              resources: current.resources.map((item) =>
                selected.has(item.id) ? { ...item, broken } : item,
              ),
            }
          : current,
      );
      setResourceSelected([]);
      router.refresh();
    } catch {
      setResourceError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setResourceBulkBusy(false);
    }
  }

  /** 手动添加成功后立即更新当前弹层列表，并刷新地图数据。 */
  function handleManualResourceAdded(resource: NodeResource) {
    setResourceTarget((current) =>
      current
        ? { ...current, resources: sortResourceItems([...current.resources, resource]) }
        : current,
    );
    const nextCount = (resourceTarget?.resources.length ?? 0) + 1;
    setResourcePage(Math.ceil(nextCount / RESOURCE_PAGE_SIZE));
    router.refresh();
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

  /** 画布中的节点卡：绝对定位，拖动改变坐标；点击打开聚焦面板。 */
  function renderNodeCard(node: MapNodeRecord, box: Box) {
    const state = visualStateOf(node);
    const dimmed = displayMode === 'sprint' && node.doneByUser;
    const selected = selectedIds.includes(node.id);

    return (
      <div
        key={node.id}
        data-canvas-item
        className="absolute"
        style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      >
        <button
          type="button"
          onClick={() => {
            if (Date.now() < suppressClickRef.current) return;
            if (selectionMode) {
              setSelectedIds((current) =>
                current.includes(node.id)
                  ? current.filter((id) => id !== node.id)
                  : [...current, node.id],
              );
              return;
            }
            requestFocus(node);
          }}
          onPointerDown={(event) => beginNodeDrag(event, node, box)}
          onPointerMove={moveNodeDrag}
          onPointerUp={(event) => void endNodeDrag(event, node)}
          className={`${nodeCardClass(state, dimmed)} h-full cursor-grab touch-none ${
            draggingNodeId === node.id ? 'cursor-grabbing shadow-card' : ''
          } ${selected ? 'outline outline-2 outline-offset-2 outline-accent' : ''}`}
          title={node.title}
          aria-label={`${LEVEL_LABELS[node.level]} ${node.title}（${stateLabel(state)}）`}
          aria-pressed={selectionMode ? selected : undefined}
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
      </div>
    );
  }

  /** 连线上的原文跳转点：任一端绑定原文位置时显示。 */
  function edgeHref(edge: { parentId: number; childId: number }): string | null {
    const child = edge.childId === ROOT_ID ? null : nodeById.get(edge.childId);
    const parent = edge.parentId === ROOT_ID ? null : nodeById.get(edge.parentId);
    const bound =
      child?.documentId && child.location
        ? child
        : parent?.documentId && parent.location
          ? parent
          : null;
    return bound ? nodeTitleHref(bound) : null;
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3">
        <Link
          href="/map"
          className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
        >
          ← 地图清单
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-semibold text-ink">{map.filename}</p>
          <p className="mt-0.5 text-meta app-subtle">
            {map.subject}
            {map.edition ? ` · ${map.edition}` : ''} · {nodes.length} 个节点
          </p>
        </div>
        <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
          {map.hasCatalog ? '已识别目录' : '未识别目录（学科由用户填写）'}
        </span>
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

      <div className="mt-3 flex flex-wrap items-stretch gap-2">
        <div className="min-w-0 flex-1 rounded-control border border-brand/40 bg-brand/5 px-3 py-2 text-body">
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

        <div className="flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface px-3 py-2">
          <label htmlFor="resource-level" className="text-meta app-subtle">
            外部资源层级
          </label>
          <select
            id="resource-level"
            value={resourceLevel}
            onChange={(event) => setResourceLevel(event.target.value as MapLevel)}
            className="control-md rounded-control border border-line-strong bg-surface px-2 text-ink"
          >
            <option value="chapter">章</option>
            <option value="section">节</option>
            <option value="subsection">小节</option>
          </select>
          <button
            type="button"
            disabled={candidateLoading || !searchAvailable}
            title={
              searchAvailable
                ? `按所选层级搜索网课/资料（当前通道：${searchChannelLabel(searchChannel)}）`
                : `联网检索未配置：${SEARCH_CHANNEL_HINT}`
            }
            onClick={() => void requestCandidates('search')}
            className="inline-flex control-sm items-center rounded-control border border-brand px-3 text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {candidateLoading ? '生成中…' : 'AI 搜索'}
          </button>
          <button
            type="button"
            disabled={candidateLoading || !aiConfigured}
            title={
              aiConfigured
                ? '让模型按所选层级推荐网课、书籍、网站或文章（只生成候选，确认后入库）'
                : '模型未配置：请先到设置页配置模型服务商与 Key'
            }
            onClick={() => void requestCandidates('ai_pick')}
            className="inline-flex control-sm items-center rounded-control border border-accent-line bg-accent-surface px-3 text-accent hover:bg-accent-surface/70 disabled:cursor-not-allowed disabled:opacity-50"
          >
            AI 挑资源
          </button>
          <Link
            href={`/map/${map.id}/resources`}
            className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-3 text-muted hover:bg-canvas hover:text-ink"
          >
            资源汇总
          </Link>
          {!searchAvailable ? (
            <span className="text-meta app-subtle">
              联网检索未配置：{SEARCH_CHANNEL_HINT}。
              <Link
                href="/settings"
                className="underline decoration-line-strong underline-offset-4 hover:decoration-ink"
              >
                去设置
              </Link>
            </span>
          ) : null}
          {!aiConfigured ? (
            <span className="text-meta app-subtle">
              模型未配置，AI 挑资源不可用；
              <Link
                href="/settings"
                className="underline decoration-line-strong underline-offset-4 hover:decoration-ink"
              >
                去设置
              </Link>
            </span>
          ) : null}
          {resourceNotice ? <span className="text-meta app-muted">{resourceNotice}</span> : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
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
              className={`inline-flex control-sm items-center rounded-[6px] px-2.5 transition-colors ${
                displayMode === option.value
                  ? 'bg-brand text-brand-contrast'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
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
            <span className="h-2 w-2 rounded-full bg-brand" aria-hidden />
            连线圆点 = 可跳转原文
          </span>
        </span>
      </div>

      <div
        ref={canvasRef}
        role="application"
        aria-label="学习地图画布"
        className={`relative mt-3 h-[72vh] min-h-[520px] select-none overflow-hidden rounded-card border border-line bg-canvas ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        onPointerDown={beginPan}
        onPointerMove={movePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onDoubleClick={handleCanvasDoubleClick}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
          }}
        >
          <svg
            className="absolute left-0 top-0 overflow-visible text-warning"
            width={Math.max(1, layout.bounds.maxX + 400)}
            height={Math.max(1, layout.bounds.maxY + 400)}
            aria-hidden
          >
            {layout.edges.map((edge) => (
              <path
                key={edge.key}
                d={edge.path}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
              />
            ))}
          </svg>

          {layout.edges.map((edge) => {
            const href = edgeHref(edge);
            if (!href) return null;
            return (
              <Link
                key={`dot-${edge.key}`}
                href={href}
                title="打开来源原文位置"
                aria-label="打开来源原文位置"
                data-canvas-item
                className="absolute z-10 flex h-5 w-5 items-center justify-center rounded-full border border-brand bg-surface text-brand shadow-sm hover:bg-brand hover:text-brand-contrast"
                style={{ left: edge.midX - 10, top: edge.midY - 10 }}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <span className="h-2 w-2 rounded-full bg-current" />
              </Link>
            );
          })}

          <div
            data-canvas-item
            className="absolute flex items-center gap-3 rounded-card border border-line-strong bg-surface px-4 shadow-sm"
            style={{
              left: layout.root.x,
              top: layout.root.y,
              width: layout.root.width,
              height: layout.root.height,
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-meta font-semibold text-brand-contrast">
              根
            </span>
            <div className="min-w-0">
              <p className="truncate text-body font-semibold text-ink">{map.filename}</p>
              <p className="mt-0.5 truncate text-meta app-subtle">
                {map.subject}
                {map.edition ? ` · ${map.edition}` : ''}
              </p>
            </div>
          </div>

          {renderNodes.map((node) => {
            const box = layout.byId.get(node.id);
            return box ? renderNodeCard(node, box) : null;
          })}

          {noteItems.map((note) => {
            if (note.nodeId !== null && !layout.byId.get(note.nodeId)) return null;
            const pos = notePosition(note);
            return (
              <div
                key={`note-${note.id}`}
                data-canvas-item
                className="app-pop absolute z-20 w-52 rounded-control border border-warning-line bg-warning-surface/95 p-2 shadow-popover"
                style={{ left: pos.x, top: pos.y }}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="cursor-grab touch-none rounded px-1 text-meta text-warning"
                    title="拖动便签"
                    onPointerDown={(event) => beginNoteDrag(event, note)}
                    onPointerMove={moveNoteDrag}
                    onPointerUp={(event) => void endNoteDrag(event, note)}
                  >
                    ⋮⋮ 便签{note.nodeId !== null ? '（跟随节点）' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => void removeNote(note)}
                    className="rounded px-1 text-meta text-danger hover:bg-danger-surface"
                    aria-label="删除便签"
                  >
                    ×
                  </button>
                </div>
                <textarea
                  value={noteDrafts[note.id] ?? note.text}
                  onChange={(event) =>
                    setNoteDrafts((current) => ({ ...current, [note.id]: event.target.value }))
                  }
                  onBlur={() => void saveNoteText(note)}
                  rows={3}
                  placeholder="（空白便签）"
                  className="mt-1 w-full resize-y select-text rounded-control border border-warning-line bg-surface px-2 py-1 text-meta text-ink placeholder:italic focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                />
              </div>
            );
          })}
        </div>

        {selectionBox ? (
          <div
            className="pointer-events-none absolute z-30 rounded-sm border-2 border-brand bg-brand/10"
            style={{
              left: selectionBox.x,
              top: selectionBox.y,
              width: selectionBox.width,
              height: selectionBox.height,
            }}
          />
        ) : null}

        <div
          className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5 rounded-control border border-line bg-surface/95 px-2 py-1.5 text-meta shadow-sm backdrop-blur"
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={fitView}
            className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-2.5 text-meta text-muted hover:bg-canvas hover:text-ink"
          >
            回到中心
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void resetPositions()}
            className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-2.5 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
          >
            重排
          </button>
          <button
            type="button"
            aria-pressed={selectionMode}
            onClick={() => {
              setSelectionMode((current) => !current);
              if (selectionMode) setSelectedIds([]);
            }}
            className={`inline-flex control-sm items-center rounded-control border px-2.5 ${
              selectionMode
                ? 'border-accent bg-accent-surface text-accent'
                : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
            }`}
          >
            框选
          </button>
          {selectedIds.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="inline-flex control-sm items-center rounded-control border border-accent-line bg-accent-surface px-2.5 text-accent"
              >
                清除选择 {selectedIds.length}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deleteSelected()}
                className="inline-flex control-sm items-center rounded-control border border-danger-line bg-danger-surface px-2.5 text-danger hover:bg-danger-surface/70 disabled:opacity-60"
              >
                删除选中 {selectedIds.length}
              </button>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    nodes.map((node) => node.id).filter((id) => !selectedIds.includes(id)),
                  )
                }
                className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-2.5 text-muted hover:bg-canvas hover:text-ink"
              >
                反选
              </button>
            </>
          ) : null}
          <label className="inline-flex control-sm cursor-pointer items-center gap-1 rounded-control border border-line-strong bg-surface px-2 text-muted">
            <input
              type="checkbox"
              checked={dragSubtree}
              onChange={(event) => updateDragSubtree(event.target.checked)}
            />
            带动子树
          </label>
          <button
            type="button"
            onClick={() => {
              const element = canvasRef.current;
              if (!element) return;
              const worldX = (element.clientWidth / 2 - viewport.x) / viewport.scale;
              const worldY = (element.clientHeight / 2 - viewport.y) / viewport.scale;
              void createNote(null, worldX, worldY);
            }}
            className="inline-flex control-sm items-center rounded-control border border-warning-line bg-warning-surface px-2.5 text-meta text-warning hover:bg-warning-surface/70"
          >
            + 便签
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => openAdd(null, 'chapter')}
            className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-2.5 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
          >
            + 章
          </button>
          <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
          <details className="relative">
            <summary className="inline-flex control-sm cursor-pointer list-none items-center rounded-control border border-line-strong bg-surface px-2.5 text-meta text-muted hover:bg-canvas hover:text-ink">
              导出 ▾
            </summary>
            <div className="app-pop absolute left-0 top-full z-40 mt-1 w-64 space-y-2 rounded-card border border-line bg-surface p-3 text-meta shadow-popover">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={exportOptions.includeOutOfScope}
                  onChange={(event) =>
                    setExportOptions((current) => ({
                      ...current,
                      includeOutOfScope: event.target.checked,
                    }))
                  }
                />
                包含资料之外
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={exportOptions.includeLegend}
                  onChange={(event) =>
                    setExportOptions((current) => ({
                      ...current,
                      includeLegend: event.target.checked,
                    }))
                  }
                />
                包含图例
              </label>
              <div className="flex items-center gap-2">
                <span className="app-subtle">范围</span>
                <label className="flex items-center gap-1">
                  <input
                    type="radio"
                    name="export-scope"
                    checked={exportOptions.scope === 'full'}
                    onChange={() =>
                      setExportOptions((current) => ({ ...current, scope: 'full' }))
                    }
                  />
                  整图
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="radio"
                    name="export-scope"
                    checked={exportOptions.scope === 'viewport'}
                    onChange={() =>
                      setExportOptions((current) => ({ ...current, scope: 'viewport' }))
                    }
                  />
                  当前视口
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={exportSvgFile}
                  className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-2.5 text-meta text-muted hover:bg-canvas hover:text-ink"
                >
                  SVG
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void exportPngFile()}
                  className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-2.5 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
                >
                  {exporting ? '导出中…' : 'PNG'}
                </button>
                <button
                  type="button"
                  onClick={printExportPdf}
                  className="inline-flex control-sm items-center rounded-control border border-line-strong bg-surface px-2.5 text-meta text-muted hover:bg-canvas hover:text-ink"
                >
                  打印 / PDF
                </button>
              </div>
              <p className="text-meta app-subtle">打印固定使用整图；视口导出仅包含当前可见区域。</p>
            </div>
          </details>
          <span className="hidden text-meta app-subtle xl:inline">拖动空白平移 · 滚轮缩放 · 框选后拖动批量移动（Shift 拉框追加）/ Delete 删除 · 双击空白加便签</span>
        </div>

        <div
          className="absolute bottom-3 right-3 z-50 flex flex-col items-end gap-2"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {outOfScopeOpen ? (
            <div className="app-pop max-h-64 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-card border border-line bg-surface p-3 shadow-popover">
              <div className="flex items-center justify-between gap-2">
                <p className="text-meta app-subtle">资料未覆盖的后续主题（不在地图路线中）。</p>
                <button
                  type="button"
                  onClick={() => setOutOfScopeOpen(false)}
                  className="shrink-0 rounded-control border border-line-strong px-2 py-0.5 text-meta text-muted hover:bg-canvas hover:text-ink"
                >
                  关闭
                </button>
              </div>
              {map.outOfScope.length === 0 ? (
                <p className="mt-2 text-meta app-subtle">AI 未给出资料之外的主题。</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {map.outOfScope.map((topic) => (
                    <li
                      key={topic.title}
                      className="rounded-control border border-line bg-canvas px-2 py-1.5"
                    >
                      <p className="text-meta font-medium text-ink">{topic.title}</p>
                      {topic.reason ? (
                        <p className="mt-0.5 text-meta app-subtle">{topic.reason}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
          <button
            type="button"
            aria-expanded={outOfScopeOpen}
            onClick={() => setOutOfScopeOpen((open) => !open)}
            className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted shadow-sm hover:bg-canvas hover:text-ink"
          >
            资料之外 · {map.outOfScope.length}
          </button>
        </div>

        <span className="absolute bottom-3 left-3 rounded-full border border-line bg-surface/95 px-2 py-0.5 text-meta app-subtle">
          {Math.round(viewport.scale * 100)}%
        </span>
      </div>

      {undoNote ? (
        <div className="app-pop fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-control border border-line bg-surface px-4 py-2 text-body shadow-popover">
          <span>便签已删除</span>
          <button
            type="button"
            onClick={() => void undoDeleteNote()}
            className="font-medium text-brand underline decoration-brand underline-offset-4 hover:text-ink"
          >
            撤销
          </button>
          <button
            type="button"
            onClick={() => setUndoNote(null)}
            className="text-meta app-subtle hover:text-ink"
          >
            关闭
          </button>
        </div>
      ) : null}

      {focusNode ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="app-pop w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-overlay">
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
                className={`inline-flex control-sm items-center rounded-control border px-2.5 disabled:opacity-60 ${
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
              <button
                type="button"
                onClick={() => openResourceTarget(focusNode)}
                className="inline-flex h-8 items-center rounded-control border border-accent-line bg-accent-surface px-3 text-meta text-accent"
              >
                外部资源 {focusNode.resources.length}
              </button>
              <button
                type="button"
                disabled={candidateLoading || !aiConfigured}
                title={
                  aiConfigured
                    ? '让模型为当前节点推荐资源（只生成候选，确认后入库）'
                    : '模型未配置：请先到设置页配置模型服务商与 Key'
                }
                onClick={() => void requestCandidates('ai_pick', { nodeIds: [focusNode.id] })}
                className="inline-flex h-8 items-center rounded-control border border-brand px-3 text-meta text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                AI 挑资源
              </button>
              <button
                type="button"
                onClick={() => addNoteForNode(focusNode)}
                className="inline-flex h-8 items-center rounded-control border border-warning-line bg-warning-surface px-3 text-meta text-warning"
              >
                + 节点备注
              </button>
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
                <>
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
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resetSubtreePositions(focusNode)}
                    className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
                  >
                    子树重置位置
                  </button>
                </>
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

      {bindingTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="app-pop w-full max-w-md rounded-card border border-line bg-surface p-5 shadow-overlay">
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
          <div className="app-pop w-full max-w-md rounded-card border border-line bg-surface p-5 shadow-overlay">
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

      {candidateDrafts ? (
        <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="app-pop w-full max-w-2xl rounded-card border border-line bg-surface p-5 shadow-overlay">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-body font-semibold text-ink">资源候选</h3>
              <Badge tone="neutral">
                已选 {candidateCheckedCount} / {candidateDrafts.length}
              </Badge>
            </div>
            <p className="mt-1 text-meta app-subtle">
              勾选需要的条目，并可为每条选择目标小节；确认后才写入，未确认不会落库。
            </p>
            {candidateDrafts.some((draft) => draft.candidate.source === 'ai_pick') ? (
              <p className="mt-2 rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-meta text-warning">
                AI 推荐可能不准确，请挑选后再入库。
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="按来源筛选候选"
                className="inline-flex items-center rounded-control border border-line bg-surface p-0.5 text-meta"
              >
                {CANDIDATE_FILTERS.map((filter) => {
                  const count =
                    filter.value === 'all' ? candidateDrafts.length : candidateSourceCounts[filter.value];
                  return (
                    <button
                      key={filter.value}
                      type="button"
                      aria-pressed={candidateFilter === filter.value}
                      onClick={() => setCandidateFilter(filter.value)}
                      className={`rounded-[4px] px-2.5 py-1 transition-colors ${
                        candidateFilter === filter.value
                          ? 'bg-brand text-brand-contrast'
                          : 'text-muted hover:bg-canvas hover:text-ink'
                      }`}
                    >
                      {filter.label} {count}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => toggleVisibleCandidates(true)}
                className="app-btn app-btn-secondary control-sm"
              >
                全选筛选结果
              </button>
              <button
                type="button"
                onClick={() => toggleVisibleCandidates(false)}
                className="app-btn app-btn-secondary control-sm"
              >
                全不选
              </button>
              <label className="flex items-center gap-1.5 text-meta app-subtle">
                批量改绑
                <select
                  value=""
                  onChange={(event) => {
                    applyBatchTarget(Number(event.target.value));
                    event.target.value = '';
                  }}
                  disabled={candidateCheckedCount === 0}
                  className="control-sm max-w-[12rem] rounded-control border border-line-strong bg-surface px-2 text-ink disabled:opacity-50"
                >
                  <option value="">选择目标小节…</option>
                  {subsectionNodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-3">
              <input
                value={candidateKeyword}
                onChange={(event) => setCandidateKeyword(event.target.value)}
                placeholder="搜索候选标题 / 类型 / 备注"
                className="control-sm w-64 max-w-full rounded-control border border-line-strong bg-surface px-2 text-ink"
              />
              <label className="flex items-center gap-1.5 text-meta app-subtle">
                跨节点重复
                <select
                  value={crossDuplicateMode}
                  onChange={(event) =>
                    setCrossDuplicateMode(event.target.value as 'skip' | 'merge' | 'write')
                  }
                  className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
                >
                  <option value="skip">跳过（不写入）</option>
                  <option value="merge">合并备注到已有资源</option>
                  <option value="write">仍然写入</option>
                </select>
                {candidateCrossDuplicateCount > 0 ? `（${candidateCrossDuplicateCount}）` : ''}
              </label>
            </div>

            {crossDuplicateMode === 'merge' && candidateDuplicates.length > 0 ? (
              <div className="mt-2 max-h-48 overflow-y-auto rounded-control border border-warning-line bg-warning-surface/40 px-3 py-2">
                <p className="text-meta font-medium text-ink">
                  合并预览（{candidateDuplicates.length}）
                </p>
                <ul className="mt-1 space-y-2">
                  {candidateDuplicates.map(({ draft, index, hit }) => {
                    const key = candidateMergeKey(draft.candidate, draft.targetNodeId);
                    const decision = mergeDecisions[key] ?? 'append';
                    const candidateNote = (draft.candidate.note ?? '').trim();
                    const diff = diffNoteParts(hit.note, candidateNote);
                    const resultNote =
                      decision === 'keep'
                        ? hit.note
                        : decision === 'replace'
                          ? candidateNote
                          : hit.note && candidateNote
                            ? `${hit.note} / ${candidateNote}`
                            : hit.note || candidateNote;
                    const titleDiff = diffNoteParts(hit.title, draft.candidate.title);
                    const titleChanged = hit.title !== draft.candidate.title;
                    const kindChanged = hit.kind !== draft.candidate.kind;
                    return (
                      <li
                        key={`${index}-${hit.resourceId}`}
                        className="rounded-control border border-line bg-surface px-2 py-1.5"
                      >
                        <p className="break-all text-body text-ink">{draft.candidate.title}</p>
                        <p className="text-meta app-subtle">已存在于「{hit.nodeTitle}」</p>
                        <div className="mt-1 space-y-0.5 break-words text-meta app-muted">
                          <p>
                            现有标题：
                            {titleDiff.prefix}
                            {titleDiff.aMid ? (
                              <span className="rounded-sm bg-warning-surface px-0.5 text-warning">
                                {titleDiff.aMid}
                              </span>
                            ) : null}
                            {titleDiff.suffix}
                          </p>
                          <p>
                            候选标题：
                            {titleDiff.prefix}
                            {titleDiff.bMid ? (
                              <span className="rounded-sm bg-success-surface px-0.5 text-success">
                                {titleDiff.bMid}
                              </span>
                            ) : null}
                            {titleDiff.suffix}
                          </p>
                          <p>
                            类型：现有 {hit.kind} · 候选 {draft.candidate.kind}
                          </p>
                          {titleChanged || kindChanged ? (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {titleChanged ? <Badge tone="warning">标题不同</Badge> : null}
                              {kindChanged ? <Badge tone="warning">类型不同</Badge> : null}
                            </div>
                          ) : null}
                        </div>
                        <p className="mt-1 break-words text-meta app-muted">
                          现有备注：
                          {hit.note ? (
                            <>
                              {diff.prefix}
                              {diff.aMid ? (
                                <span className="rounded-sm bg-warning-surface px-0.5 text-warning">
                                  {diff.aMid}
                                </span>
                              ) : null}
                              {diff.suffix}
                            </>
                          ) : (
                            '（空）'
                          )}
                        </p>
                        <p className="break-words text-meta app-muted">
                          候选备注：
                          {candidateNote ? (
                            <>
                              {diff.prefix}
                              {diff.bMid ? (
                                <span className="rounded-sm bg-success-surface px-0.5 text-success">
                                  {diff.bMid}
                                </span>
                              ) : null}
                              {diff.suffix}
                            </>
                          ) : (
                            '（空）'
                          )}
                        </p>
                        <p className="break-words text-meta text-ink">
                          将写入：{resultNote || '（空）'}
                        </p>
                        <label className="mt-1 flex items-center gap-1.5 text-meta app-subtle">
                          处理
                          <select
                            value={decision}
                            onChange={(event) =>
                              setMergeDecisions((current) => ({
                                ...current,
                                [key]: event.target.value as MergeDecision,
                              }))
                            }
                            className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
                          >
                            <option value="append">追加候选备注</option>
                            <option value="keep">保留原备注</option>
                            <option value="replace">用候选备注替换</option>
                          </select>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            <div className="mt-3 max-h-[52vh] space-y-3 overflow-y-auto">
              {candidateGroups.length === 0 ? (
                <p className="rounded-control border border-dashed border-line-strong px-3 py-6 text-center text-body app-subtle">
                  当前筛选下没有候选资源。
                </p>
              ) : null}
              {candidateGroups.map((group) => {
                const collapsed = collapsedGroups.includes(group.nodeId);
                return (
                  <div key={group.nodeId} className="rounded-control border border-line bg-canvas p-3">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-expanded={!collapsed}
                        onClick={() =>
                          setCollapsedGroups((current) =>
                            current.includes(group.nodeId)
                              ? current.filter((id) => id !== group.nodeId)
                              : [...current, group.nodeId],
                          )
                        }
                        className="flex min-w-0 items-center gap-1.5 text-left text-meta font-medium text-ink"
                      >
                        <span aria-hidden>{collapsed ? '▸' : '▾'}</span>
                        <span className="truncate">{group.title}</span>
                        <span className="shrink-0 font-normal app-subtle">
                          来源节点 · {LEVEL_LABELS[group.level]}
                        </span>
                      </button>
                      <span className="shrink-0 text-meta app-subtle">{group.items.length} 条</span>
                    </div>
                    {collapsed ? null : (
                  <ul className="mt-2 space-y-2">
                    {group.items.map(({ draft, index }) => (
                      <li
                        key={`${index}-${draft.candidate.title}`}
                        className="rounded-control border border-line bg-surface px-3 py-2"
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={draft.checked}
                            onChange={(event) =>
                              updateCandidate(index, { checked: event.target.checked })
                            }
                            aria-label={`选择资源 ${draft.candidate.title}`}
                            className="mt-1"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {draft.candidate.url ? (
                                <a
                                  href={draft.candidate.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="break-all text-body text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
                                >
                                  {draft.candidate.title}
                                </a>
                              ) : (
                                <span className="break-all text-body font-medium text-ink">
                                  {draft.candidate.title}
                                </span>
                              )}
                              <Badge
                                tone={draft.candidate.source === 'ai_pick' ? 'accent' : 'neutral'}
                              >
                                {draft.candidate.source === 'ai_pick' ? 'AI 推荐' : 'AI 搜索'}
                              </Badge>
                              <span className="text-meta app-subtle">{draft.candidate.kind}</span>
                              {duplicateForCandidate(draft.candidate, draft.targetNodeId) ? (
                                <Badge tone="warning">
                                  重复：{duplicateForCandidate(draft.candidate, draft.targetNodeId)?.nodeTitle}
                                </Badge>
                              ) : null}
                            </div>
                            {draft.candidate.note ? (
                              <p className="mt-1 text-meta app-muted">{draft.candidate.note}</p>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 pl-6">
                          <label className="text-meta app-subtle" htmlFor={`target-${index}`}>
                            目标小节
                          </label>
                          <select
                            id={`target-${index}`}
                            value={draft.targetNodeId}
                            onChange={(event) =>
                              updateCandidate(index, { targetNodeId: Number(event.target.value) })
                            }
                            className="control-sm max-w-full rounded-control border border-line-strong bg-surface px-2 text-ink"
                          >
                            {subsectionNodes.map((node) => (
                              <option key={node.id} value={node.id}>
                                {node.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      </li>
                    ))}
                  </ul>
                    )}
                  </div>
                );
              })}
            </div>

            {candidateNote ? <p className="mt-2 text-meta text-danger">{candidateNote}</p> : null}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={cancelAllCandidates}
                className="app-btn app-btn-secondary control-md"
              >
                全部取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setCandidateDrafts(null);
                  setCandidateNote(null);
                  setCandidateFilter('all');
                  setCandidateKeyword('');
                  setCollapsedGroups([]);
                  setCrossDuplicateMode('skip');
                  setMergeDecisions({});
                }}
                className="app-btn app-btn-secondary control-md"
              >
                关闭
              </button>
              <button
                type="button"
                disabled={candidateSaving || candidateCheckedCount === 0}
                onClick={() => void confirmCandidates()}
                className="app-btn app-btn-primary control-md"
              >
                {candidateSaving ? '写入中…' : `确认入库（${candidateCheckedCount}）`}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {resourceTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="app-pop w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-overlay">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-body font-semibold text-ink">外部资源</h3>
              <Badge tone="neutral">
                {resourceTarget.resources.length} 条
                {resourceSelected.length > 0 ? ` · 已选 ${resourceSelected.length}` : ''}
              </Badge>
            </div>
            <p className="mt-1 break-all text-meta app-subtle">{resourceTarget.title}</p>

            <ManualResourceForm
              mapId={map.id}
              nodeId={resourceTarget.id}
              onAdded={handleManualResourceAdded}
            />

            {resourceError ? <p className="mt-2 text-meta text-danger">{resourceError}</p> : null}

            {resourceItems.length === 0 ? (
              <p className="mt-3 rounded-control border border-dashed border-line-strong px-3 py-4 text-center text-body app-subtle">
                暂无外部资源，可在上方手动添加。
              </p>
            ) : (
              <>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleVisibleResourcesSelected(true)}
                    className="app-btn app-btn-secondary control-sm"
                  >
                    全选本页
                  </button>
                  <button
                    type="button"
                    onClick={() => setResourceSelected([])}
                    className="app-btn app-btn-secondary control-sm"
                  >
                    取消选择
                  </button>
                  <button
                    type="button"
                    disabled={resourceSelected.length === 0 || resourceBulkBusy}
                    onClick={() => void markSelectedResourcesBroken(true)}
                    className="app-btn app-btn-secondary control-sm"
                  >
                    {resourceBulkBusy ? '更新中…' : '批量标记失效'}
                  </button>
                  <button
                    type="button"
                    disabled={resourceSelected.length === 0 || resourceBulkBusy}
                    onClick={() => void markSelectedResourcesBroken(false)}
                    className="app-btn app-btn-secondary control-sm"
                  >
                    批量恢复
                  </button>
                </div>
                <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto">
                  {resourceVisibleItems.map((resource) => (
                    <li
                      key={resource.id}
                      className="rounded-control border border-line bg-canvas px-3 py-2"
                    >
                      {resourceEditId === resource.id ? (
                        <div className="space-y-2">
                          <label className="block text-meta app-subtle" htmlFor={`resource-title-${resource.id}`}>
                            标题
                          </label>
                          <input
                            id={`resource-title-${resource.id}`}
                            value={resourceEditTitle}
                            onChange={(event) => setResourceEditTitle(event.target.value)}
                            className="control-sm w-full rounded-control border border-line-strong bg-surface px-2 text-ink"
                          />
                          <label className="block text-meta app-subtle" htmlFor={`resource-note-${resource.id}`}>
                            备注
                          </label>
                          <textarea
                            id={`resource-note-${resource.id}`}
                            value={resourceEditNote}
                            onChange={(event) => setResourceEditNote(event.target.value)}
                            rows={2}
                            className="w-full rounded-control border border-line-strong bg-surface px-2 py-1 text-body text-ink"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              disabled={resourceEditBusy}
                              onClick={() => setResourceEditId(null)}
                              className="app-btn app-btn-secondary control-sm"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              disabled={resourceEditBusy}
                              onClick={() => void saveResourceEdit(resource.id)}
                              className="app-btn app-btn-primary control-sm"
                            >
                              {resourceEditBusy ? '保存中…' : '保存'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={resourceSelected.includes(resource.id)}
                            onChange={() => toggleResourceSelected(resource.id)}
                            aria-label={`选择资源 ${resource.title}`}
                            className="mt-1"
                          />
                          <div className="min-w-0 flex-1">
                            {resource.url ? (
                              <a
                                href={resource.url}
                                target="_blank"
                                rel="noreferrer"
                                className={`break-all text-body underline decoration-line-strong underline-offset-4 hover:decoration-ink ${
                                  resource.broken ? 'text-muted line-through' : 'text-ink'
                                }`}
                              >
                                {resource.title}
                              </a>
                            ) : (
                              <span className="break-all text-body font-medium text-ink">
                                {resource.title}
                              </span>
                            )}
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <Badge tone={resource.source === 'search' ? 'neutral' : 'accent'}>
                                {resource.source === 'manual'
                                  ? '手动添加'
                                  : resource.source === 'ai_pick'
                                    ? 'AI 推荐'
                                    : 'AI 搜索'}
                              </Badge>
                              <span className="text-meta app-subtle">来源：{resource.kind}</span>
                              {resource.broken ? <Badge tone="danger">链接失效</Badge> : null}
                              {!resource.url ? <Badge tone="warning">无链接</Badge> : null}
                              {resource.pinned ? <Badge tone="brand">置顶</Badge> : null}
                            </div>
                            {resource.note ? (
                              <p className="mt-1 break-words text-meta app-muted">{resource.note}</p>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={resourceBusyId === resource.id}
                                onClick={() => void toggleResourcePinned(resource)}
                                className="app-btn app-btn-secondary control-sm"
                              >
                                {resource.pinned ? '取消置顶' : '置顶'}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditResource(resource)}
                                className="app-btn app-btn-secondary control-sm"
                              >
                                编辑
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void removeResource(resource.id)}
                                className="app-btn app-btn-danger control-sm"
                              >
                                删除
                              </button>
                            </div>
                            {resource.url ? (
                              <button
                                type="button"
                                disabled={resourceBusyId === resource.id}
                                onClick={() => void toggleResourceBroken(resource)}
                                className="text-meta app-subtle underline decoration-line-strong underline-offset-2 hover:text-ink"
                              >
                                {resourceBusyId === resource.id
                                  ? '更新中…'
                                  : resource.broken
                                    ? '恢复正常'
                                    : '标记失效'}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {resourcePageCount > 1 ? (
                  <div className="mt-2 flex items-center justify-between gap-2 text-meta app-subtle">
                    <button
                      type="button"
                      disabled={resourceCurrentPage <= 1}
                      onClick={() => {
                        setResourceEditId(null);
                        setResourceSelected([]);
                        setResourcePage(resourceCurrentPage - 1);
                      }}
                      className="app-btn app-btn-secondary control-sm"
                    >
                      上一页
                    </button>
                    <span>
                      第 {resourceCurrentPage} / {resourcePageCount} 页 · 共 {resourceItems.length} 条
                    </span>
                    <button
                      type="button"
                      disabled={resourceCurrentPage >= resourcePageCount}
                      onClick={() => {
                        setResourceEditId(null);
                        setResourceSelected([]);
                        setResourcePage(resourceCurrentPage + 1);
                      }}
                      className="app-btn app-btn-secondary control-sm"
                    >
                      下一页
                    </button>
                  </div>
                ) : null}
              </>
            )}
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={closeResourceTarget}
                className="app-btn app-btn-secondary control-md"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {addTarget ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="app-pop w-full max-w-sm rounded-card border border-line bg-surface p-5 shadow-overlay">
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
