import type { Metadata } from 'next';
import { listQaRecordDocuments, listQaRecords } from '@/lib/questions/qa-records';
import { QaRecordsView } from './qa-records-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '答疑记录',
};

export default async function QaRecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ documentId?: string }>;
}) {
  const { documentId: rawDocumentId } = await searchParams;
  const parsedDocumentId = rawDocumentId ? Number.parseInt(rawDocumentId, 10) : Number.NaN;
  const selectedDocumentId =
    Number.isInteger(parsedDocumentId) && parsedDocumentId > 0 ? parsedDocumentId : undefined;

  const records = listQaRecords({ documentId: selectedDocumentId });
  const documents = listQaRecordDocuments();

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">答疑记录</h1>
        <p className="mt-1 text-body app-muted">
          刷题与提问式复习中通过「AI 讲解」「没看懂？问 AI」生成的回答都会记录在这里。
        </p>
      </header>

      <QaRecordsView
        records={records}
        documents={documents}
        selectedDocumentId={selectedDocumentId}
      />
    </main>
  );
}
