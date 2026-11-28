'use client';

import { useState } from 'react';
import type { NodeResource } from '@/lib/map/repository';

type Props = {
  mapId: number;
  nodeId: number;
  onAdded: (resource: NodeResource) => void;
};

/** 聚焦面板内手动添加外部资源：不受检索通道配置影响。 */
export function ManualResourceForm({ mapId, nodeId, onAdded }: Props) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/map/${mapId}/resources/manual`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nodeId, url: url.trim(), title: title.trim(), note: note.trim() }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; resource?: NodeResource; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.resource) {
        setError(data?.error ?? `添加失败（HTTP ${response.status}）。`);
        return;
      }

      setUrl('');
      setTitle('');
      setNote('');
      setNotice('已添加外部资源。');
      onAdded(data.resource);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-3 rounded-control border border-line bg-canvas px-3 py-2">
      <summary className="cursor-pointer text-meta font-medium text-ink">手动添加资源</summary>
      <form className="mt-2 space-y-2" onSubmit={handleSubmit}>
        <input
          type="url"
          required
          maxLength={500}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://example.com/resource"
          aria-label="资源 URL"
          className="control-lg w-full rounded-control border border-line-strong bg-surface px-3 text-ink placeholder:text-subtle"
        />
        <input
          type="text"
          maxLength={160}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="标题（可选，缺省使用域名）"
          aria-label="资源标题"
          className="control-lg w-full rounded-control border border-line-strong bg-surface px-3 text-ink placeholder:text-subtle"
        />
        <input
          type="text"
          maxLength={240}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="备注（可选）"
          aria-label="资源备注"
          className="control-lg w-full rounded-control border border-line-strong bg-surface px-3 text-ink placeholder:text-subtle"
        />
        {error ? (
          <p role="alert" className="text-meta text-danger">
            {error}
          </p>
        ) : null}
        {notice ? <p className="text-meta text-success">{notice}</p> : null}
        <button
          type="submit"
          disabled={busy || url.trim().length === 0}
          className="app-btn app-btn-primary control-md"
        >
          {busy ? '添加中…' : '添加资源'}
        </button>
      </form>
    </details>
  );
}
