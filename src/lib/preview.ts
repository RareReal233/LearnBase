import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { listDocumentAssets } from './assets';
import { resolveStoredPath } from './files';
import type { DocumentDetail } from './documents';

/** 流式排版中的插图：只保留访问地址，bbox 不再参与渲染。 */
export type FlowImage = {
  name: string;
  url: string;
};

export type SlidePreview = {
  slide: number;
  text: string;
};

export type PagePreview = {
  page: number;
  text: string;
  images: FlowImage[];
};

export type DocumentPreview =
  | { type: 'pdf'; url: string }
  | { type: 'html'; html: string }
  | { type: 'text'; text: string }
  | { type: 'slides'; slides: SlidePreview[] }
  | { type: 'pages'; pages: PagePreview[] }
  | { type: 'none'; reason: string };

function assetUrl(documentId: number, filePath: string): string {
  const prefix = `${path.posix.join('data', 'files', String(documentId))}/`;
  const relative = filePath.startsWith(prefix) ? filePath.slice(prefix.length) : filePath;
  return `/api/documents/${documentId}/file?asset=${encodeURIComponent(relative)}`;
}

/** 兼容 `page 3`（MinerU 落库）与 `第 3 页`（PDF 解析落库）两种位置依据。 */
function parsePageNumber(location: string): number | null {
  const match = /^(?:page\s+(\d+)|第\s*(\d+)\s*页)$/i.exec(location.trim());
  if (!match) return null;
  const value = Number(match[1] ?? match[2]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * 为详情页构建原文预览：
 * PDF → 内嵌原文件；DOCX → mammoth 转 HTML；MD/TXT → 纯文本；
 * PPTX → 每页纯文字；MinerU 解析后的 PDF → 按页的流式文字 + 插图。
 */
export async function buildDocumentPreview(detail: DocumentDetail): Promise<DocumentPreview> {
  const { document, passages } = detail;

  if (!document.filePath) {
    return { type: 'none', reason: '该文档由旧版本导入，未保存原文件，暂无法查看原文。' };
  }

  const storedPath = resolveStoredPath(document.filePath);
  if (!storedPath || !fs.existsSync(storedPath)) {
    return { type: 'none', reason: '原始文件已丢失，无法查看原文。' };
  }

  const extension = path.extname(document.filename).toLowerCase();
  const fileUrl = `/api/documents/${document.id}/file`;

  if (extension === '.pdf') {
    // MinerU 云端解析后：文字与插图按页进入阅读流；否则退回内嵌原文件。
    const pageText = new Map<number, string>();
    for (const passage of passages) {
      const page = parsePageNumber(passage.location);
      if (page !== null) pageText.set(page, passage.content);
    }

    const imagesByPage = new Map<number, FlowImage[]>();
    const assetRows = listDocumentAssets(document.id)
      .slice()
      .sort((a, b) => (a.bbox?.y ?? 0) - (b.bbox?.y ?? 0) || (a.bbox?.x ?? 0) - (b.bbox?.x ?? 0));

    for (const row of assetRows) {
      const images = imagesByPage.get(row.slide) ?? [];
      images.push({ name: row.name, url: assetUrl(document.id, row.filePath) });
      imagesByPage.set(row.slide, images);
    }

    const pageNumbers = new Set<number>([...pageText.keys(), ...imagesByPage.keys()]);
    const pages = [...pageNumbers]
      .sort((a, b) => a - b)
      .map((page) => ({
        page,
        text: pageText.get(page) ?? '',
        images: imagesByPage.get(page) ?? [],
      }))
      .filter((page) => page.images.length > 0 || page.text.trim().length > 0);

    if (pages.length > 0) {
      return { type: 'pages', pages };
    }

    return { type: 'pdf', url: fileUrl };
  }

  if (extension === '.docx') {
    try {
      const result = await mammoth.convertToHtml({ path: storedPath });
      return { type: 'html', html: result.value };
    } catch {
      return { type: 'none', reason: 'DOCX 原文预览生成失败。' };
    }
  }

  if (extension === '.pptx') {
    // Stage 1.9 决策：PPT 预览只保留每页文字，不再渲染图片与坐标版面。
    const textMap = new Map<number, string>();
    for (const passage of passages) {
      const match = /^slide\s+(\d+)$/i.exec(passage.location.trim());
      if (match) textMap.set(Number(match[1]), passage.content);
    }

    const slides = [...textMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([slide, text]) => ({ slide, text }))
      .filter((slide) => slide.text.trim().length > 0);

    if (slides.length === 0) {
      return { type: 'none', reason: '未能读取到幻灯片文字。' };
    }

    return { type: 'slides', slides };
  }

  if (extension === '.md' || extension === '.markdown' || extension === '.txt') {
    return { type: 'text', text: fs.readFileSync(storedPath, 'utf8') };
  }

  return { type: 'none', reason: '暂不支持该格式的原文预览。' };
}
