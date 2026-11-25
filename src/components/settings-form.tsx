'use client';

import { useMemo, useState } from 'react';
import type { AIProviderPreset, AITestResult, PublicAISettings } from '@/lib/ai/types';

type Props = {
  presets: AIProviderPreset[];
  initial: PublicAISettings;
};

type SaveResponse = {
  ok?: boolean;
  settings?: PublicAISettings;
  error?: string;
};

const SOURCE_LABELS: Record<PublicAISettings['source'], string> = {
  db: '本地数据库',
  env: '.env',
  default: '默认值（未保存）',
};

const PROTOCOL_LABELS: Record<AIProviderPreset['protocol'], string> = {
  openai: 'OpenAI 兼容 /chat/completions',
  anthropic: 'Anthropic 原生 /messages',
  gemini: 'Gemini 原生 generateContent',
};

export function SettingsForm({ presets, initial }: Props) {
  const [provider, setProvider] = useState(initial.provider);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [model, setModel] = useState(initial.model);
  const [apiKey, setApiKey] = useState('');
  const [saved, setSaved] = useState<PublicAISettings>(initial);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<AITestResult | null>(null);

  const selectedPreset = useMemo(
    () => presets.find((preset) => preset.id === provider),
    [presets, provider],
  );
  const isPlainHttp = /^http:\/\//i.test(baseUrl.trim());

  function handleProviderChange(nextId: string) {
    setProvider(nextId);
    const preset = presets.find((item) => item.id === nextId);
    if (preset && preset.id !== 'custom') {
      setBaseUrl(preset.baseUrl);
      setModel(preset.defaultModel);
    } else {
      setBaseUrl('');
      setModel('');
    }
    setTestResult(null);
    setSaveError(null);
    setSaveNotice(null);
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);

    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider, baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim() }),
      });
      const data = (await response.json().catch(() => null)) as SaveResponse | null;

      if (!response.ok || !data?.ok) {
        setSaveError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }

      if (data.settings) setSaved(data.settings);
      setApiKey('');
      setSaveNotice('配置已保存，API Key 只写入本机 SQLite。');
    } catch {
      setSaveError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    setSaveError(null);

    try {
      const response = await fetch('/api/settings/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider, baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim() }),
      });
      const data = (await response.json().catch(() => null)) as (AITestResult & { error?: string }) | null;

      if (!response.ok) {
        setTestResult({
          ok: false,
          latencyMs: 0,
          status: response.status,
          error: data?.error ?? `测试请求失败（HTTP ${response.status}）。`,
        });
        return;
      }

      setTestResult(data);
    } catch {
      setTestResult({ ok: false, latencyMs: 0, error: '请求失败，请确认本地服务仍在运行。' });
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="rounded-card border border-slate-200 bg-surface p-6 shadow-card" aria-labelledby="ai-settings-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ai-settings-heading" className="text-base font-semibold">
            模型服务商
          </h2>
          <p className="mt-1 text-body app-muted">
            配置仅供本机使用；Key 只会发送到你填写的 Base URL。
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-meta app-muted">
          当前生效来源：{SOURCE_LABELS[saved.source]}
        </span>
      </div>

      <form className="mt-5 space-y-4" onSubmit={handleSave}>
        <div>
          <label htmlFor="ai-provider" className="block text-body font-medium text-slate-700">
            服务商
          </label>
          <select
            id="ai-provider"
            value={provider}
            onChange={(event) => handleProviderChange(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          {selectedPreset ? (
            <p className="mt-1 text-meta text-slate-500">
              协议：{PROTOCOL_LABELS[selectedPreset.protocol]}
              {selectedPreset.note ? ` · ${selectedPreset.note}` : ''}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ai-base-url" className="block text-body font-medium text-slate-700">
              Base URL
            </label>
            <input
              id="ai-base-url"
              type="url"
              required
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.example.com/v1"
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-body text-ink placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            />
          </div>
          <div>
            <label htmlFor="ai-model" className="block text-body font-medium text-slate-700">
              模型名
            </label>
            <input
              id="ai-model"
              type="text"
              required
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder="gpt-4o-mini"
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-body text-ink placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ai-api-key" className="block text-body font-medium text-slate-700">
            API Key
          </label>
          <input
            id="ai-api-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={
              saved.hasApiKey
                ? `已保存：${saved.apiKey}（留空则沿用已保存 Key）`
                : selectedPreset?.keyOptional
                  ? '可留空（本地 Ollama）'
                  : '粘贴你的 API Key'
            }
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-body text-ink placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          />
          <p className="mt-1 text-meta text-slate-500">
            保存后只显示掩码；浏览器不会读取到完整 Key。
          </p>
        </div>

        {isPlainHttp ? (
          <p
            role="status"
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-body text-amber-900"
          >
            当前使用 http 明文传输，API Key 可能被同一网络内的其他人截获。仅建议用于 localhost 上的本地服务（如 Ollama）。
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-slate-900 px-5 text-body font-medium text-white transition-colors hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? '保存中…' : '保存配置'}
          </button>
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-surface px-5 text-body font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {testing ? '测试中…' : '测试连接'}
          </button>
        </div>
      </form>

      <div aria-live="polite" className="mt-4 space-y-2 empty:mt-0">
        {saveError ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-body text-red-800">
            保存失败：{saveError}
          </p>
        ) : null}
        {saveNotice ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-body text-emerald-800">
            {saveNotice}
          </p>
        ) : null}
        {testResult ? (
          testResult.ok ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-body text-emerald-900">
              <p>
                连接成功 · 延迟 {testResult.latencyMs} ms
                {testResult.status ? ` · HTTP ${testResult.status}` : ''}
              </p>
              {testResult.reply ? <p className="mt-1 break-words">模型回复：{testResult.reply}</p> : null}
            </div>
          ) : (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-body text-red-800">
              连接失败 · 延迟 {testResult.latencyMs} ms
              {testResult.status ? ` · HTTP ${testResult.status}` : ''}：{testResult.error}
            </p>
          )
        ) : null}
      </div>

      <p className="mt-4 text-meta text-slate-500">
        已保存：{saved.hasApiKey ? saved.apiKey : '未配置'} · 模型 {saved.model || '—'} · 更新于{' '}
        {saved.updatedAt ? new Date(saved.updatedAt).toLocaleString('zh-CN') : '—'}
      </p>
    </section>
  );
}
