'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { BackupPreview, MergeSummary } from '@/lib/export/restore';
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

type RestoreMode = 'replace' | 'merge';

type Props = {
  initialSnapshotCount: number;
};

type RestoreResponse = {
  ok?: boolean;
  counts?: BackupCounts;
  summary?: MergeSummary;
  snapshotPath?: string | null;
  error?: string;
};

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

export function BackupRestoreForm({ initialSnapshotCount }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<RestoreMode>('replace');
  const [snapshotCount, setSnapshotCount] = useState(initialSnapshotCount);
  const [cleaning, setCleaning] = useState(false);
  const [fileName, setFileName] = useState('');
  const [backup, setBackup] = useState<unknown>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function requestPreview(parsed: unknown, nextMode: RestoreMode) {
    setPending(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch('/api/import/backup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ backup: parsed, dryRun: true, mode: nextMode }),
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

    await requestPreview(parsed, mode);
  }

  function handleModeChange(nextMode: RestoreMode) {
    if (nextMode === mode) return;
    setMode(nextMode);
    setConfirmed(false);
    setNotice(null);
    if (backup) void requestPreview(backup, nextMode);
  }

  async function handleCleanupSnapshots() {
    setCleaning(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch('/api/import/snapshots', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ keep: 10 }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; removed?: number; remaining?: number; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `清理失败（HTTP ${response.status}）。`);
        return;
      }

      setSnapshotCount(data.remaining ?? 0);
      setNotice(`已清理 ${data.removed ?? 0} 份旧快照，保留最近 ${data.remaining ?? 0} 份。`);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setCleaning(false);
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
        body: JSON.stringify({ backup, confirm: mode }),
      });
      const data = (await response.json().catch(() => null)) as RestoreResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `操作失败（HTTP ${response.status}）。`);
        return;
      }

      if (mode === 'merge') {
        const summary = data.summary;
        setNotice(
          summary
            ? `合并完成：新增资料 ${summary.documentsAdded} 份，复用已有 ${summary.documentsMatched} 份，跳过重复 ${summary.documentsSkipped} 份；新增习题 ${summary.questionsAdded}、闪卡 ${summary.flashcardsAdded}、复习日志 ${summary.reviewLogsAdded}。`
            : '合并完成。',
        );
      } else {
        const count = data.counts?.documents ?? 0;
        const snapshot = data.snapshotPath ? `；恢复前快照：${data.snapshotPath}` : '';
        setNotice(`恢复完成：已重建 ${count} 份资料及关联学习数据${snapshot}。`);
      }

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
          数据恢复
        </h2>
        <p className="mt-1 text-body app-muted">
          选择之前导出的 JSON 备份，先校验预览，再执行覆盖恢复或合并追加。两种模式都会保留本机 API
          Key 与 MinerU Token；备份不包含原文件二进制。
        </p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={mode === 'replace'}
          onClick={() => handleModeChange('replace')}
          className={`inline-flex h-9 items-center rounded-control border px-4 text-body ${
            mode === 'replace'
              ? 'border-danger-line bg-danger-surface text-danger'
              : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
          }`}
        >
          覆盖恢复
        </button>
        <button
          type="button"
          aria-pressed={mode === 'merge'}
          onClick={() => handleModeChange('merge')}
          className={`inline-flex h-9 items-center rounded-control border px-4 text-body ${
            mode === 'merge'
              ? 'border-brand bg-brand text-brand-contrast'
              : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
          }`}
        >
          合并追加
        </button>
      </div>
      <p className="mt-2 text-meta app-subtle">
        {mode === 'replace'
          ? '覆盖恢复会清空当前学习数据，并在恢复前自动写入一份快照到 data/backups/。'
          : '合并追加会复用同名同大小资料，并按标题/题干等自然键补充其中缺失的知识点、习题与闪卡。'}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-meta app-subtle">
        <span>恢复前快照：{snapshotCount} 份（自动仅保留最近 10 份）</span>
        <button
          type="button"
          onClick={() => void handleCleanupSnapshots()}
          disabled={cleaning || snapshotCount === 0}
          className="inline-flex h-8 items-center rounded-control border border-line-strong bg-surface px-3 text-meta text-muted hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          {cleaning ? '清理中…' : '清理旧快照'}
        </button>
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

          {preview.mode === 'merge' && preview.merge ? (
            <div className="rounded-control border border-brand bg-brand/5 px-3 py-2 text-body text-ink">
              <p className="font-medium">合并计划</p>
              <p className="mt-1 text-meta app-muted">
                新增资料 {preview.merge.documentsAdded} 份 · 复用已有 {preview.merge.documentsMatched} 份 ·
                跳过重复 {preview.merge.documentsSkipped} 份；知识点{' '}
                {preview.merge.knowledgePointsAdded} · 习题 {preview.merge.questionsAdded} · 闪卡{' '}
                {preview.merge.flashcardsAdded}（记忆闪卡跳过 {preview.merge.memoryFlashcardsSkipped}）·
                作答 {preview.merge.attemptsAdded} · 错题 {preview.merge.wrongAnswersAdded} · 复习日志{' '}
                {preview.merge.reviewLogsAdded}
              </p>
              {preview.merge.documents.length > 0 ? (
                <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-meta app-muted">
                  {preview.merge.documents.slice(0, 30).map((document, index) => (
                    <li
                      key={`${document.filename}-${index}`}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="truncate" title={document.filename}>
                        {document.filename}
                      </span>
                      <span className="shrink-0">
                        {document.action === 'add'
                          ? '新增'
                          : document.action === 'merge'
                            ? '复用'
                            : '跳过'}
                        {document.action === 'skip'
                          ? ''
                          : ` · 知识点 ${document.knowledgePointsAdded} · 题 ${document.questionsAdded} · 卡片 ${document.flashcardsAdded}`}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {preview.merge.documents.length > 30 ? (
                <p className="mt-1 text-meta app-subtle">仅显示前 30 份资料。</p>
              ) : null}
            </div>
          ) : null}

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
            {mode === 'replace'
              ? '我确认覆盖当前学习数据，并了解原文件二进制不在备份中。'
              : '我确认按上述计划合并追加，已有资料不会被修改或删除。'}
          </label>

          <button
            type="button"
            disabled={!confirmed || pending}
            onClick={() => void handleRestore()}
            className={`inline-flex h-10 items-center rounded-control border px-5 text-body font-medium disabled:cursor-not-allowed disabled:opacity-60 ${
              mode === 'replace'
                ? 'border-danger-line text-danger hover:bg-danger-surface'
                : 'border-brand text-brand hover:bg-brand/5'
            }`}
          >
            {pending ? '处理中…' : mode === 'replace' ? '覆盖恢复' : '合并追加'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
