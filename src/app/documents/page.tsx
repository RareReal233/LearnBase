import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Badge, type BadgeTone } from '@/components/badge';
import { DeleteDocumentButton } from '@/components/delete-document-button';
import { UploadForm } from '@/components/upload-form';
import { listDocuments } from '@/lib/documents';
import { formatBytes, formatDateTime } from '@/lib/format';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '资料库',
};

const FORMAT_TONES: Record<string, BadgeTone> = {
  PDF: 'red',
  DOCX: 'blue',
  PPTX: 'orange',
  MD: 'emerald',
  TXT: 'neutral',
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
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="app-heading">资料库</h1>
          <p className="mt-1 text-body app-muted">导入的学习资料会集中保存在这里，并保留原文位置依据。</p>
        </div>
        <Badge tone="neutral">共 {documents.length} 份文档</Badge>
      </header>

      <div id="upload" className="mt-4 scroll-mt-6">
        <UploadForm />
      </div>

      <section className="mt-4" aria-labelledby="list-heading">
        <h2 id="list-heading" className="app-subheading">
          文档列表
        </h2>

        {documents.length === 0 ? (
          <div className="mt-4 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
            <p className="text-body font-medium text-ink">还没有任何资料</p>
            <p className="mt-1 text-body app-subtle">
              上传一个 PDF、Markdown、TXT、DOCX 或 PPTX 文件，即可在列表中看到它。
            </p>
            <a href="#upload" className="app-btn app-btn-primary control-lg mt-4">
              导入资料
            </a>
          </div>
        ) : (
          <div className="app-card mt-4">
            <table className="w-full table-fixed text-left text-body">
              <thead className="border-b border-line bg-canvas text-meta uppercase tracking-wide app-subtle">
                <tr>
                  <th scope="col" className="w-[38%] px-4 py-2 font-medium">
                    文件
                  </th>
                  <th scope="col" className="w-[10%] px-4 py-2 font-medium">
                    大小
                  </th>
                  <th scope="col" className="w-[14%] px-4 py-2 font-medium">
                    解析状态
                  </th>
                  <th scope="col" className="w-[18%] px-4 py-2 font-medium">
                    导入时间
                  </th>
                  <th scope="col" className="w-[20%] px-4 py-2 text-right font-medium">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {documents.map((doc) => {
                  const badge = formatBadge(doc.filename);
                  const tone = FORMAT_TONES[badge] ?? 'neutral';

                  return (
                    <tr
                      key={doc.id}
                      className="cursor-pointer border-b border-line transition-colors hover:bg-canvas"
                    >
                      <td className="px-4 py-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Badge tone={tone} className="shrink-0 font-semibold">
                            {badge}
                          </Badge>
                          <AppLink
                            href={`/documents/${doc.id}`}
                            className="block min-w-0 truncate font-medium"
                            title={doc.filename}
                          >
                            {doc.filename}
                          </AppLink>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 app-muted">
                        {formatBytes(doc.size)}
                      </td>
                      <td className="px-4 py-2">
                        {doc.status === 'original_only' ? (
                          <Badge tone="warning">仅原文</Badge>
                        ) : (
                          <span className="whitespace-nowrap text-body app-muted">
                            已解析 {doc.passageCount} 段
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 app-muted">
                        {formatDateTime(doc.createdAt)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                          <AppLink
                            href={`/documents/${doc.id}`}
                            className="text-body font-medium"
                          >
                            查看详情
                          </AppLink>
                          <DeleteDocumentButton
                            documentId={doc.id}
                            filename={doc.filename}
                          />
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
