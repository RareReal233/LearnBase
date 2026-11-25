import type { Metadata } from 'next';
import Link from 'next/link';
import { UploadForm } from '@/components/upload-form';
import { listDocuments } from '@/lib/documents';
import { formatBytes, formatDateTime } from '@/lib/format';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '资料库',
};

export default function DocumentsPage() {
  const documents = listDocuments();

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">资料库</h1>
          <p className="mt-1 text-sm text-slate-600">
            导入的学习资料会集中保存在这里，并保留原文位置依据。
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600">
          共 {documents.length} 份文档
        </span>
      </div>

      <div className="mt-6">
        <UploadForm />
      </div>

      <section className="mt-8" aria-labelledby="list-heading">
        <h2 id="list-heading" className="text-base font-semibold">
          文档列表
        </h2>

        {documents.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">还没有任何资料</p>
            <p className="mt-1 text-sm text-slate-500">
              上传一个 PDF、Markdown、TXT 或 DOCX 文件，即可在列表中看到它。
            </p>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs tracking-wide text-slate-500 uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    文件名
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    大小
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    段落数
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    导入时间
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50">
                    <td className="max-w-[280px] px-4 py-3">
                      <span className="block truncate font-medium text-slate-900" title={doc.filename}>
                        {doc.filename}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatBytes(doc.size)}</td>
                    <td className="px-4 py-3 text-slate-600">{doc.passageCount}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(doc.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/documents/${doc.id}`}
                        className="rounded-md text-sm font-medium text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        查看详情
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
