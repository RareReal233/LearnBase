import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDocumentDetail } from '@/lib/documents';
import { formatBytes, formatDateTime } from '@/lib/format';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '文档详情',
};

export default async function DocumentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const documentId = Number.parseInt(id, 10);

  if (!Number.isInteger(documentId) || documentId <= 0) {
    notFound();
  }

  const detail = getDocumentDetail(documentId);
  if (!detail) {
    notFound();
  }

  const { document, passages } = detail;

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link
        href="/documents"
        className="inline-flex items-center gap-1 rounded-md text-sm text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        ← 返回资料库
      </Link>

      <header className="mt-4">
        <h1 className="break-all text-2xl font-semibold tracking-tight">{document.filename}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {formatBytes(document.size)} · {formatDateTime(document.createdAt)} · {document.mime}
        </p>
      </header>

      <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="文档概况">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">已抽取段落</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{document.passageCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">原文位置依据</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {passages.length > 0 ? passages.slice(0, 3).map((p) => p.location).join('、') : '暂无可展示的位置信息'}
            {passages.length > 3 ? ` 等 ${passages.length} 处` : ''}
          </p>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm" aria-labelledby="next-stage-heading">
        <h2 id="next-stage-heading" className="text-base font-semibold">
          下一步
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          原文已解析并落库。知识点抽取、习题生成与刷题等能力将在后续阶段接入，
          届时知识点会带上这里记录的位置依据，方便回看原文。
        </p>
      </section>
    </main>
  );
}
