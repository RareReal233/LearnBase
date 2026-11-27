import type { Metadata } from 'next';
import Link from 'next/link';
import { DeleteDocumentButton } from '@/components/delete-document-button';
import { UploadForm } from '@/components/upload-form';
import { listDocuments } from '@/lib/documents';
import { formatBytes, formatDateTime } from '@/lib/format';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '资料库',
};

const FORMAT_STYLES: Record<string, string> = {
  PDF: 'border-red-200 bg-red-50 text-red-700',
  DOCX: 'border-blue-200 bg-blue-50 text-blue-700',
  PPTX: 'border-orange-200 bg-orange-50 text-orange-700',
  MD: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  TXT: 'border-slate-200 bg-slate-50 text-slate-600',
};

/** 由扩展名得到列表徽标文案（PDF / DOCX / PPTX / MD / TXT）。 */
function formatBadge(filename: string): string {
  const extension = filename.toLowerCase().split('.').pop() ?? '';
  if (extension === 'pdf') return 'PDF';
  if (extension === 'docx') return 'DOCX';
  if (extension === 'pptx') return 'PPTX';
  if (extension === 'md' || extension === 'markdown') return 'MD';
  if (extension === 'txt') return 'TXT';
  return extension.toUpperCase() || 'FILE';
}

export default function DocumentsPage() {
  const documents = listDocuments();

  return (
    <main className="app-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="app-heading">资料库</h1>
          <p className="mt-1 text-body app-muted">导入的学习资料会集中保存在这里，并保留原文位置依据。</p>
        </div>
        <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
          共 {documents.length} 份文档
        </span>
      </div>

      <div id="upload" className="mt-6 scroll-mt-6">
        <UploadForm />
      </div>

      <section className="mt-8" aria-labelledby="list-heading">
        <h2 id="list-heading" className="app-subheading">
          文档列表
        </h2>

        {documents.length === 0 ? (
          <div className="mt-3 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
            <p className="text-body font-medium text-ink">还没有任何资料</p>
            <p className="mt-1 text-body app-subtle">
              上传一个 PDF、Markdown、TXT、DOCX 或 PPTX 文件，即可在列表中看到它。
            </p>
            <a
              href="#upload"
              className="mt-4 inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              导入资料
            </a>
          </div>
        ) : (
          <div className="app-card mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-body">
              <thead className="border-b border-line bg-canvas text-meta tracking-wide app-subtle uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    文件
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    大小
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    解析状态
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    导入时间
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {documents.map((doc) => {
                  const badge = formatBadge(doc.filename);
                  const badgeStyle = FORMAT_STYLES[badge] ?? FORMAT_STYLES.TXT;

                  return (
                    <tr key={doc.id} className="transition-colors hover:bg-canvas">
                      <td className="max-w-[320px] px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className={`shrink-0 rounded border px-1.5 py-0.5 text-meta font-semibold ${badgeStyle}`}>
                            {badge}
                          </span>
                          <Link
                            href={`/documents/${doc.id}`}
                            className="block truncate font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                            title={doc.filename}
                          >
                            {doc.filename}
                          </Link>
                        </div>
                      </td>
                      <td className="px-4 py-3 app-muted">{formatBytes(doc.size)}</td>
                      <td className="px-4 py-3">
                        {doc.status === 'original_only' ? (
                          <span className="rounded border border-warning-line bg-warning-surface px-1.5 py-0.5 text-meta text-warning">
                            仅原文
                          </span>
                        ) : (
                          <span className="text-body app-muted">已解析 {doc.passageCount} 段</span>
                        )}
                      </td>
                      <td className="px-4 py-3 app-muted">{formatDateTime(doc.createdAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-3">
                          <Link
                            href={`/documents/${doc.id}`}
                            className="rounded-control text-body font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          >
                            查看详情
                          </Link>
                          <DeleteDocumentButton documentId={doc.id} filename={doc.filename} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
