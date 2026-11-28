'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Badge, type BadgeTone } from '@/components/badge';
import type { LearningMap, MapLevel, NodeResource, NodeResourceSource } from '@/lib/map/repository';

const LEVEL_LABELS: Record<MapLevel, string> = {
  chapter: '章',
  section: '节',
  subsection: '小节',
};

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

type StatusFilter = 'all' | 'broken' | 'ok' | 'pinned';

type ResourceRow = {
  nodeId: number;
  nodeTitle: string;
  level: MapLevel;
  resource: NodeResource;
};

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('zh-CN');
}

export function MapResourceSummary({ map }: { map: LearningMap }) {
  const [keyword, setKeyword] = useState('');
  const [source, setSource] = useState<'all' | NodeResourceSource>('all');
  const [status, setStatus] = useState<StatusFilter>('all');

  const rows = useMemo<ResourceRow[]>(
    () =>
      map.nodes.flatMap((node) =>
        node.resources.map((resource) => ({
          nodeId: node.id,
          nodeTitle: node.title,
          level: node.level,
          resource,
        })),
      ),
    [map.nodes],
  );

  const filtered = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      if (source !== 'all' && row.resource.source !== source) return false;
      if (status === 'broken' && !row.resource.broken) return false;
      if (status === 'ok' && row.resource.broken) return false;
      if (status === 'pinned' && !row.resource.pinned) return false;
      if (!term) return true;
      const haystack = `${row.nodeTitle} ${row.resource.title} ${row.resource.url} ${row.resource.kind} ${row.resource.note}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [rows, keyword, source, status]);

  const groups = useMemo(
    () =>
      map.nodes
        .map((node) => ({
          node,
          items: filtered
            .filter((row) => row.nodeId === node.id)
            .map((row) => row.resource),
        }))
        .filter((group) => group.items.length > 0),
    [map.nodes, filtered],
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

  function exportCsv() {
    const header = ['层级', '节点', '标题', 'URL', '类型', '来源', '备注', '失效', '置顶', '创建时间'];
    const lines = filtered.map((row) => [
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
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const name = `${map.subject || map.filename}`.replace(/[\\/:*?"<>|]/g, '_');
    link.href = url;
    link.download = `学习地图资源-${name}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-display font-semibold text-ink">资源汇总</h1>
          <p className="mt-1 break-all text-meta app-subtle">
            {map.subject} · {map.filename}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/map/${map.id}`} className="app-btn app-btn-secondary control-md">
            返回地图
          </Link>
          <button
            type="button"
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="app-btn app-btn-primary control-md"
          >
            导出 CSV（{filtered.length}）
          </button>
        </div>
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

      <div className="app-card app-card-pad">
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
          <button
            type="button"
            onClick={() => {
              setKeyword('');
              setSource('all');
              setStatus('all');
            }}
            className="app-btn app-btn-secondary control-md"
          >
            重置筛选
          </button>
          <span className="text-meta app-subtle">当前 {filtered.length} 条</span>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="app-card px-4 py-10 text-center text-body app-subtle">
          {rows.length === 0 ? '该地图还没有外部资源。' : '没有符合筛选条件的资源。'}
        </p>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => (
            <section key={group.node.id} className="app-card app-card-pad">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Badge tone="neutral">{LEVEL_LABELS[group.node.level]}</Badge>
                  <h2 className="min-w-0 break-all text-section font-semibold text-ink">
                    {group.node.title}
                  </h2>
                  <span className="shrink-0 text-meta app-subtle">{group.items.length} 条</span>
                </div>
                <Link href={`/map/${map.id}`} className="app-link text-meta">
                  在地图中查看
                </Link>
              </div>
              <ul className="mt-3 space-y-2">
                {group.items.map((resource) => (
                  <li
                    key={resource.id}
                    className="rounded-control border border-line bg-canvas px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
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
                      <Badge tone={SOURCE_TONES[resource.source]}>
                        {SOURCE_LABELS[resource.source]}
                      </Badge>
                      <span className="text-meta app-subtle">{resource.kind}</span>
                      {resource.broken ? <Badge tone="danger">链接失效</Badge> : null}
                      {resource.pinned ? <Badge tone="brand">置顶</Badge> : null}
                      {!resource.url ? <Badge tone="warning">无链接</Badge> : null}
                    </div>
                    {resource.note ? (
                      <p className="mt-1 break-words text-meta app-muted">{resource.note}</p>
                    ) : null}
                    <p className="mt-1 text-meta app-subtle">
                      创建于 {formatDate(resource.createdAt)}
                    </p>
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
