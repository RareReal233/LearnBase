'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

type PublicMineru = {
  enabled: boolean;
  mineru_token: string;
  hasToken: boolean;
};

type Props = {
  initial: PublicMineru;
};

type SaveResponse = {
  ok?: boolean;
  mineru?: PublicMineru;
  error?: string;
};

export function MineruSettingsForm({ initial }: Props) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [token, setToken] = useState('');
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
        body: JSON.stringify({ mineruEnabled: enabled, mineruToken: token.trim() }),
      });
      const data = (await response.json().catch(() => null)) as SaveResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }

      if (data.mineru) setSaved(data.mineru);
      setToken('');
      setNotice('MinerU 配置已保存。');
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="app-card app-card-pad mt-6" aria-labelledby="mineru-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="mineru-heading" className="app-subheading">
            云端解析（MinerU）
          </h2>
          <p className="mt-1 text-body app-muted">
            为扫描版 PDF 提供 OCR 与版面还原；开启后，扫描版 PDF 将上传至 MinerU 云端解析。
          </p>
        </div>
        {saved.hasToken ? (
          <span className="rounded-full border border-line bg-canvas px-3 py-1 text-meta app-subtle">
            已保存：{saved.mineru_token}
          </span>
        ) : null}
      </div>

      <form className="mt-4 space-y-4" onSubmit={handleSubmit}>
        <label className="flex items-center gap-3 text-body text-ink">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
            className="h-4 w-4 rounded border-line-strong"
          />
          启用 MinerU 云端解析
        </label>

        <div>
          <label htmlFor="mineru-token" className="block text-body font-medium text-ink">
            MinerU Token
          </label>
          <input
            id="mineru-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={saved.hasToken ? `已保存：${saved.mineru_token}（留空则沿用）` : '粘贴 MinerU Token'}
            className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
          <p className="mt-1 text-meta app-subtle">Token 加密保存在本机 SQLite，接口只返回掩码。</p>
        </div>

        <p className="rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
          开启后，扫描版 PDF 将上传至 MinerU 云端解析；普通文本 PDF / 其他格式不会上传。
        </p>

        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center justify-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? '保存中…' : '保存 MinerU 配置'}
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
