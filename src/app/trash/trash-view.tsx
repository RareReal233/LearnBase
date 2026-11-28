'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { TrashItemType, TrashSnapshot } from '@/lib/trash/repository';

const TYPE_LABELS: Record<TrashItemType, string> = {
  document: '文档',
  knowledge_point: '知识点',
  question: '题目',
  flashcard: '闪卡',
  map_node: '学习地图节点',
  map_note: '画布便签',
};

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

  const total =
    trash.counts.document +
    trash.counts.knowledge_point +
    trash.counts.question +
    trash.counts.flashcard +
    trash.counts.map_node +
    trash.counts.map_note;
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
        })),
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
      setNotice(`已恢复 ${data.restored ?? 0} 项${TYPE_LABELS[type]}。`);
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
      setNotice(`已恢复选中的 ${restored} 项。`);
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
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body app-muted">回收站共 {total} 项；恢复后内容与标签保持不变。</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={selectedCount === 0 || busyKey !== null}
            onClick={() => void restoreSelected()}
            className="inline-flex h-9 items-center rounded-control border border-brand px-4 text-body text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyKey === 'batch' ? '恢复中…' : `恢复选中（${selectedCount}）`}
          </button>
          {purgeSelectedStep === 1 ? (
            <button
              type="button"
              onClick={() => setPurgeSelectedStep(0)}
              className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
            >
              取消
            </button>
          ) : null}
          <button
            type="button"
            disabled={selectedCount === 0 || busyKey !== null}
            onClick={() => void purgeSelected()}
            className="inline-flex h-9 items-center rounded-control border border-danger-line px-4 text-body font-medium text-danger hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60"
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
              className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
            >
              取消
            </button>
          ) : null}
          <button
            type="button"
            disabled={total === 0 || busyKey === 'purge'}
            onClick={() => void purge()}
            className="inline-flex h-9 items-center rounded-control border border-danger-line px-4 text-body font-medium text-danger hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyKey === 'purge'
              ? '清空中…'
              : purgeStep === 1
                ? '确认清空'
                : '清空回收站'}
          </button>
        </div>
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
            className="block h-10 w-full max-w-md rounded-control border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
        </div>
        <label className="flex items-center gap-2 text-meta app-subtle">
          排序
          <select
            value={sortOrder}
            onChange={(event) => setSortOrder(event.target.value === 'asc' ? 'asc' : 'desc')}
            className="h-9 rounded-control border border-line-strong bg-surface px-2 text-meta text-ink"
          >
            <option value="desc">最近删除优先</option>
            <option value="asc">最早删除优先</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-1">
          {(['all', 'document', 'knowledge_point', 'question', 'flashcard', 'map_node', 'map_note'] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={typeFilter === type}
              onClick={() => setTypeFilter(type)}
              className={`inline-flex h-8 items-center rounded-full border px-3 text-meta ${
                typeFilter === type
                  ? 'border-brand bg-brand text-brand-contrast'
                  : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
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
          <p className="mt-1 text-body app-subtle">删除的文档、知识点、题目与闪卡会先来到这里。</p>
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
            <section key={group.type} className="mt-6" aria-label={`回收站-${group.label}`}>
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
                  <h2 className="app-subheading">{group.label}</h2>
                  <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                    {group.items.length} 项
                  </span>
                </div>
                {group.items.length > 0 ? (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void restore(group.type)}
                    className="inline-flex h-8 items-center rounded-control border border-brand px-3 text-meta text-brand hover:bg-brand/5 disabled:opacity-60"
                  >
                    全部恢复
                  </button>
                ) : null}
              </div>

              {group.items.length === 0 ? (
                <p className="mt-3 text-meta app-subtle">该类型暂无内容。</p>
              ) : (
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
                            className="inline-flex h-8 shrink-0 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
                          >
                            恢复
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
