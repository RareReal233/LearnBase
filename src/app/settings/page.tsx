import type { Metadata } from 'next';
import Link from 'next/link';
import { getPublicAISettings } from '@/lib/ai/provider';
import { PROVIDER_PRESETS } from '@/lib/ai/providers';
import { getPublicMineruSettings } from '@/lib/mineru/settings';
import { listPreRestoreSnapshots } from '@/lib/export/restore';
import { readReviewLimits } from '@/lib/review/settings';
import { MineruSettingsForm } from '@/components/mineru-settings-form';
import { BackupRestoreForm } from '@/components/backup-restore-form';
import { ReviewSettingsForm } from '@/components/review-settings-form';
import { SearchSettingsForm } from '@/components/search-settings-form';
import { SettingsForm } from '@/components/settings-form';
import { getPublicSearchSettings } from '@/lib/search/settings';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '模型配置',
};

export default function SettingsPage() {
  const initial = getPublicAISettings();
  const mineru = getPublicMineruSettings();
  const search = getPublicSearchSettings();
  const reviewLimits = readReviewLimits();
  const snapshotCount = listPreRestoreSnapshots().length;

  return (
    <main className="app-page">
      <Link
        href="/documents"
        className="inline-flex items-center gap-1 rounded-control text-body app-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        ← 返回资料库
      </Link>

      <header className="mt-4">
        <h1 className="app-heading">模型配置</h1>
        <p className="mt-1 text-body app-muted">
          选择服务商并保存 API 配置，替代手工编辑 <code className="rounded bg-slate-100 px-1">.env</code>。
          配置存储在本机 <code className="rounded bg-slate-100 px-1">data/learnbase.db</code>，读取顺序为「数据库 → .env → 报错」。
        </p>
      </header>

      <div className="mt-6">
        <SettingsForm presets={PROVIDER_PRESETS} initial={initial} />
      </div>

      <MineruSettingsForm initial={mineru} />

      <SearchSettingsForm initial={search} />

      <ReviewSettingsForm initialDueLimit={reviewLimits.due} initialNewLimit={reviewLimits.new} />

      <section className="app-card app-card-pad mt-6" aria-labelledby="export-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="export-heading" className="app-subheading">
              数据导出
            </h2>
            <p className="mt-1 text-body app-muted">
              导出学习数据全量 JSON 备份（文档元数据、原文、知识点、习题、闪卡、错题与复习状态）。
              不包含 API Key、MinerU Token 与原文件二进制。
            </p>
          </div>
          <a
            href="/api/export/backup"
            download
            className="inline-flex h-10 items-center rounded-control border border-line-strong bg-surface px-5 text-body text-muted hover:bg-canvas hover:text-ink"
          >
            下载 JSON 备份
          </a>
        </div>
      </section>

      <BackupRestoreForm initialSnapshotCount={snapshotCount} />

      <section className="app-card app-card-pad mt-6" aria-labelledby="security-heading">
        <h2 id="security-heading" className="app-subheading">
          存储与安全
        </h2>
        <ul className="mt-3 space-y-2 text-body leading-6 app-muted">
          <li>· API Key 明文保存在本机 SQLite（gitignore 覆盖 data/），界面与 API 只返回掩码。</li>
          <li>· Key 只会发送到你填写的 Base URL，不接入任何统计或遥测。</li>
          <li>· 测试连接固定发送合成文本 “ping”，不会发送你导入的学习资料。</li>
          <li>· 使用 http 明文地址时，Key 可能被同一网络截获，仅建议本地 Ollama 使用。</li>
        </ul>
      </section>
    </main>
  );
}
