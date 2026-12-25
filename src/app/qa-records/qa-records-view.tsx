import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/badge';
import { LatexText } from '@/components/latex-text';
import type { QaRecord, QaRecordDocument } from '@/lib/questions/qa-records';
import { QUESTION_TYPE_LABELS, type QuestionType } from '@/lib/questions/types';

type Props = {
  records: QaRecord[];
  documents: QaRecordDocument[];
  selectedDocumentId?: number;
};

function typeLabel(type: QaRecord['questionType']): string {
  return QUESTION_TYPE_LABELS[type as QuestionType] ?? String(type);
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN');
}

function recordHref(record: QaRecord): string {
  return record.source === 'practice'
    ? `/documents/${record.documentId}/practice?questionId=${record.questionId}`
    : `/review?mode=quiz&questionId=${record.questionId}`;
}

export function QaRecordsView({ records, documents, selectedDocumentId }: Props) {
  const selectedDocument =
    selectedDocumentId !== undefined
      ? documents.find((document) => document.id === selectedDocumentId)
      : undefined;
  const selectedName =
    selectedDocument?.name ?? (selectedDocumentId !== undefined ? `资料 #${selectedDocumentId}` : '');

  return (
    <div>
      <form method="get" action="/qa-records" className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-meta app-subtle">按资料筛选</span>
          <select
            name="documentId"
            defaultValue={selectedDocumentId !== undefined ? String(selectedDocumentId) : ''}
            className="control-md mt-1 block min-w-56 rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
          >
            <option value="">全部资料</option>
            {documents.map((document) => (
              <option key={document.id} value={String(document.id)}>
                {document.name}（{document.count} 条）
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="app-btn app-btn-secondary control-md">
          筛选
        </button>
        {selectedDocumentId !== undefined ? (
          <AppLink href="/qa-records" className="text-body">
            清除筛选
          </AppLink>
        ) : null}
      </form>

      {selectedDocumentId !== undefined ? (
        <p className="mt-2 text-body app-muted">
          按资料筛选：{selectedName}
          {' · '}
          <AppLink href="/qa-records">清除筛选</AppLink>
        </p>
      ) : null}

      {records.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">
            还没有答疑记录，去刷题或提问式复习里试试点「没看懂？问 AI」。
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <AppLink href="/documents" className="app-btn app-btn-primary control-md">
              去资料库刷题
            </AppLink>
            <AppLink href="/review?mode=quiz" className="app-btn app-btn-secondary control-md">
              去做提问式复习
            </AppLink>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-4 text-meta app-subtle">共 {records.length} 条答疑记录（按时间倒序）</p>
          <ul className="mt-2 space-y-3">
            {records.map((record) => (
              <li key={record.id} className="app-card app-card-pad">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={record.source === 'quiz' ? 'accent' : 'brand'}>
                      {record.source === 'quiz' ? '提问式复习' : '刷题'}
                    </Badge>
                    <Badge tone={record.kind === 'ask' ? 'warning' : 'neutral'}>
                      {record.kind === 'ask' ? '没看懂问 AI' : 'AI 讲解'}
                    </Badge>
                    <span className="text-meta app-subtle">{formatTime(record.createdAt)}</span>
                  </div>
                  <AppLink href={recordHref(record)} className="app-btn app-btn-secondary control-sm">
                    跳回原题
                  </AppLink>
                </div>

                <p className="mt-2 text-meta app-muted">
                  #{record.questionId} · {typeLabel(record.questionType)} · {record.documentName} ·{' '}
                  {record.questionLocation}
                </p>
                <p className="mt-1 text-body font-medium text-ink">
                  <LatexText text={record.questionStem} />
                </p>

                {record.kind === 'ask' ? (
                  <p className="mt-2 rounded-control border border-line bg-canvas px-3 py-2 text-body text-ink">
                    <span className="font-medium">哪里没懂：</span>
                    {record.confusion?.trim() ? record.confusion : '（未填写具体疑问，整体讲解）'}
                  </p>
                ) : null}

                <div className="mt-2 rounded-control border border-accent-line bg-accent-surface px-3 py-2 text-body leading-6 text-ink">
                  <p className="text-meta font-medium text-accent">
                    {record.kind === 'ask' ? 'AI 解答' : 'AI 讲解'}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">
                    <LatexText text={record.answer} />
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
