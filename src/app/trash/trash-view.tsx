'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/badge';
import type { TrashItemType, TrashSnapshot } from '@/lib/trash/repository';

const TYPE_LABELS: Record<TrashItemType, string> = {
  document: '文档',
  knowledge_point: '知识点',
  question: '题目',
  flashcard: '闪卡',
  map_node: '学习地图节点',
  map_note: '画布便签',
  reader_note: '笔记',
};

const TYPE_ORDER: TrashItemType[] = [
  'document',
  'knowledge_point',
  'question',
  'flashcard',
  'map_node',
  'map_note',
  'reader_note',
];

const TYPE_COLORS: Record<TrashItemType, string> = {
  document: 'var(--color-trash-document)',
  knowledge_point: 'var(--color-trash-knowledge)',
  question: 'var(--color-trash-question)',
  flashcard: 'var(--color-trash-flashcard)',
  map_node: 'var(--color-trash-map)',
  map_note: 'var(--color-trash-note)',
  reader_note: 'var(--color-trash-reader-note)',
};

function TrashTypeIcon({ type }: { type: TrashItemType }) {
  const common = {
    width: 14,
    height: 14,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (type === 'document') {
    return (
      <svg {...common}>
        <path d="M4 2.5h5L12 5.5v8H4z" />
        <path d="M9 2.5v3h3" />
      </svg>
    );
  }
  if (type === 'knowledge_point') {
    return (
      <svg {...common}>
        <path d="M6 12.5h4" />
        <path d="M6.5 10.5c0-1-2-1.6-2-3.7a3.5 3.5 0 0 1 7 0c0 2.1-2 2.7-2 3.7" />
      </svg>
    );
  }
  if (type === 'question') {
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="5.5" />
        <path d="M6.6 6.3a1.5 1.5 0 0 1 2.9.4c0 .9-1.5 1-1.5 2" />
        <path d="M8 11.2h.01" />
      </svg>
    );
  }
  if (type === 'flashcard') {
    return (
      <svg {...common}>
        <rect x="2.5" y="4" width="11" height="8" rx="1.5" />
        <path d="M5 7h6M5 9h4" />
      </svg>
    );
  }
  if (type === 'map_node') {
    return (
      <svg {...common}>
        <path d="M8 13.5s4-3.4 4-7a4 4 0 1 0-8 0c0 3.6 4 7 4 7z" />
        <circle cx="8" cy="6.5" r="1.5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M3 3.5h7l3 3v6H3z" />
      <path d="M10 3.5v3h3" />
    </svg>
  );
}

function keyOf(type: TrashItemType, id: number): string {
  return `${type}:${id}`;
}

export function TrashView({ initial }: { initial: TrashSnapshot }) {
  const router = useRouter();
  const [trash, setTrash] = useState(initial);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [purgeStep, setPurgeStep] = useState(0);
  const [purgeSelectedStep, setPurgeSelectedStep] = useState(0);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | TrashItemType>('all');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [restoreConfirmType, setRestoreConfirmType] = useState<TrashItemType | null>(null);

  const total =
    trash.counts.document +
    trash.counts.knowledge_point +
    trash.counts.question +
    trash.counts.flashcard +
    trash.counts.map_node +
    trash.counts.map_note +
    trash.counts.reader_note;
  const keyword = query.trim().toLowerCase();

  const visibleGroups = useMemo(
    () =>
      trash.groups
        .filter((group) => typeFilter === 'all' || group.type === typeFilter)
        .map((group) => ({
          ...group,
          items: group.items
            .filter(
              (item) =>
                !keyword ||
                item.title.toLowerCase().includes(keyword) ||
                (item.subtitle ?? '').toLowerCase().includes(keyword),
            )
            .slice()
            .sort((a, b) =>
              sortOrder === 'desc'
                ? b.deletedAt.localeCompare(a.deletedAt)
                : a.deletedAt.localeCompare(b.deletedAt),
            ),
        }))
        .filter((group) => group.items.length > 0),
    [trash.groups, keyword, typeFilter, sortOrder],
  );

  const visibleTotal = visibleGroups.reduce((sum, group) => sum + group.items.length, 0);
  const selectedCount = selected.length;

  function toggleSelect(type: TrashItemType, id: number) {
    const key = keyOf(type, id);
    setPurgeSelectedStep(0);
    setSelected((current) =>
      current.includes(key) ? current.filter((value) => value !== key) : [...current, key],
    );
  }

  async function restore(type: TrashItemType, id?: number) {
    const key = `${type}:${id ?? 'all'}`;
    const target = id
      ? trash.groups.flatMap((group) => group.items).find((item) => item.type === type && item.id === id)
      : null;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/trash/restore', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(id ? { type, id } : { type, all: true }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; restored?: number; trash?: TrashSnapshot; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.trash) {
        setError(data?.error ?? `恢复失败（HTTP ${response.status}）。`);
        return;
      }
      setTrash(data.trash);
      if (id) setSelected((current) => current.filter((value) => value !== keyOf(type, id)));
      else setSelected([]);
      setPurgeSelectedStep(0);
      setNotice(
        id
          ? `已恢复：${target?.title ?? '条目'}（1 项）`
          : `已恢复：${TYPE_LABELS[type]}全部（${data.restored ?? 0} 项）`,
      );
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyKey(null);
    }
  }

  async function restoreSelected() {
    const picks = trash.groups.flatMap((group) =>
      group.items
        .filter((item) => selected.includes(keyOf(group.type, item.id)))
        .map((item) => ({ type: group.type, id: item.id })),
    );
    if (picks.length === 0) return;

    setBusyKey('batch');
    setError(null);
    setNotice(null);

    let latest: TrashSnapshot | null = null;
    let restored = 0;
    try {
      for (const pick of picks) {
        const response = await fetch('/api/trash/restore', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: pick.type, id: pick.id }),
        });
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; restored?: number; trash?: TrashSnapshot; error?: string }
          | null;
        if (!response.ok || !data?.ok || !data.trash) {
          setError(data?.error ?? `恢复失败（HTTP ${response.status}）。`);
          if (latest) setTrash(latest);
          return;
        }
        latest = data.trash;
        restored += data.restored ?? 1;
      }
      if (latest) setTrash(latest);
      setSelected([]);
      setPurgeSelectedStep(0);
      setNotice(`已恢复：选中 ${restored} 项。`);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyKey(null);
    }
  }

  async function purgeSelected() {
    if (selectedCount === 0) return;
    if (purgeSelectedStep === 0) {
      setPurgeSelectedStep(1);
      setError(null);
      setNotice(`再次点击「确认彻底删除」将永久删除选中的 ${selectedCount} 项。`);
      return;
    }

    const items = trash.groups.flatMap((group) =>
      group.items
        .filter((item) => selected.includes(keyOf(group.type, item.id)))
        .map((item) => ({ type: group.type, id: item.id })),
    );
    if (items.length === 0) return;

    setBusyKey('purge-selected');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/trash/purge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: 'purge', items }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; counts?: Record<string, number>; trash?: TrashSnapshot; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.trash) {
        setError(data?.error ?? `彻底删除失败（HTTP ${response.status}）。`);
        return;
      }
      const removed = Object.values(data.counts ?? {}).reduce((sum, value) => sum + value, 0);
      setTrash(data.trash);
      setSelected([]);
      setPurgeSelectedStep(0);
      setNotice(`已彻底删除 ${removed} 项，相关磁盘文件已删除。`);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyKey(null);
    }
  }

  async function purge() {
    if (purgeStep === 0) {
      setPurgeStep(1);
      setError(null);
      setNotice('再次点击「确认清空」将永久删除回收站内容。');
      return;
    }

    setBusyKey('purge');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/trash/purge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: 'purge' }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; trash?: TrashSnapshot; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.trash) {
        setError(data?.error ?? `清空失败（HTTP ${response.status}）。`);
        return;
      }
      setTrash(data.trash);
      setSelected([]);
      setNotice('回收站已清空，相关磁盘文件已删除。');
      setPurgeStep(0);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body app-muted">回收站共 {total} 项；恢复后内容与标签保持不变。</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={selectedCount === 0 || busyKey !== null}
            onClick={() => void restoreSelected()}
            className="app-btn control-md border border-brand text-brand hover:bg-brand/5"
          >
            {busyKey === 'batch' ? '恢复中…' : `恢复选中（${selectedCount}）`}
          </button>
          {purgeSelectedStep === 1 ? (
            <button
              type="button"
              onClick={() => setPurgeSelectedStep(0)}
              className="app-btn app-btn-secondary control-md"
            >
              取消
            </button>
          ) : null}
          <button
            type="button"
            disabled={selectedCount === 0 || busyKey !== null}
            onClick={() => void purgeSelected()}
            className="app-btn app-btn-danger control-md font-medium"
          >
            {busyKey === 'purge-selected'
              ? '删除中…'
              : purgeSelectedStep === 1
                ? '确认彻底删除'
                : `彻底删除选中（${selectedCount}）`}
          </button>
          {purgeStep === 1 ? (
            <button
              type="button"
              onClick={() => setPurgeStep(0)}
              className="app-btn app-btn-secondary control-md"
            >
              取消
            </button>
          ) : null}
          <button
            type="button"
            disabled={total === 0 || busyKey === 'purge'}
            onClick={() => void purge()}
            className="app-btn app-btn-danger control-md font-medium"
          >
            {busyKey === 'purge'
              ? '清空中…'
              : purgeStep === 1
                ? '确认清空'
                : '清空回收站'}
          </button>
        </div>
      </div>

      <div
        className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta app-subtle"
        aria-label="回收站分类统计"
      >
        {TYPE_ORDER.map((type) => (
          <span key={type} className="inline-flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: TYPE_COLORS[type] }}
            />
            {TYPE_LABELS[type]}
            <span className="tabular-nums text-ink">{trash.counts[type]}</span>
          </span>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="trash-search" className="sr-only">
            搜索回收站
          </label>
          <input
            id="trash-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="按名称或来源搜索回收站"
            className="control-lg block w-full max-w-md rounded-control border border-line-strong bg-surface px-3 text-ink placeholder:text-subtle"
          />
        </div>
        <label className="flex items-center gap-2 text-meta app-subtle">
          排序
          <select
            value={sortOrder}
            onChange={(event) => setSortOrder(event.target.value === 'asc' ? 'asc' : 'desc')}
            className="control-md rounded-control border border-line-strong bg-surface px-2 text-ink"
          >
            <option value="desc">最近删除优先</option>
            <option value="asc">最早删除优先</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-1">
          {(['all', 'document', 'knowledge_point', 'question', 'flashcard', 'map_node', 'map_note', 'reader_note'] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={typeFilter === type}
              onClick={() => setTypeFilter(type)}
              className={`app-btn control-sm rounded-full border ${
                typeFilter === type
                  ? 'border-brand bg-brand text-brand-contrast'
                  : 'app-btn-secondary'
              }`}
            >
              {type === 'all' ? '全部' : TYPE_LABELS[type]}
            </button>
          ))}
        </div>
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
            {notice}
          </p>
        ) : null}
      </div>

      {total === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">回收站是空的</p>
          <p className="mt-1 text-body app-subtle">删除的文档、知识点、题目、闪卡、地图节点、便签与笔记会先来到这里。</p>
        </div>
      ) : visibleTotal === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">没有匹配的回收站内容</p>
          <p className="mt-1 text-body app-subtle">换个关键词试试，或清空搜索框查看全部。</p>
        </div>
      ) : (
        visibleGroups.map((group) => {
          const groupKeys = group.items.map((item) => keyOf(group.type, item.id));
          const groupSelected = groupKeys.length > 0 && groupKeys.every((key) => selected.includes(key));

          return (
            <section key={group.type} className="mt-4" aria-label={`回收站-${group.label}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-2 text-meta app-subtle">
                    <input
                      type="checkbox"
                      checked={groupSelected}
                      onChange={() =>
                        setSelected((current) =>
                          groupSelected
                            ? current.filter((key) => !groupKeys.includes(key))
                            : [...new Set([...current, ...groupKeys])],
                        )
                      }
                      aria-label={`选择全部${group.label}`}
                    />
                    全选
                  </label>
                  <span
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full"
                    style={{
                      backgroundColor: `color-mix(in srgb, ${TYPE_COLORS[group.type]} 14%, transparent)`,
                      color: TYPE_COLORS[group.type],
                    }}
                  >
                    <TrashTypeIcon type={group.type} />
                  </span>
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: TYPE_COLORS[group.type] }}
                    aria-hidden
                  />
                  <h2 className="app-subheading">{group.label}</h2>
                  <Badge tone="neutral">{group.items.length} 项</Badge>
                </div>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => setRestoreConfirmType(group.type)}
                  className="app-btn control-sm border border-brand text-brand hover:bg-brand/5"
                >
                  全部恢复（{trash.counts[group.type]}）
                </button>
              </div>

              <ul className="mt-3 grid gap-2 md:grid-cols-2">
                {group.items.map((item) => {
                  const key = keyOf(item.type, item.id);
                  return (
                    <li key={`${item.type}-${item.id}`} className="rounded-card border border-line bg-surface px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <label className="mt-1 flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selected.includes(key)}
                            onChange={() => toggleSelect(item.type, item.id)}
                            aria-label={`选择 ${item.title}`}
                          />
                        </label>
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-body font-medium text-ink">{item.title}</p>
                          <p className="mt-1 text-meta app-subtle">
                            {item.subtitle ? `${item.subtitle} · ` : ''}
                            删除于 {new Date(item.deletedAt).toLocaleString('zh-CN')}
                            {item.documentDeleted && item.type !== 'document' ? ' · 文档已删除' : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void restore(item.type, item.id)}
                          className="app-btn app-btn-secondary control-sm shrink-0"
                        >
                          恢复
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
      {restoreConfirmType ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="app-pop w-full max-w-sm rounded-card border border-line bg-surface p-5 shadow-overlay">
            <h3 className="text-body font-semibold text-ink">确认恢复</h3>
            <p className="mt-2 text-body app-muted">
              恢复全部 {trash.counts[restoreConfirmType]} 项{TYPE_LABELS[restoreConfirmType]}？
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreConfirmType(null)}
                className="app-btn app-btn-secondary control-md"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const type = restoreConfirmType;
                  setRestoreConfirmType(null);
                  if (type) void restore(type);
                }}
                className="app-btn app-btn-primary control-md"
              >
                确认恢复
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
