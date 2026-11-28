'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge } from '@/components/badge';
import {
  SEARCH_CHANNEL_HINT,
  searchChannelBadgeLabel,
  type SearchChannel,
} from '@/lib/search/channel';

type PublicSearch = {
  enabled: boolean;
  apiKey: string;
  hasApiKey: boolean;
  channel: SearchChannel | null;
  tavilyConfigured: boolean;
  deepseekConfigured: boolean;
};

type Props = {
  initial: PublicSearch;
};

type SaveResponse = {
  ok?: boolean;
  search?: PublicSearch;
  error?: string;
};

export function SearchSettingsForm({ initial }: Props) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [apiKey, setApiKey] = useState('');
  const [saved, setSaved] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ searchEnabled: enabled, searchApiKey: apiKey.trim() }),
      });
      const data = (await response.json().catch(() => null)) as SaveResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }

      if (data.search) setSaved(data.search);
      setApiKey('');
      setNotice('联网检索配置已保存。');
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="app-card app-card-pad mt-4" aria-labelledby="search-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="search-heading" className="app-subheading">
            联网检索
          </h2>
          <p className="mt-1 text-body app-muted">
            学习地图的可选能力：规划时按科目/章节标题检索网课与资料摘要，或为地图节点补充外部资源。
          </p>
        </div>
        {saved.channel ? (
          <div className="flex flex-col items-end gap-1">
            <Badge tone={saved.channel === 'tavily' ? 'success' : 'accent'}>
              {searchChannelBadgeLabel(saved.channel)}
            </Badge>
            {saved.hasApiKey ? (
              <span className="text-meta app-subtle">Tavily Key：{saved.apiKey}</span>
            ) : null}
          </div>
        ) : (
          <Badge tone="neutral">未配置</Badge>
        )}
      </div>

      <form className="mt-4 space-y-4" onSubmit={handleSubmit}>
        <label className="flex items-center gap-3 text-body text-ink">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
            className="h-4 w-4 rounded border-line-strong"
          />
          启用 Tavily 检索（默认关闭）
        </label>
        <p className="text-meta app-subtle">
          {saved.channel === 'tavily'
            ? '当前检索通道：Tavily。检索请求只发送科目名与章节标题等派生文本，不会发送资料原文。'
            : saved.channel === 'deepseek'
              ? '当前检索通道：DeepSeek（复用模型配置）。Tavily 未配置时自动回退，检索请求不会发送资料原文。'
              : `当前没有可用检索通道：${SEARCH_CHANNEL_HINT}。`}
        </p>

        <div>
          <label htmlFor="search-api-key" className="block text-body font-medium text-ink">
            搜索 API Key（Tavily）
          </label>
          <input
            id="search-api-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={saved.hasApiKey ? `已保存：${saved.apiKey}（留空则沿用）` : '粘贴 Tavily API Key'}
            className="control-lg mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink placeholder:text-subtle"
          />
          <p className="mt-1 text-meta app-subtle">
            Key 加密保存在本机 SQLite，接口只返回掩码；检索请求只发送科目名与章节标题等派生文本。
          </p>
        </div>

        <p className="rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
          配置任一通道后，规划页与地图节点的「网上检索」才会可用；检索请求不会发送资料原文段落。
        </p>

        <button
          type="submit"
          disabled={pending}
          className="app-btn app-btn-primary control-lg"
        >
          {pending ? '保存中…' : '保存联网检索配置'}
        </button>
      </form>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            保存失败：{error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
            {notice}
          </p>
        ) : null}
      </div>
    </section>
  );
}
