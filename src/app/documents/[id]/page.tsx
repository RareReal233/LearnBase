import fs from 'node:fs';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDocumentDetail, listDocuments } from '@/lib/documents';
import { listKnowledgePoints } from '@/lib/extract/knowledge';
import { resolveStoredPath } from '@/lib/files';
import { formatBytes, formatDateTime } from '@/lib/format';
import { getPdfPageCount } from '@/lib/mineru/ingest';
import { getPublicMineruSettings } from '@/lib/mineru/settings';
import { buildDocumentPreview } from '@/lib/preview';
import { listQuestions } from '@/lib/questions/repository';
import { DocumentSwitcher } from '@/components/document-switcher';
import { LatexText } from '@/components/latex-text';
import { ExtractPanel } from './extract-panel';
import { MineruPanel } from './mineru-panel';
import { PagedReader } from './paged-reader';
import { PassageReader } from './passage-reader';
import { QuestionsPanel } from './questions-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '文档详情',
};

export default async function DocumentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ focus?: string | string[] }>;
}) {
  const { id } = await params;
  const { focus } = await searchParams;
  const focusValue = Array.isArray(focus) ? focus[0] : focus;
  const documentId = Number.parseInt(id, 10);

  if (!Number.isInteger(documentId) || documentId <= 0) {
    notFound();
  }

  const detail = getDocumentDetail(documentId);
  if (!detail) {
    notFound();
  }

  const { document, passages } = detail;
  const knowledgePoints = listKnowledgePoints(documentId);
  const questions = listQuestions(documentId);
  const publishedCount = knowledgePoints.filter((point) => point.status === 'published').length;
  const preview = await buildDocumentPreview(detail);

  const isPdf = document.filename.toLowerCase().endsWith('.pdf');
  let pdfPageCount: number | null = null;
  if (isPdf && document.filePath) {
    const storedPath = resolveStoredPath(document.filePath);
    if (storedPath && fs.existsSync(storedPath)) {
      try {
        pdfPageCount = await getPdfPageCount(fs.readFileSync(storedPath));
      } catch {
        pdfPageCount = null;
      }
    }
  }

  const isScannedPdf = document.status === 'original_only' && isPdf;
  const scannedPageCount = isScannedPdf ? pdfPageCount : null;
  const mineru = getPublicMineruSettings();
  const switchableDocuments = listDocuments().map((item) => ({
    id: item.id,
    filename: item.filename,
    status: item.status,
  }));

  return (
    <main className="app-page">
      <Link
        href="/documents"
        className="inline-flex items-center gap-1 rounded-control text-body app-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        ← 返回资料库
      </Link>

      <header className="mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="app-heading break-all">{document.filename}</h1>
          {document.status === 'original_only' ? (
            <span className="rounded border border-warning-line bg-warning-surface px-2 py-0.5 text-meta text-warning">
              仅原文
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-body app-muted">
          {formatBytes(document.size)} · {formatDateTime(document.createdAt)} · {document.mime}
        </p>
      </header>

      <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="文档概况">
        <div className="app-card app-card-pad">
          <p className="text-meta font-medium tracking-wide app-subtle uppercase">已抽取段落</p>
          <p className="mt-2 text-metric font-semibold tabular-nums">{document.passageCount}</p>
        </div>
        <div className="app-card app-card-pad">
          <p className="text-meta font-medium tracking-wide app-subtle uppercase">原文位置依据</p>
          <p className="mt-2 text-body leading-6 app-muted">
            {passages.length > 0
              ? passages.slice(0, 3).map((passage) => passage.location).join('、')
              : '暂无可展示的位置信息'}
            {passages.length > 3 ? ` 等 ${passages.length} 处` : ''}
          </p>
        </div>
      </section>

      {isScannedPdf ? (
        <section className="mt-6">
          <MineruPanel
            documentId={document.id}
            enabled={mineru.enabled}
            hasToken={mineru.hasToken}
            fileSize={document.size}
            pageCount={scannedPageCount}
          />
        </section>
      ) : null}

      <section className="app-card app-card-pad mt-6" aria-labelledby="preview-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="preview-heading" className="app-subheading">
            原文
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {document.status === 'original_only' ? (
              <span className="rounded border border-warning-line bg-warning-surface px-2 py-0.5 text-meta text-warning">
                未提取到文本，仅保留原文
              </span>
            ) : null}
            <DocumentSwitcher documents={switchableDocuments} currentDocumentId={document.id} />
          </div>
        </div>

        <div className="mt-3">
          {preview.type === 'pdf' ? (
            <iframe
              title="PDF 原文"
              src={preview.url}
              className="h-[640px] w-full rounded-control border border-line bg-canvas"
            />
          ) : null}

          {preview.type === 'text' ? (
            <pre className="max-h-[640px] overflow-auto whitespace-pre-wrap rounded-control border border-line bg-canvas p-4 text-body leading-6 text-ink">
              {preview.text}
            </pre>
          ) : null}

          {preview.type === 'html' ? (
            <div
              className="max-h-[640px] overflow-auto rounded-control border border-line bg-surface p-4 text-body leading-6 text-ink"
              dangerouslySetInnerHTML={{ __html: preview.html }}
            />
          ) : null}

          {preview.type === 'slides' ? (
            <div className="space-y-4">
              {preview.slides.map((slide) => (
                <section key={slide.slide} className="rounded-control border border-line bg-canvas p-4">
                  <h3 className="text-meta app-subtle">slide {slide.slide}</h3>
                  <div className="mt-1 whitespace-pre-wrap text-body leading-6 text-ink">
                    <LatexText text={slide.text} />
                  </div>
                </section>
              ))}
            </div>
          ) : null}

          {preview.type === 'pages' ? (
            <PagedReader
              documentId={document.id}
              originalUrl={`/api/documents/${document.id}/file`}
              pages={preview.pages}
              totalPages={
                pdfPageCount ??
                Math.max(1, ...preview.pages.map((page) => page.page))
              }
              passages={passages.map((passage) => ({
                ordinal: passage.ordinal,
                location: passage.location,
              }))}
              focus={focusValue}
            />
          ) : null}

          {preview.type === 'none' ? <p className="text-body app-subtle">{preview.reason}</p> : null}
        </div>
      </section>

      {passages.length > 0 && preview.type !== 'pages' ? (
        <div className="mt-6">
          <PassageReader
            passages={passages.map((passage) => ({
              ordinal: passage.ordinal,
              content: passage.content,
              location: passage.location,
            }))}
            focus={focusValue}
          />
        </div>
      ) : null}

      <section className="mt-6 grid gap-3 sm:grid-cols-2" aria-label="知识点与习题入口">
        <Link
          href="/knowledge"
          className="app-card app-card-pad block transition-colors hover:border-line-strong hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <p className="text-meta font-medium tracking-wide app-subtle uppercase">知识点</p>
          <p className="mt-2 text-body font-medium text-ink">知识点库</p>
          <p className="mt-1 text-meta app-subtle">
            共 {knowledgePoints.length} 条 · 审核、编辑与发布
          </p>
        </Link>

        <Link
          href={`/questions?document=${document.id}`}
          className="app-card app-card-pad block transition-colors hover:border-line-strong hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <p className="text-meta font-medium tracking-wide app-subtle uppercase">习题</p>
          <p className="mt-2 text-body font-medium text-ink">习题库</p>
          <p className="mt-1 text-meta app-subtle">
            共 {questions.length} 条 · 按文档与题型筛选，可进入答题
          </p>
        </Link>
      </section>

      <section className="mt-6">
        <ExtractPanel documentId={document.id} passageCount={document.passageCount} />
      </section>

      <section className="mt-8">
        <QuestionsPanel
          documentId={document.id}
          publishedCount={publishedCount}
          questions={questions}
          showList={false}
        />
      </section>
    </main>
  );
}
