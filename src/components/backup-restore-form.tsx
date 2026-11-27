'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { BackupPreview } from '@/lib/export/restore';
import type { BackupCounts } from '@/lib/export/types';

const COUNT_LABELS: Array<[keyof BackupCounts, string]> = [
  ['documents', '资料'],
  ['rawPassages', '原文段落'],
  ['knowledgePoints', '知识点'],
  ['questions', '习题'],
  ['flashcards', '闪卡'],
  ['attempts', '作答记录'],
  ['wrongAnswers', '错题'],
  ['reviewState', '复习状态'],
  ['reviewLogs', '复习日志'],
  ['documentAssets', '文档资源'],
];

const MAX_FILE_BYTES = 20 * 1024 * 1024;

function CountsTable({ counts, title }: { counts: BackupCounts; title: string }) {
  return (
    <div className="rounded-control border border-line bg-canvas px-3 py-2">
      <p className="text-meta font-medium text-ink">{title}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-meta">
        {COUNT_LABELS.map(([key, label]) => (
          <div key={key} className="flex items-center justify-between gap-2">
            <dt className="app-subtle">{label}</dt>
            <dd className="font-medium text-ink">{counts[key]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function BackupRestoreForm() {
  const router = useRouter();
  const [fileName, setFileName] = useState('');
  const [backup, setBackup] = useState<unknown>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setBackup(null);
    setPreview(null);
    setConfirmed(false);
    setError(null);
    setNotice(null);

    if (file.size > MAX_FILE_BYTES) {
      setError('备份文件超过 20MB 限制。');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError('文件不是合法的 JSON。');
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/import/backup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ backup: parsed, dryRun: true }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; preview?: BackupPreview; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.preview) {
        setError(data?.error ?? `校验失败（HTTP ${response.status}）。`);
        return;
      }

      setBackup(parsed);
      setPreview(data.preview);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setPending(false);
    }
  }

  async function handleRestore() {
    if (!backup || !preview || !confirmed) return;

    setPending(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch('/api/import/backup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ backup, confirm: 'replace' }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; counts?: BackupCounts; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `恢复失败（HTTP ${response.status}）。`);
        return;
      }

      const count = data.counts?.documents ?? 0;
      setNotice(`恢复完成：已重建 ${count} 份资料及关联学习数据。`);
      setBackup(null);
      setPreview(null);
      setConfirmed(false);
      setFileName('');
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="app-card app-card-pad mt-6" aria-labelledby="restore-heading">
      <div>
        <h2 id="restore-heading" className="app-subheading">
          数据恢复（覆盖导入）
        </h2>
        <p className="mt-1 text-body app-muted">
          选择之前导出的 JSON 备份，先校验预览，再确认覆盖恢复。恢复会清空当前学习数据，
          但保留本机 API Key 与 MinerU Token；不包含原文件二进制。
        </p>
      </div>

      <div className="mt-4">
        <label htmlFor="backup-file" className="block text-body font-medium text-ink">
          选择备份文件
        </label>
        <input
          id="backup-file"
          type="file"
          accept=".json,application/json"
          onChange={(event) => void handleFile(event)}
          disabled={pending}
          className="mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink file:mr-3 file:rounded-control file:border-0 file:bg-brand file:px-3 file:py-1.5 file:text-body file:font-medium file:text-brand-contrast"
        />
        {fileName ? <p className="mt-1 text-meta app-subtle">已选择：{fileName}</p> : null}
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
        {pending ? <p className="text-meta app-subtle">正在处理备份…</p> : null}
      </div>

      {preview ? (
        <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <CountsTable counts={preview.counts} title={`备份内容（v${preview.version}）`} />
            <CountsTable counts={preview.existing} title="当前数据" />
          </div>

          {preview.warnings.length > 0 ? (
            <ul className="space-y-1 rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning">
              {preview.warnings.map((warning) => (
                <li key={warning}>· {warning}</li>
              ))}
            </ul>
          ) : null}

          <label className="flex items-start gap-2 text-body text-ink">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-1"
            />
            我确认覆盖当前学习数据，并了解原文件二进制不在备份中。
          </label>

          <button
            type="button"
            disabled={!confirmed || pending}
            onClick={() => void handleRestore()}
            className="inline-flex h-10 items-center rounded-control border border-danger-line px-5 text-body font-medium text-danger hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? '恢复中…' : '覆盖恢复'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
