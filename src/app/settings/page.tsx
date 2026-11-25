import type { Metadata } from 'next';
import Link from 'next/link';
import { getPublicAISettings } from '@/lib/ai/provider';
import { PROVIDER_PRESETS } from '@/lib/ai/providers';
import { SettingsForm } from '@/components/settings-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '模型配置',
};

export default function SettingsPage() {
  const initial = getPublicAISettings();

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link
        href="/documents"
        className="inline-flex items-center gap-1 rounded-md text-sm text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        ← 返回资料库
      </Link>

      <header className="mt-4">
        <h1 className="text-2xl font-semibold tracking-tight">模型配置</h1>
        <p className="mt-1 text-sm text-slate-600">
          选择服务商并保存 API 配置，替代手工编辑 <code className="rounded bg-slate-100 px-1">.env</code>。
          配置存储在本机 <code className="rounded bg-slate-100 px-1">data/learnbase.db</code>，读取顺序为「数据库 → .env → 报错」。
        </p>
      </header>

      <div className="mt-6">
        <SettingsForm presets={PROVIDER_PRESETS} initial={initial} />
      </div>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm" aria-labelledby="security-heading">
        <h2 id="security-heading" className="text-base font-semibold">
          存储与安全
        </h2>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-600">
          <li>· API Key 明文保存在本机 SQLite（gitignore 覆盖 data/），界面与 API 只返回掩码。</li>
          <li>· Key 只会发送到你填写的 Base URL，不接入任何统计或遥测。</li>
          <li>· 测试连接固定发送合成文本 “ping”，不会发送你导入的学习资料。</li>
          <li>· 使用 http 明文地址时，Key 可能被同一网络截获，仅建议本地 Ollama 使用。</li>
        </ul>
      </section>
    </main>
  );
}
