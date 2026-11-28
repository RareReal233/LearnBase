'use client';

import Link from 'next/link';
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { Badge, type BadgeTone } from '@/components/badge';
import type {
  LearningMap,
  MapLevel,
  MapNodeRecord,
  NodeResource,
  NodeResourceSource,
} from '@/lib/map/repository';

const LEVEL_LABELS: Record<MapLevel, string> = {
  chapter: '章',
  section: '节',
  subsection: '小节',
};

const LEVEL_ORDER: MapLevel[] = ['chapter', 'section', 'subsection'];

const SOURCE_LABELS: Record<NodeResourceSource, string> = {
  search: 'AI 搜索',
  manual: '手动添加',
  ai_pick: 'AI 推荐',
};

const SOURCE_TONES: Record<NodeResourceSource, BadgeTone> = {
  search: 'neutral',
  manual: 'brand',
  ai_pick: 'accent',
};

const SOURCE_ORDER: NodeResourceSource[] = ['search', 'ai_pick', 'manual'];

type StatusFilter = 'all' | 'broken' | 'ok' | 'pinned';
type GroupMode = 'node' | 'level' | 'source';
type SortMode = 'node' | 'title' | 'source' | 'recent' | 'status';
type SortDir = 'asc' | 'desc';
type ViewMode = 'card' | 'table';
type ExportFormat = 'csv' | 'markdown' | 'json';
type ColumnKey = 'node' | 'title' | 'source' | 'kind' | 'status' | 'createdAt' | 'note';

const COLUMN_KEYS: ColumnKey[] = ['node', 'title', 'source', 'kind', 'status', 'createdAt', 'note'];

const COLUMN_LABELS: Record<ColumnKey, string> = {
  node: '节点',
  title: '标题',
  source: '来源',
  kind: '类型',
  status: '状态',
  createdAt: '创建时间',
  note: '备注',
};

const DEFAULT_VISIBLE_COLUMNS: Record<ColumnKey, boolean> = {
  node: true,
  title: true,
  source: true,
  kind: true,
  status: true,
  createdAt: true,
  note: false,
};

const DEFAULT_COLUMN_WIDTHS: Record<ColumnKey, number> = {
  node: 200,
  title: 320,
  source: 100,
  kind: 80,
  status: 130,
  createdAt: 110,
  note: 200,
};

const SELECT_COLUMN_WIDTH = 40;
const ACTION_COLUMN_WIDTH = 260;
const TABLE_SETTINGS_KEY = 'learnbase.map.resources.table';
const HISTORY_KEY_PREFIX = 'learnbase.map.resources.history.';
const HISTORY_LIMIT = 20;

export type SummaryInitialState = {
  q: string;
  source: string;
  status: string;
  group: string;
  sort: string;
  dir: string;
  view: string;
};

type ResourceRow = {
  nodeId: number;
  nodeTitle: string;
  level: MapLevel;
  resource: NodeResource;
};

type SummaryGroup = {
  key: string;
  title: string;
  level?: MapLevel;
  source?: NodeResourceSource;
  nodeId?: number;
  rows: ResourceRow[];
};

type ExportPart = { title: string; rows: ResourceRow[] };

type ExportState = {
  format: ExportFormat;
  total: number;
  done: number;
  failed: ExportPart[];
};

type HistorySnapshot = {
  resourceId: number;
  title: string;
  note: string;
  broken: boolean;
  pinned: boolean;
  source: NodeResourceSource;
};

type HistoryEntry =
  | {
      id: string;
      at: string;
      kind: 'fields';
      label: string;
      items: HistorySnapshot[];
    }
  | {
      id: string;
      at: string;
      kind: 'delete';
      label: string;
      rows: ResourceRow[];
    };

function newHistoryId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function snapshotOf(row: ResourceRow): HistorySnapshot {
  return {
    resourceId: row.resource.id,
    title: row.resource.title,
    note: row.resource.note,
    broken: row.resource.broken,
    pinned: row.resource.pinned,
    source: row.resource.source,
  };
}

/** 字符级前后缀 diff，用于合并预览高亮。 */
function diffParts(a: string, b: string): { prefix: string; aMid: string; bMid: string; suffix: string } {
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

function normalizeSource(value: string): 'all' | NodeResourceSource {
  return value === 'search' || value === 'ai_pick' || value === 'manual' ? value : 'all';
}

function normalizeStatus(value: string): StatusFilter {
  return value === 'broken' || value === 'ok' || value === 'pinned' ? value : 'all';
}

function normalizeGroup(value: string): GroupMode {
  return value === 'level' || value === 'source' ? value : 'node';
}

function normalizeSort(value: string): SortMode {
  return value === 'title' || value === 'source' || value === 'recent' || value === 'status'
    ? value
    : 'node';
}

function normalizeDir(value: string): SortDir {
  return value === 'desc' ? 'desc' : 'asc';
}

function normalizeView(value: string): ViewMode {
  return value === 'table' ? 'table' : 'card';
}

function flattenRows(map: LearningMap): ResourceRow[] {
  return map.nodes.flatMap((node) =>
    node.resources.map((resource) => ({
      nodeId: node.id,
      nodeTitle: node.title,
      level: node.level,
      resource,
    })),
  );
}

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('zh-CN');
}

function safeName(map: LearningMap): string {
  return `${map.subject || map.filename}`.replace(/[\\/:*?"<>|]/g, '_');
}

function safeSegment(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
}

function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function buildGroups(
  rows: ResourceRow[],
  mode: GroupMode,
  nodes: MapNodeRecord[],
): SummaryGroup[] {
  if (mode === 'level') {
    return LEVEL_ORDER.map((level) => ({
      key: `level-${level}`,
      title: `${LEVEL_LABELS[level]}级资源`,
      level,
      rows: rows.filter((row) => row.level === level),
    })).filter((group) => group.rows.length > 0);
  }
  if (mode === 'source') {
    return SOURCE_ORDER.map((source) => ({
      key: `source-${source}`,
      title: SOURCE_LABELS[source],
      source,
      rows: rows.filter((row) => row.resource.source === source),
    })).filter((group) => group.rows.length > 0);
  }
  return nodes
    .map((node) => ({
      key: `node-${node.id}`,
      title: node.title,
      level: node.level,
      nodeId: node.id,
      rows: rows.filter((row) => row.nodeId === node.id),
    }))
    .filter((group) => group.rows.length > 0);
}

export function MapResourceSummary({
  map,
  initial,
}: {
  map: LearningMap;
  initial: SummaryInitialState;
}) {
  const [rows, setRows] = useState<ResourceRow[]>(() => flattenRows(map));
  const [keyword, setKeyword] = useState(initial.q);
  const [source, setSource] = useState<'all' | NodeResourceSource>(() =>
    normalizeSource(initial.source),
  );
  const [status, setStatus] = useState<StatusFilter>(() => normalizeStatus(initial.status));
  const [groupMode, setGroupMode] = useState<GroupMode>(() => normalizeGroup(initial.group));
  const [sortMode, setSortMode] = useState<SortMode>(() => normalizeSort(initial.sort));
  const [sortDir, setSortDir] = useState<SortDir>(() => normalizeDir(initial.dir));
  const [viewMode, setViewMode] = useState<ViewMode>(() => normalizeView(initial.view));
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [exportOnlySelected, setExportOnlySelected] = useState(false);
  const [exportMode, setExportMode] = useState<'single' | 'split'>('single');
  const [exportState, setExportState] = useState<ExportState | null>(null);

  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnKey, boolean>>(() => ({
    ...DEFAULT_VISIBLE_COLUMNS,
  }));
  const [columnWidths, setColumnWidths] = useState<Record<ColumnKey, number>>(() => ({
    ...DEFAULT_COLUMN_WIDTHS,
  }));
  const settingsLoadedRef = useRef(false);

  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const historyLoadedRef = useRef(false);
  const [undoBusyId, setUndoBusyId] = useState<string | null>(null);
  const [undoAllBusy, setUndoAllBusy] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'fields' | 'delete'>('all');
  const [batchNote, setBatchNote] = useState('');
  const [batchNoteMode, setBatchNoteMode] = useState<'replace' | 'append'>('replace');
  const [batchSource, setBatchSource] = useState<NodeResourceSource>('search');

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<number | null>(null);

  // 筛选条件写入 URL，刷新或返回后保持。
  useEffect(() => {
    const params = new URLSearchParams();
    if (keyword.trim()) params.set('q', keyword.trim());
    if (source !== 'all') params.set('source', source);
    if (status !== 'all') params.set('status', status);
    if (groupMode !== 'node') params.set('group', groupMode);
    if (sortMode !== 'node') params.set('sort', sortMode);
    if (sortDir !== 'asc') params.set('dir', sortDir);
    if (viewMode !== 'card') params.set('view', viewMode);
    const query = params.toString();
    const next = `${window.location.pathname}${query ? `?${query}` : ''}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(null, '', next);
    }
  }, [keyword, source, status, groupMode, sortMode, sortDir, viewMode]);

  // 表格列宽/显示列与变更历史存 localStorage。
  useEffect(() => {
    try {
      const raw = localStorage.getItem(TABLE_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          visible?: Partial<Record<ColumnKey, boolean>>;
          widths?: Partial<Record<ColumnKey, number>>;
        };
        if (parsed.visible) {
          setVisibleColumns((current) => {
            const next = { ...current };
            for (const key of COLUMN_KEYS) {
              if (typeof parsed.visible?.[key] === 'boolean') next[key] = parsed.visible[key]!;
            }
            return next;
          });
        }
        if (parsed.widths) {
          setColumnWidths((current) => {
            const next = { ...current };
            for (const key of COLUMN_KEYS) {
              const value = Number(parsed.widths?.[key]);
              if (Number.isFinite(value) && value >= 60) next[key] = value;
            }
            return next;
          });
        }
      }
    } catch {
      // 忽略损坏的本地设置。
    }
    settingsLoadedRef.current = true;

    try {
      const raw = localStorage.getItem(`${HISTORY_KEY_PREFIX}${map.id}`);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setHistory(
            (parsed as HistoryEntry[])
              .filter((entry) => entry && (entry.kind === 'fields' || entry.kind === 'delete'))
              .slice(0, HISTORY_LIMIT),
          );
        }
      }
    } catch {
      // 忽略损坏的历史记录。
    }
    historyLoadedRef.current = true;
  }, [map.id]);

  useEffect(() => {
    if (!settingsLoadedRef.current) return;
    localStorage.setItem(
      TABLE_SETTINGS_KEY,
      JSON.stringify({ visible: visibleColumns, widths: columnWidths }),
    );
  }, [visibleColumns, columnWidths]);

  useEffect(() => {
    if (!historyLoadedRef.current) return;
    localStorage.setItem(`${HISTORY_KEY_PREFIX}${map.id}`, JSON.stringify(history));
  }, [history, map.id]);

  const nodeOrder = useMemo(() => {
    const order = new Map<number, number>();
    map.nodes.forEach((node, index) => order.set(node.id, index));
    return order;
  }, [map.nodes]);

  const filtered = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    const items = rows.filter((row) => {
      if (source !== 'all' && row.resource.source !== source) return false;
      if (status === 'broken' && !row.resource.broken) return false;
      if (status === 'ok' && row.resource.broken) return false;
      if (status === 'pinned' && !row.resource.pinned) return false;
      if (!term) return true;
      const haystack = `${row.nodeTitle} ${row.resource.title} ${row.resource.url} ${row.resource.kind} ${row.resource.note}`.toLowerCase();
      return haystack.includes(term);
    });

    return [...items].sort((a, b) => {
      let base = 0;
      if (sortMode === 'title') {
        base = a.resource.title.localeCompare(b.resource.title, 'zh-CN');
      } else if (sortMode === 'source') {
        base = SOURCE_ORDER.indexOf(a.resource.source) - SOURCE_ORDER.indexOf(b.resource.source);
      } else if (sortMode === 'recent') {
        base = a.resource.createdAt.localeCompare(b.resource.createdAt);
      } else if (sortMode === 'status') {
        base =
          Number(a.resource.broken) + Number(a.resource.pinned) -
          (Number(b.resource.broken) + Number(b.resource.pinned));
      } else {
        base = (nodeOrder.get(a.nodeId) ?? 0) - (nodeOrder.get(b.nodeId) ?? 0);
      }
      if (base === 0) base = a.resource.id - b.resource.id;
      return sortDir === 'asc' ? base : -base;
    });
  }, [rows, keyword, source, status, sortMode, sortDir, nodeOrder]);

  const groups = useMemo(
    () => buildGroups(filtered, groupMode, map.nodes),
    [filtered, groupMode, map.nodes],
  );

  const stats = useMemo(() => {
    let broken = 0;
    let pinned = 0;
    let ai = 0;
    let manual = 0;
    let search = 0;
    for (const row of rows) {
      if (row.resource.broken) broken += 1;
      if (row.resource.pinned) pinned += 1;
      if (row.resource.source === 'ai_pick') ai += 1;
      else if (row.resource.source === 'manual') manual += 1;
      else search += 1;
    }
    return { total: rows.length, broken, pinned, ai, manual, search };
  }, [rows]);

  const filteredIds = useMemo(() => filtered.map((row) => row.resource.id), [filtered]);
  const selectedCount = selectedIds.length;
  const exportRows = exportOnlySelected
    ? filtered.filter((row) => selectedIds.includes(row.resource.id))
    : filtered;
  const filteredHistory = useMemo(
    () => (historyFilter === 'all' ? history : history.filter((entry) => entry.kind === historyFilter)),
    [history, historyFilter],
  );

  function changeSort(mode: SortMode) {
    if (sortMode === mode) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortMode(mode);
    setSortDir(mode === 'recent' || mode === 'status' ? 'desc' : 'asc');
  }

  function toggleSelected(id: number) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function pushHistory(entry: HistoryEntry) {
    setHistory((current) => [entry, ...current].slice(0, HISTORY_LIMIT));
  }

  function startResize(event: ReactMouseEvent<HTMLSpanElement>, key: ColumnKey) {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = columnWidths[key];
    const onMove = (moveEvent: MouseEvent) => {
      const next = Math.max(60, startWidth + moveEvent.clientX - startX);
      setColumnWidths((current) => ({ ...current, [key]: next }));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function autoFitColumn(key: ColumnKey) {
    const values = filtered.map((row) => {
      if (key === 'node') return row.nodeTitle;
      if (key === 'title') return row.resource.title;
      if (key === 'source') return SOURCE_LABELS[row.resource.source];
      if (key === 'kind') return row.resource.kind;
      if (key === 'status') return '正常 链接失效 置顶 无链接';
      if (key === 'createdAt') return formatDate(row.resource.createdAt);
      return row.resource.note;
    });
    const longest = Math.max(
      COLUMN_LABELS[key].length,
      ...values.map((value) => value.length),
    );
    const width = Math.min(480, Math.max(80, longest * 8 + 32));
    setColumnWidths((current) => ({ ...current, [key]: width }));
  }

  async function patchSelected(patch: {
    broken?: boolean;
    pinned?: boolean;
    note?: string;
    noteMode?: 'replace' | 'append';
    source?: NodeResourceSource;
  }) {
    if (selectedIds.length === 0) return;
    const targets = rows.filter((row) => selectedIds.includes(row.resource.id));
    const before = targets.map(snapshotOf);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceIds: selectedIds, ...patch }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; updated?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `批量更新失败（HTTP ${response.status}）。`);
        return;
      }
      const selected = new Set(selectedIds);
      const resourcePatch: {
        broken?: boolean;
        pinned?: boolean;
        source?: NodeResourceSource;
        note?: string;
      } = {};
      if (patch.broken !== undefined) resourcePatch.broken = patch.broken;
      if (patch.pinned !== undefined) resourcePatch.pinned = patch.pinned;
      if (patch.source !== undefined) resourcePatch.source = patch.source;
      if (patch.note !== undefined) resourcePatch.note = patch.note;
      setRows((current) =>
        current.map((row) => {
          if (!selected.has(row.resource.id)) return row;
          let nextNote = row.resource.note;
          if (patch.note !== undefined) {
            if (patch.noteMode !== 'append') {
              nextNote = patch.note;
            } else if (row.resource.note === '') {
              nextNote = patch.note;
            } else if (!row.resource.note.includes(patch.note)) {
              nextNote = `${row.resource.note} / ${patch.note}`.slice(0, 240);
            }
          }
          return {
            ...row,
            resource: { ...row.resource, ...resourcePatch, note: nextNote },
          };
        }),
      );
      const label =
        patch.note !== undefined
          ? patch.noteMode === 'append'
            ? '批量追加备注'
            : '批量替换备注'
          : patch.source !== undefined
            ? '批量修改来源'
            : patch.pinned !== undefined
              ? patch.pinned
                ? '批量置顶'
                : '批量取消置顶'
              : patch.broken
                ? '批量标记失效'
                : '批量恢复';
      pushHistory({
        id: newHistoryId(),
        at: new Date().toISOString(),
        kind: 'fields',
        label,
        items: before,
      });
      setSelectedIds([]);
      setNotice(`已更新 ${data.updated ?? selected.size} 条资源。`);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelected() {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`删除选中的 ${selectedIds.length} 条外部资源？撤销将尝试恢复。`)) return;
    const targets = rows.filter((row) => selectedIds.includes(row.resource.id));
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceIds: selectedIds }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; deleted?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `批量删除失败（HTTP ${response.status}）。`);
        return;
      }
      const selected = new Set(selectedIds);
      setRows((current) => current.filter((row) => !selected.has(row.resource.id)));
      pushHistory({
        id: newHistoryId(),
        at: new Date().toISOString(),
        kind: 'delete',
        label: `批量删除 ${data.deleted ?? selected.size} 条`,
        rows: targets,
      });
      setSelectedIds([]);
      setNotice(`已删除 ${data.deleted ?? selected.size} 条资源。`);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  async function patchOne(resourceId: number, flags: { broken?: boolean; pinned?: boolean }) {
    const target = rows.find((row) => row.resource.id === resourceId);
    const before = target ? snapshotOf(target) : null;
    setRowBusyId(resourceId);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId, ...flags }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `更新失败（HTTP ${response.status}）。`);
        return;
      }
      setRows((current) =>
        current.map((row) =>
          row.resource.id === resourceId
            ? { ...row, resource: { ...row.resource, ...flags } }
            : row,
        ),
      );
      if (before) {
        const label =
          flags.pinned !== undefined
            ? flags.pinned
              ? '置顶 1 条'
              : '取消置顶 1 条'
            : flags.broken
              ? '标记失效 1 条'
              : '恢复 1 条';
        pushHistory({
          id: newHistoryId(),
          at: new Date().toISOString(),
          kind: 'fields',
          label,
          items: [before],
        });
      }
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setRowBusyId(null);
    }
  }

  function startEdit(resource: NodeResource) {
    setEditingId(resource.id);
    setEditTitle(resource.title);
    setEditNote(resource.note);
    setError(null);
  }

  async function saveEdit(resourceId: number) {
    const title = editTitle.trim();
    if (!title) {
      setError('标题不能为空。');
      return;
    }
    const target = rows.find((row) => row.resource.id === resourceId);
    const before = target ? snapshotOf(target) : null;
    const note = editNote.trim();
    setEditBusy(true);
    setError(null);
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
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }
      setRows((current) =>
        current.map((row) =>
          row.resource.id === resourceId
            ? { ...row, resource: { ...row.resource, title, note } }
            : row,
        ),
      );
      if (before) {
        pushHistory({
          id: newHistoryId(),
          at: new Date().toISOString(),
          kind: 'fields',
          label: '编辑标题/备注',
          items: [before],
        });
      }
      setEditingId(null);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setEditBusy(false);
    }
  }

  async function deleteOne(resource: NodeResource) {
    if (!window.confirm(`删除资源「${resource.title}」？撤销将尝试恢复。`)) return;
    const target = rows.find((row) => row.resource.id === resource.id);
    setRowBusyId(resource.id);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resourceId: resource.id }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      setRows((current) => current.filter((row) => row.resource.id !== resource.id));
      setSelectedIds((current) => current.filter((id) => id !== resource.id));
      if (editingId === resource.id) setEditingId(null);
      if (target) {
        pushHistory({
          id: newHistoryId(),
          at: new Date().toISOString(),
          kind: 'delete',
          label: `删除「${resource.title}」`,
          rows: [target],
        });
      }
      setNotice('已删除 1 条资源。');
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setRowBusyId(null);
    }
  }

  async function performUndo(entry: HistoryEntry): Promise<boolean> {
    try {
      if (entry.kind === 'fields') {
        const updates: HistorySnapshot[] = [];
        for (const item of entry.items) {
          const response = await fetch(`/api/map/${map.id}/resources`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              resourceId: item.resourceId,
              title: item.title,
              note: item.note,
              broken: item.broken,
              pinned: item.pinned,
              source: item.source,
            }),
          });
          const data = (await response.json().catch(() => null)) as
            | { ok?: boolean; error?: string }
            | null;
          if (!response.ok || !data?.ok) {
            setError(data?.error ?? `撤销失败（HTTP ${response.status}）。`);
            return false;
          }
          updates.push(item);
        }
        const byId = new Map(updates.map((item) => [item.resourceId, item]));
        setRows((current) =>
          current.map((row) => {
            const item = byId.get(row.resource.id);
            return item
              ? {
                  ...row,
                  resource: {
                    ...row.resource,
                    title: item.title,
                    note: item.note,
                    broken: item.broken,
                    pinned: item.pinned,
                    source: item.source,
                  },
                }
              : row;
          }),
        );
        return true;
      }

      const response = await fetch(`/api/map/${map.id}/resources`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          restoreItems: entry.rows.map((row) => ({ ...row.resource, nodeId: row.nodeId })),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; restored?: number; skipped?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `恢复失败（HTTP ${response.status}）。`);
        return false;
      }
      setRows((current) => {
        const existing = new Set(current.map((row) => row.resource.id));
        return [...current, ...entry.rows.filter((row) => !existing.has(row.resource.id))];
      });
      return true;
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
      return false;
    }
  }

  async function undoEntry(entry: HistoryEntry) {
    setUndoBusyId(entry.id);
    setError(null);
    setNotice(null);
    const ok = await performUndo(entry);
    if (ok) {
      setHistory((current) => current.filter((item) => item.id !== entry.id));
      setNotice(`已撤销：${entry.label}`);
    }
    setUndoBusyId(null);
  }

  async function undoAll() {
    if (history.length === 0) return;
    if (!window.confirm(`撤销全部 ${history.length} 条变更记录？将按从旧到新的顺序恢复。`)) return;
    setUndoAllBusy(true);
    setError(null);
    setNotice(null);
    const targets = [...history].reverse();
    const undone: string[] = [];
    for (const entry of targets) {
      const ok = await performUndo(entry);
      if (!ok) break;
      undone.push(entry.id);
    }
    const undoneSet = new Set(undone);
    setHistory((current) => current.filter((entry) => !undoneSet.has(entry.id)));
    setNotice(`已撤销 ${undone.length}/${targets.length} 条变更记录。`);
    setUndoAllBusy(false);
  }

  function groupTitleForRow(row: ResourceRow): string {
    if (groupMode === 'level') return `${LEVEL_LABELS[row.level]}级资源`;
    if (groupMode === 'source') return SOURCE_LABELS[row.resource.source];
    return row.nodeTitle;
  }

  function exportOne(format: ExportFormat, items: ResourceRow[], suffix = ''): boolean {
    try {
      const base = `学习地图资源-${safeName(map)}${suffix}`;
      if (format === 'csv') {
        const header = [
          '分组',
          '层级',
          '节点',
          '标题',
          'URL',
          '类型',
          '来源',
          '备注',
          '失效',
          '置顶',
          '创建时间',
        ];
        const lines = items.map((row) => [
          groupTitleForRow(row),
          LEVEL_LABELS[row.level],
          row.nodeTitle,
          row.resource.title,
          row.resource.url,
          row.resource.kind,
          SOURCE_LABELS[row.resource.source],
          row.resource.note,
          row.resource.broken ? '是' : '否',
          row.resource.pinned ? '是' : '否',
          row.resource.createdAt,
        ]);
        const csv = [header, ...lines]
          .map((columns) => columns.map((value) => escapeCsv(String(value ?? ''))).join(','))
          .join('\r\n');
        downloadFile(`${base}.csv`, `\ufeff${csv}`, 'text/csv;charset=utf-8');
        return true;
      }
      if (format === 'markdown') {
        const lines = [`# 资源汇总 · ${map.subject || map.filename}`, ''];
        for (const group of buildGroups(items, groupMode, map.nodes)) {
          lines.push(`## ${group.title}`, '');
          for (const row of group.rows) {
            const resource = row.resource;
            const link = resource.url ? `[${resource.title}](${resource.url})` : resource.title;
            const marks = [
              SOURCE_LABELS[resource.source],
              resource.kind,
              resource.broken ? '链接失效' : '',
              resource.pinned ? '置顶' : '',
              resource.note,
            ].filter(Boolean);
            lines.push(`- ${link} — ${marks.join(' · ')}`);
          }
          lines.push('');
        }
        downloadFile(`${base}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
        return true;
      }
      const payload = {
        mapId: map.id,
        subject: map.subject,
        filename: map.filename,
        groupMode,
        exportedAt: new Date().toISOString(),
        items: items.map((row) => ({
          group: groupTitleForRow(row),
          level: row.level,
          nodeId: row.nodeId,
          nodeTitle: row.nodeTitle,
          ...row.resource,
        })),
      };
      downloadFile(
        `${base}.json`,
        JSON.stringify(payload, null, 2),
        'application/json;charset=utf-8',
      );
      return true;
    } catch {
      return false;
    }
  }

  async function runExport(format: ExportFormat, parts: ExportPart[]) {
    if (parts.length === 0) return;
    setError(null);
    setNotice(null);
    setExportState({ format, total: parts.length, done: 0, failed: [] });
    const failed: ExportPart[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      const ok = exportOne(
        format,
        part.rows,
        parts.length > 1 ? `-${safeSegment(part.title)}` : '',
      );
      if (!ok) failed.push(part);
      setExportState({ format, total: parts.length, done: index + 1, failed: [...failed] });
      // 给浏览器与 UI 留出处理时间，避免连续下载被吞。
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    setNotice(
      failed.length > 0
        ? `导出完成：${parts.length - failed.length} 个成功，${failed.length} 个失败，可重试。`
        : `已导出 ${parts.length} 个文件。`,
    );
  }

  function handleExport(format: ExportFormat) {
    if (exportRows.length === 0) return;
    const parts =
      exportMode === 'split'
        ? buildGroups(exportRows, groupMode, map.nodes).map((group) => ({
            title: group.title,
            rows: group.rows,
          }))
        : [{ title: '', rows: exportRows }];
    void runExport(format, parts);
  }

  function renderEditForm(resource: NodeResource) {
    return (
      <div className="space-y-2">
        <label className="block text-meta app-subtle" htmlFor={`summary-title-${resource.id}`}>
          标题
        </label>
        <input
          id={`summary-title-${resource.id}`}
          value={editTitle}
          onChange={(event) => setEditTitle(event.target.value)}
          className="control-sm w-full rounded-control border border-line-strong bg-surface px-2 text-ink"
        />
        <label className="block text-meta app-subtle" htmlFor={`summary-note-${resource.id}`}>
          备注
        </label>
        <textarea
          id={`summary-note-${resource.id}`}
          value={editNote}
          onChange={(event) => setEditNote(event.target.value)}
          rows={2}
          className="w-full rounded-control border border-line-strong bg-surface px-2 py-1 text-body text-ink"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={editBusy}
            onClick={() => setEditingId(null)}
            className="app-btn app-btn-secondary control-sm"
          >
            取消
          </button>
          <button
            type="button"
            disabled={editBusy}
            onClick={() => void saveEdit(resource.id)}
            className="app-btn app-btn-primary control-sm"
          >
            {editBusy ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    );
  }

  function renderRowActions(resource: NodeResource) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          disabled={rowBusyId === resource.id}
          onClick={() => void patchOne(resource.id, { pinned: !resource.pinned })}
          className="app-btn app-btn-secondary control-sm"
        >
          {resource.pinned ? '取消置顶' : '置顶'}
        </button>
        <button
          type="button"
          disabled={rowBusyId === resource.id}
          onClick={() => void patchOne(resource.id, { broken: !resource.broken })}
          className="app-btn app-btn-secondary control-sm"
        >
          {resource.broken ? '恢复正常' : '标记失效'}
        </button>
        <button
          type="button"
          onClick={() => startEdit(resource)}
          className="app-btn app-btn-secondary control-sm"
        >
          编辑
        </button>
        <button
          type="button"
          disabled={rowBusyId === resource.id}
          onClick={() => void deleteOne(resource)}
          className="app-btn app-btn-danger control-sm"
        >
          删除
        </button>
      </div>
    );
  }

  const visibleColumnKeys = COLUMN_KEYS.filter((key) => visibleColumns[key]);
  const tableWidth =
    SELECT_COLUMN_WIDTH +
    ACTION_COLUMN_WIDTH +
    visibleColumnKeys.reduce((sum, key) => sum + columnWidths[key], 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-display font-semibold text-ink">资源汇总</h1>
          <p className="mt-1 break-all text-meta app-subtle">
            {map.subject} · {map.filename}
          </p>
        </div>
        <Link href={`/map/${map.id}`} className="app-btn app-btn-secondary control-md">
          返回地图
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="app-card app-card-pad">
          <p className="text-meta app-subtle">资源总数</p>
          <p className="mt-1 text-stat font-semibold tabular-nums text-ink">{stats.total}</p>
        </div>
        <div className="app-card app-card-pad">
          <p className="text-meta app-subtle">涉及节点</p>
          <p className="mt-1 text-stat font-semibold tabular-nums text-ink">
            {rows.length === 0 ? 0 : new Set(rows.map((row) => row.nodeId)).size}
          </p>
        </div>
        <div className="app-card app-card-pad">
          <p className="text-meta app-subtle">链接失效</p>
          <p className="mt-1 text-stat font-semibold tabular-nums text-danger">{stats.broken}</p>
        </div>
        <div className="app-card app-card-pad">
          <p className="text-meta app-subtle">置顶</p>
          <p className="mt-1 text-stat font-semibold tabular-nums text-ink">{stats.pinned}</p>
        </div>
        <div className="app-card app-card-pad">
          <p className="text-meta app-subtle">AI 搜索 / 推荐</p>
          <p className="mt-1 text-stat font-semibold tabular-nums text-ink">
            {stats.search} / {stats.ai}
          </p>
        </div>
        <div className="app-card app-card-pad">
          <p className="text-meta app-subtle">手动添加</p>
          <p className="mt-1 text-stat font-semibold tabular-nums text-ink">{stats.manual}</p>
        </div>
      </div>

      <div className="app-card app-card-pad space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索节点、标题、URL、备注"
            className="control-md w-72 max-w-full rounded-control border border-line-strong bg-surface px-3 text-ink"
          />
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            来源
            <select
              value={source}
              onChange={(event) => setSource(event.target.value as 'all' | NodeResourceSource)}
              className="control-md rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="all">全部</option>
              <option value="search">AI 搜索</option>
              <option value="ai_pick">AI 推荐</option>
              <option value="manual">手动添加</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            状态
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value as StatusFilter)}
              className="control-md rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="all">全部</option>
              <option value="broken">链接失效</option>
              <option value="ok">正常</option>
              <option value="pinned">已置顶</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            分组
            <select
              value={groupMode}
              onChange={(event) => setGroupMode(event.target.value as GroupMode)}
              className="control-md rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="node">按节点</option>
              <option value="level">按层级</option>
              <option value="source">按来源</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            排序
            <select
              value={sortMode}
              onChange={(event) => changeSort(event.target.value as SortMode)}
              className="control-md rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="node">节点顺序</option>
              <option value="title">标题</option>
              <option value="source">来源</option>
              <option value="recent">最近创建</option>
              <option value="status">失效/置顶优先</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'))}
            className="app-btn app-btn-secondary control-md"
            title="切换排序方向"
          >
            {sortDir === 'asc' ? '升序 ↑' : '降序 ↓'}
          </button>
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            视图
            <select
              value={viewMode}
              onChange={(event) => setViewMode(event.target.value as ViewMode)}
              className="control-md rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="card">卡片</option>
              <option value="table">表格</option>
            </select>
          </label>
          <details className="relative">
            <summary className="app-btn app-btn-secondary control-md cursor-pointer select-none">
              列设置
            </summary>
            <div className="absolute right-0 z-30 mt-1 w-44 rounded-card border border-line bg-surface p-2 shadow-popover">
              {COLUMN_KEYS.map((key) => (
                <label
                  key={key}
                  className="flex items-center gap-2 rounded-control px-1 py-1 text-meta text-ink hover:bg-canvas"
                >
                  <input
                    type="checkbox"
                    checked={visibleColumns[key]}
                    onChange={() =>
                      setVisibleColumns((current) => ({ ...current, [key]: !current[key] }))
                    }
                  />
                  {COLUMN_LABELS[key]}
                </label>
              ))}
              <div className="mt-1 border-t border-line pt-1">
                <button
                  type="button"
                  onClick={() => setColumnWidths({ ...DEFAULT_COLUMN_WIDTHS })}
                  className="w-full rounded-control px-1 py-1 text-left text-meta text-muted hover:bg-canvas hover:text-ink"
                >
                  恢复默认列宽
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleColumns({ ...DEFAULT_VISIBLE_COLUMNS })}
                  className="w-full rounded-control px-1 py-1 text-left text-meta text-muted hover:bg-canvas hover:text-ink"
                >
                  恢复默认显示列
                </button>
              </div>
            </div>
          </details>
          <button
            type="button"
            onClick={() => {
              setKeyword('');
              setSource('all');
              setStatus('all');
              setGroupMode('node');
              setSortMode('node');
              setSortDir('asc');
              setViewMode('card');
              setSelectedIds([]);
            }}
            className="app-btn app-btn-secondary control-md"
          >
            重置筛选
          </button>
          <span className="text-meta app-subtle">当前 {filtered.length} 条</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <button
            type="button"
            onClick={() =>
              setSelectedIds((current) => [...new Set([...current, ...filteredIds])])
            }
            className="app-btn app-btn-secondary control-sm"
          >
            全选当前筛选
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="app-btn app-btn-secondary control-sm"
          >
            取消选择
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || busy}
            onClick={() => void patchSelected({ pinned: true })}
            className="app-btn app-btn-secondary control-sm"
          >
            批量置顶
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || busy}
            onClick={() => void patchSelected({ pinned: false })}
            className="app-btn app-btn-secondary control-sm"
          >
            取消置顶
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || busy}
            onClick={() => void patchSelected({ broken: true })}
            className="app-btn app-btn-secondary control-sm"
          >
            批量标记失效
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || busy}
            onClick={() => void patchSelected({ broken: false })}
            className="app-btn app-btn-secondary control-sm"
          >
            批量恢复
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || busy}
            onClick={() => void deleteSelected()}
            className="app-btn app-btn-danger control-sm"
          >
            批量删除
          </button>
          <span className="text-meta app-subtle">
            {busy ? '处理中…' : selectedCount > 0 ? `已选 ${selectedCount} 条` : '未选择资源'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="text-meta app-subtle">批量编辑</span>
          <input
            value={batchNote}
            onChange={(event) => setBatchNote(event.target.value)}
            placeholder="统一备注（替换时可留空）"
            className="control-sm w-56 max-w-full rounded-control border border-line-strong bg-surface px-2 text-ink"
          />
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            方式
            <select
              value={batchNoteMode}
              onChange={(event) => setBatchNoteMode(event.target.value as 'replace' | 'append')}
              className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="replace">替换</option>
              <option value="append">追加</option>
            </select>
          </label>
          <button
            type="button"
            disabled={
              selectedCount === 0 ||
              busy ||
              (batchNoteMode === 'append' && batchNote.trim() === '')
            }
            onClick={() => void patchSelected({ note: batchNote.trim(), noteMode: batchNoteMode })}
            className="app-btn app-btn-secondary control-sm"
          >
            设置备注
          </button>
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            来源
            <select
              value={batchSource}
              onChange={(event) => setBatchSource(event.target.value as NodeResourceSource)}
              className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="search">AI 搜索</option>
              <option value="ai_pick">AI 推荐</option>
              <option value="manual">手动添加</option>
            </select>
          </label>
          <button
            type="button"
            disabled={selectedCount === 0 || busy}
            onClick={() => void patchSelected({ source: batchSource })}
            className="app-btn app-btn-secondary control-sm"
          >
            设置来源
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            导出范围
            <select
              value={exportOnlySelected ? 'selected' : 'filtered'}
              onChange={(event) => setExportOnlySelected(event.target.value === 'selected')}
              className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="filtered">当前筛选（{filtered.length}）</option>
              <option value="selected">仅选中（{selectedCount}）</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-meta app-subtle">
            导出方式
            <select
              value={exportMode}
              onChange={(event) => setExportMode(event.target.value as 'single' | 'split')}
              className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
            >
              <option value="single">单文件（含分组）</option>
              <option value="split">按分组拆分下载</option>
            </select>
          </label>
          <button
            type="button"
            disabled={exportRows.length === 0}
            onClick={() => handleExport('csv')}
            className="app-btn app-btn-secondary control-sm"
          >
            导出 CSV
          </button>
          <button
            type="button"
            disabled={exportRows.length === 0}
            onClick={() => handleExport('markdown')}
            className="app-btn app-btn-secondary control-sm"
          >
            导出 Markdown
          </button>
          <button
            type="button"
            disabled={exportRows.length === 0}
            onClick={() => handleExport('json')}
            className="app-btn app-btn-primary control-sm"
          >
            导出 JSON
          </button>
          <span className="text-meta app-subtle">将导出 {exportRows.length} 条</span>
        </div>

        {exportState ? (
          <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
            <span>
              {exportState.done < exportState.total
                ? `正在导出 ${exportState.done}/${exportState.total}…`
                : `导出完成：${exportState.total - exportState.failed.length}/${exportState.total}`}
            </span>
            {exportState.failed.length > 0 ? (
              <button
                type="button"
                onClick={() => void runExport(exportState.format, exportState.failed)}
                className="app-btn app-btn-secondary control-sm"
              >
                重试失败项（{exportState.failed.length}）
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setExportState(null)}
              className="text-meta app-subtle underline decoration-line-strong underline-offset-2 hover:text-ink"
            >
              清除进度
            </button>
          </div>
        ) : null}

        {error ? <p className="text-meta text-danger">{error}</p> : null}
        {notice ? <p className="text-meta text-success">{notice}</p> : null}
      </div>

      <div className="app-card app-card-pad">
        <details>
          <summary className="cursor-pointer select-none text-section font-semibold text-ink">
            变更历史（{history.length}）
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-meta app-subtle">
              类型
              <select
                value={historyFilter}
                onChange={(event) =>
                  setHistoryFilter(event.target.value as 'all' | 'fields' | 'delete')
                }
                className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
              >
                <option value="all">全部（{history.length}）</option>
                <option value="fields">字段变更</option>
                <option value="delete">删除恢复</option>
              </select>
            </label>
            <button
              type="button"
              disabled={history.length === 0 || undoAllBusy || busy || exportState !== null}
              onClick={() => void undoAll()}
              className="app-btn app-btn-danger control-sm"
            >
              {undoAllBusy ? '撤销中…' : '一键全部撤销'}
            </button>
            <span className="text-meta app-subtle">当前显示 {filteredHistory.length} 条</span>
          </div>
          {filteredHistory.length === 0 ? (
            <p className="mt-2 text-meta app-subtle">
              {history.length === 0 ? '暂无变更记录。' : '该类型下暂无记录。'}
            </p>
          ) : (
            <ul className="mt-2 space-y-1">
              {filteredHistory.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-canvas px-3 py-1.5 text-meta"
                >
                  <span className="min-w-0 break-all text-ink">{entry.label}</span>
                  <span className="shrink-0 app-subtle">
                    {new Date(entry.at).toLocaleString('zh-CN')}
                  </span>
                  <button
                    type="button"
                    disabled={
                      undoBusyId === entry.id || undoAllBusy || busy || exportState !== null
                    }
                    onClick={() => void undoEntry(entry)}
                    className="app-btn app-btn-secondary control-sm shrink-0"
                  >
                    {undoBusyId === entry.id ? '撤销中…' : '撤销'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </details>
      </div>

      {filtered.length === 0 ? (
        <p className="app-card px-4 py-10 text-center text-body app-subtle">
          {rows.length === 0 ? '该地图还没有外部资源。' : '没有符合筛选条件的资源。'}
        </p>
      ) : viewMode === 'table' ? (
        <div className="app-card overflow-x-auto">
          <table className="table-fixed text-body" style={{ width: `${tableWidth}px` }}>
            <colgroup>
              <col style={{ width: `${SELECT_COLUMN_WIDTH}px` }} />
              {visibleColumnKeys.map((key) => (
                <col key={key} style={{ width: `${columnWidths[key]}px` }} />
              ))}
              <col style={{ width: `${ACTION_COLUMN_WIDTH}px` }} />
            </colgroup>
            <thead className="border-b border-line bg-canvas text-meta app-subtle">
              <tr>
                <th className="px-3 py-2 text-left">
                  <input
                    type="checkbox"
                    checked={filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id))}
                    onChange={(event) =>
                      setSelectedIds(
                        event.target.checked
                          ? [...new Set([...selectedIds, ...filteredIds])]
                          : selectedIds.filter((id) => !filteredIds.includes(id)),
                      )
                    }
                    aria-label="全选当前筛选"
                  />
                </th>
                {visibleColumnKeys.map((key) => {
                  const sortKey: SortMode | null =
                    key === 'node'
                      ? 'node'
                      : key === 'title'
                        ? 'title'
                        : key === 'source'
                          ? 'source'
                          : key === 'status'
                            ? 'status'
                            : key === 'createdAt'
                              ? 'recent'
                              : null;
                  return (
                    <th key={key} className="relative px-3 py-2 text-left">
                      {sortKey ? (
                        <button
                          type="button"
                          onClick={() => changeSort(sortKey)}
                          className="hover:text-ink"
                        >
                          {COLUMN_LABELS[key]}
                          {sortMode === sortKey ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                        </button>
                      ) : (
                        COLUMN_LABELS[key]
                      )}
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        onMouseDown={(event) => startResize(event, key)}
                        onDoubleClick={() => autoFitColumn(key)}
                        title="拖动调整列宽，双击自适应"
                        className="absolute right-0 top-0 z-10 h-full w-1 cursor-col-resize hover:bg-brand/40"
                      />
                    </th>
                  );
                })}
                <th className="px-3 py-2 text-left">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <Fragment key={row.resource.id}>
                  <tr className="border-b border-line align-top last:border-b-0">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(row.resource.id)}
                        onChange={() => toggleSelected(row.resource.id)}
                        aria-label={`选择资源 ${row.resource.title}`}
                      />
                    </td>
                    {visibleColumnKeys.map((key) => {
                      if (key === 'node') {
                        return (
                          <td key={key} className="px-3 py-2">
                            <span className="text-meta app-subtle">{LEVEL_LABELS[row.level]}</span>
                            <p className="break-all text-meta text-ink">{row.nodeTitle}</p>
                          </td>
                        );
                      }
                      if (key === 'title') {
                        return (
                          <td key={key} className="px-3 py-2">
                            {row.resource.url ? (
                              <a
                                href={row.resource.url}
                                target="_blank"
                                rel="noreferrer"
                                className={`break-all text-body underline decoration-line-strong underline-offset-4 hover:decoration-ink ${
                                  row.resource.broken ? 'text-muted line-through' : 'text-ink'
                                }`}
                              >
                                {row.resource.title}
                              </a>
                            ) : (
                              <span className="break-all text-body font-medium text-ink">
                                {row.resource.title}
                              </span>
                            )}
                            {!visibleColumns.note && row.resource.note ? (
                              <p className="mt-1 break-words text-meta app-muted">
                                {row.resource.note}
                              </p>
                            ) : null}
                          </td>
                        );
                      }
                      if (key === 'source') {
                        return (
                          <td key={key} className="px-3 py-2">
                            <Badge tone={SOURCE_TONES[row.resource.source]}>
                              {SOURCE_LABELS[row.resource.source]}
                            </Badge>
                          </td>
                        );
                      }
                      if (key === 'kind') {
                        return (
                          <td key={key} className="px-3 py-2 text-meta app-subtle">
                            {row.resource.kind}
                          </td>
                        );
                      }
                      if (key === 'status') {
                        const empty =
                          !row.resource.broken && !row.resource.pinned && Boolean(row.resource.url);
                        return (
                          <td key={key} className="px-3 py-2">
                            <div className="flex flex-wrap gap-1">
                              {row.resource.broken ? <Badge tone="danger">失效</Badge> : null}
                              {row.resource.pinned ? <Badge tone="brand">置顶</Badge> : null}
                              {!row.resource.url ? <Badge tone="warning">无链接</Badge> : null}
                              {empty ? <span className="text-meta app-subtle">正常</span> : null}
                            </div>
                          </td>
                        );
                      }
                      if (key === 'createdAt') {
                        return (
                          <td key={key} className="px-3 py-2 text-meta app-subtle">
                            {formatDate(row.resource.createdAt)}
                          </td>
                        );
                      }
                      return (
                        <td key={key} className="px-3 py-2 text-meta app-muted">
                          {row.resource.note || '—'}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2">{renderRowActions(row.resource)}</td>
                  </tr>
                  {editingId === row.resource.id ? (
                    <tr className="border-b border-line bg-canvas/60 last:border-b-0">
                      <td colSpan={visibleColumnKeys.length + 2} className="px-3 py-2">
                        <div className="max-w-2xl rounded-control border border-line bg-surface p-3">
                          {renderEditForm(row.resource)}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <section key={group.key} className="app-card app-card-pad">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {group.level ? <Badge tone="neutral">{LEVEL_LABELS[group.level]}</Badge> : null}
                  {group.source ? (
                    <Badge tone={SOURCE_TONES[group.source]}>{SOURCE_LABELS[group.source]}</Badge>
                  ) : null}
                  <h2 className="min-w-0 break-all text-section font-semibold text-ink">
                    {group.title}
                  </h2>
                  <span className="shrink-0 text-meta app-subtle">{group.rows.length} 条</span>
                </div>
                {group.nodeId ? (
                  <Link
                    href={`/map/${map.id}?focus=${group.nodeId}`}
                    className="app-link text-meta"
                  >
                    在地图中打开
                  </Link>
                ) : null}
              </div>
              <ul className="mt-3 space-y-2">
                {group.rows.map((row) => (
                  <li
                    key={row.resource.id}
                    className="rounded-control border border-line bg-canvas px-3 py-2"
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(row.resource.id)}
                        onChange={() => toggleSelected(row.resource.id)}
                        aria-label={`选择资源 ${row.resource.title}`}
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1">
                        {editingId === row.resource.id ? (
                          renderEditForm(row.resource)
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              {row.resource.url ? (
                                <a
                                  href={row.resource.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`break-all text-body underline decoration-line-strong underline-offset-4 hover:decoration-ink ${
                                    row.resource.broken ? 'text-muted line-through' : 'text-ink'
                                  }`}
                                >
                                  {row.resource.title}
                                </a>
                              ) : (
                                <span className="break-all text-body font-medium text-ink">
                                  {row.resource.title}
                                </span>
                              )}
                              <Badge tone={SOURCE_TONES[row.resource.source]}>
                                {SOURCE_LABELS[row.resource.source]}
                              </Badge>
                              <span className="text-meta app-subtle">{row.resource.kind}</span>
                              {row.resource.broken ? <Badge tone="danger">链接失效</Badge> : null}
                              {row.resource.pinned ? <Badge tone="brand">置顶</Badge> : null}
                              {!row.resource.url ? <Badge tone="warning">无链接</Badge> : null}
                            </div>
                            {row.resource.note ? (
                              <p className="mt-1 break-words text-meta app-muted">
                                {row.resource.note}
                              </p>
                            ) : null}
                            <p className="mt-1 text-meta app-subtle">
                              创建于 {formatDate(row.resource.createdAt)}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                    {editingId === row.resource.id ? null : (
                      <div className="mt-2 flex justify-end">{renderRowActions(row.resource)}</div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
