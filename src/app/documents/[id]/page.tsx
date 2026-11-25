import fs from 'node:fs';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDocumentDetail } from '@/lib/documents';
import { listKnowledgePoints } from '@/lib/extract/knowledge';
import { resolveStoredPath } from '@/lib/files';
import { formatBytes, formatDateTime } from '@/lib/format';
import { getPdfPageCount } from '@/lib/mineru/ingest';
import { getPublicMineruSettings } from '@/lib/mineru/settings';
import { buildDocumentPreview } from '@/lib/preview';
import { listQuestions } from '@/lib/questions/repository';
import { ExtractPanel } from './extract-panel';
import { KnowledgePanel } from './knowledge-panel';
import { MineruPanel } from './mineru-panel';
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

  const isScannedPdf =
    document.status === 'original_only' && document.filename.toLowerCase().endsWith('.pdf');
  let scannedPageCount: number | null = null;
  if (isScannedPdf && document.filePath) {
    const absolute = resolveStoredPath(document.filePath);
    if (absolute && fs.existsSync(absolute)) {
      try {
        scannedPageCount = await getPdfPageCount(fs.readFileSync(absolute));
      } catch {
        scannedPageCount = null;
      }
    }
  }
  const mineru = getPublicMineruSettings();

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
          {document.status === 'original_only' ? (
            <span className="rounded border border-warning-line bg-warning-surface px-2 py-0.5 text-meta text-warning">
              未提取到文本，仅保留原文
            </span>
          ) : null}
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
              {preview.slides.map((slide) => {
                const hasLayout =
                  slide.width > 0 &&
                  slide.height > 0 &&
                  slide.images.length > 0 &&
                  slide.images.every((image) => image.bbox !== null);

                return (
                  <figure key={slide.slide} className="rounded-control border border-line bg-canvas p-3">
                    <figcaption className="text-meta app-subtle">slide {slide.slide}</figcaption>

                    {hasLayout ? (
                      <div
                        className="relative mt-2 w-full overflow-hidden rounded border border-line bg-surface"
                        style={{ aspectRatio: `${slide.width} / ${slide.height}` }}
                      >
                        {slide.images.map((image) => {
                          const bbox = image.bbox!;
                          return (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={image.name}
                              src={image.url}
                              alt={`slide ${slide.slide} 图片`}
                              className="absolute object-contain"
                              style={{
                                left: `${(bbox.x / slide.width) * 100}%`,
                                top: `${(bbox.y / slide.height) * 100}%`,
                                width: `${(bbox.cx / slide.width) * 100}%`,
                                height: `${(bbox.cy / slide.height) * 100}%`,
                              }}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      slide.images.map((image) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={image.name}
                          src={image.url}
                          alt={`slide ${slide.slide} 图片`}
                          className="mt-2 w-full rounded"
                        />
                      ))
                    )}

                    {slide.text ? (
                      <pre className="mt-2 whitespace-pre-wrap text-body leading-6 app-muted">{slide.text}</pre>
                    ) : null}
                  </figure>
                );
              })}
            </div>
          ) : null}

          {preview.type === 'pages' ? (
            <div className="space-y-4">
              {preview.pages.map((page) => {
                const hasLayout =
                  page.width > 0 &&
                  page.height > 0 &&
                  page.images.length > 0 &&
                  page.images.every((image) => image.bbox !== null);

                return (
                  <figure key={page.slide} className="rounded-control border border-line bg-canvas p-3">
                    <figcaption className="text-meta app-subtle">第 {page.slide} 页</figcaption>

                    {hasLayout ? (
                      <div
                        className="relative mt-2 w-full overflow-hidden rounded border border-line bg-surface"
                        style={{ aspectRatio: `${page.width} / ${page.height}` }}
                      >
                        {page.images.map((image) => {
                          const bbox = image.bbox!;
                          return (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={image.name}
                              src={image.url}
                              alt={`第 ${page.slide} 页插图`}
                              className="absolute object-contain"
                              style={{
                                left: `${(bbox.x / page.width) * 100}%`,
                                top: `${(bbox.y / page.height) * 100}%`,
                                width: `${(bbox.cx / page.width) * 100}%`,
                                height: `${(bbox.cy / page.height) * 100}%`,
                              }}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      page.images.map((image) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={image.name}
                          src={image.url}
                          alt={`第 ${page.slide} 页插图`}
                          className="mt-2 w-full rounded"
                        />
                      ))
                    )}

                    {page.text ? (
                      <pre className="mt-2 whitespace-pre-wrap text-body leading-6 app-muted">{page.text}</pre>
                    ) : null}
                  </figure>
                );
              })}
            </div>
          ) : null}

          {preview.type === 'none' ? <p className="text-body app-subtle">{preview.reason}</p> : null}
        </div>
      </section>

      {passages.length > 0 ? (
        <div className="mt-6">
          <PassageReader
            passages={passages.map((passage) => ({
              ordinal: passage.ordinal,
              content: passage.content,
              location: passage.location,
            }))}
            focus={Array.isArray(focus) ? focus[0] : focus}
          />
        </div>
      ) : null}

      <section className="mt-6">
        <ExtractPanel documentId={document.id} passageCount={document.passageCount} />
      </section>

      <section className="mt-8">
        <KnowledgePanel documentId={document.id} points={knowledgePoints} />
      </section>

      <section className="mt-8">
        <QuestionsPanel
          documentId={document.id}
          publishedCount={publishedCount}
          questions={questions}
        />
      </section>
    </main>
  );
}
