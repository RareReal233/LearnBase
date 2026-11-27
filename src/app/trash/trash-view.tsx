'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { TrashItemType, TrashSnapshot } from '@/lib/trash/repository';

const TYPE_LABELS: Record<TrashItemType, string> = {
  document: '文档',
  knowledge_point: '知识点',
  question: '题目',
  flashcard: '闪卡',
};

export function TrashView({ initial }: { initial: TrashSnapshot }) {
  const router = useRouter();
  const [trash, setTrash] = useState(initial);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [purgeStep, setPurgeStep] = useState(0);

  const total = trash.counts.document + trash.counts.knowledge_point + trash.counts.question + trash.counts.flashcard;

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
      setNotice(`已恢复 ${data.restored ?? 0} 项${TYPE_LABELS[type]}。`);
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
      ) : (
        trash.groups.map((group) => (
          <section key={group.type} className="mt-6" aria-label={`回收站-${group.label}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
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
                {group.items.map((item) => (
                  <li key={`${item.type}-${item.id}`} className="rounded-card border border-line bg-surface px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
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
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
  );
}
