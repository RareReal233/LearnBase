'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

const ACCEPTED_TYPES = '.pdf,.md,.txt,.docx,.pptx';

export function UploadForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = inputRef.current?.files?.[0];

    if (!file) {
      setNotice(null);
      setError('请先选择要导入的文件。');
      return;
    }

    setPending(true);
    setError(null);
    setNotice(null);

    const body = new FormData();
    body.append('file', file);

    try {
      const response = await fetch('/api/documents', { method: 'POST', body });
      const data = (await response.json().catch(() => null)) as
        | { filename?: string; passageCount?: number; status?: string; error?: string }
        | null;

      if (!response.ok) {
        setError(data?.error ?? `导入失败（HTTP ${response.status}）。`);
        return;
      }

      const noticeText =
        data?.status === 'original_only'
          ? `已导入「${data?.filename ?? file.name}」，未提取到文本，仅保留原文。`
          : `已导入「${data?.filename ?? file.name}」，解析出 ${data?.passageCount ?? 0} 个段落。`;
      setNotice(noticeText);
      if (inputRef.current) inputRef.current.value = '';
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行后重试。');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="app-card app-card-pad" aria-labelledby="upload-heading">
      <h2 id="upload-heading" className="app-subheading">
        导入资料
      </h2>
      <p className="mt-1 text-body app-muted">
        支持 PDF、Markdown、TXT、DOCX 与 PPTX；扫描版 PDF 会保留原文但不做 OCR，文件全部保存在本机。
      </p>

      <form className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={handleSubmit}>
        <div className="min-w-0 flex-1">
          <label htmlFor="document-file" className="block text-body font-medium text-muted">
            选择文件
          </label>
          <input
            ref={inputRef}
            id="document-file"
            name="file"
            type="file"
            accept={ACCEPTED_TYPES}
            className="mt-1 block w-full cursor-pointer rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink file:mr-3 file:rounded file:border-0 file:bg-canvas file:px-3 file:py-1.5 file:text-body file:font-medium file:text-muted hover:file:bg-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center justify-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast transition-colors hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? '解析中…' : '导入并解析'}
        </button>
      </form>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-body text-red-800">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-body text-emerald-800">
            {notice}
          </p>
        ) : null}
      </div>
    </section>
  );
}
