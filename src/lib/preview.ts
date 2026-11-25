import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { clearDocumentAssets, insertDocumentAssets, listDocumentAssets } from './assets';
import { listSlideAssets, resolveStoredPath, saveSlideAssets } from './files';
import { parsePptx } from './parse/pptx';
import type { AssetBBox } from './parse/types';
import type { DocumentDetail } from './documents';

export type SlideImagePreview = {
  name: string;
  url: string;
  bbox: AssetBBox | null;
};

export type SlidePreview = {
  slide: number;
  text: string;
  width: number;
  height: number;
  images: SlideImagePreview[];
};

export type DocumentPreview =
  | { type: 'pdf'; url: string }
  | { type: 'html'; html: string }
  | { type: 'text'; text: string }
  | { type: 'slides'; slides: SlidePreview[] }
  | { type: 'pages'; pages: SlidePreview[] }
  | { type: 'none'; reason: string };

function assetUrl(documentId: number, filePath: string): string {
  const prefix = `${path.posix.join('data', 'files', String(documentId))}/`;
  const relative = filePath.startsWith(prefix) ? filePath.slice(prefix.length) : filePath;
  return `/api/documents/${documentId}/file?asset=${encodeURIComponent(relative)}`;
}

/**
 * 旧文档（Stage 1.5 导入）没有 document_assets 记录：
 * 从已保存的 .pptx 重新解析一次，补齐图片文件与 bbox 元数据。
 */
async function ensurePptxAssets(documentId: number, absolute: string): Promise<void> {
  if (listDocumentAssets(documentId).length > 0) return;

  try {
    const buffer = fs.readFileSync(absolute);
    const { assets } = await parsePptx(buffer);
    if (assets.length === 0) return;

    saveSlideAssets(documentId, assets);
    clearDocumentAssets(documentId);
    insertDocumentAssets(documentId, assets);
  } catch {
    // 回填失败时退回磁盘图片（无坐标，按堆叠展示）
  }
}

/**
 * 为详情页构建原文预览：
 * PDF → 内嵌原文件；DOCX → mammoth 转 HTML；MD/TXT → 纯文本；
 * PPTX → 每页图片（带 bbox 时按原版式绝对定位）+ 文本。
 */
export async function buildDocumentPreview(detail: DocumentDetail): Promise<DocumentPreview> {
  const { document, passages } = detail;

  if (!document.filePath) {
    return { type: 'none', reason: '该文档由旧版本导入，未保存原文件，暂无法查看原文。' };
  }

  const absolute = resolveStoredPath(document.filePath);
  if (!absolute || !fs.existsSync(absolute)) {
    return { type: 'none', reason: '原始文件已丢失，无法查看原文。' };
  }

  const extension = path.extname(document.filename).toLowerCase();
  const fileUrl = `/api/documents/${document.id}/file`;

  if (extension === '.pdf') {
    // MinerU 云端解析后：按页 + bbox 还原版面；否则退回内嵌原文件。
    const assetRows = listDocumentAssets(document.id);
    const pageText = new Map<number, string>();
    for (const passage of passages) {
      const match = /^page\s+(\d+)$/i.exec(passage.location);
      if (match) pageText.set(Number(match[1]), passage.content);
    }

    if (assetRows.length > 0 || pageText.size > 0) {
      const imagesByPage = new Map<number, SlideImagePreview[]>();
      let pageWidth = 0;
      let pageHeight = 0;

      for (const row of assetRows) {
        const images = imagesByPage.get(row.slide) ?? [];
        images.push({
          name: row.name,
          url: assetUrl(document.id, row.filePath),
          bbox: row.bbox ? { x: row.bbox.x, y: row.bbox.y, cx: row.bbox.cx, cy: row.bbox.cy } : null,
        });
        imagesByPage.set(row.slide, images);

        if (row.bbox && row.bbox.slideWidth > 0 && row.bbox.slideHeight > 0) {
          pageWidth = row.bbox.slideWidth;
          pageHeight = row.bbox.slideHeight;
        }
      }

      const pageNumbers = new Set<number>([...pageText.keys(), ...imagesByPage.keys()]);
      const pages = [...pageNumbers]
        .sort((a, b) => a - b)
        .map((page) => ({
          slide: page,
          text: pageText.get(page) ?? '',
          width: pageWidth,
          height: pageHeight,
          images: imagesByPage.get(page) ?? [],
        }))
        .filter((page) => page.images.length > 0 || page.text.trim().length > 0);

      if (pages.length > 0) {
        return { type: 'pages', pages };
      }
    }

    return { type: 'pdf', url: fileUrl };
  }

  if (extension === '.docx') {
    try {
      const result = await mammoth.convertToHtml({ path: absolute });
      return { type: 'html', html: result.value };
    } catch {
      return { type: 'none', reason: 'DOCX 原文预览生成失败。' };
    }
  }

  if (extension === '.pptx') {
    await ensurePptxAssets(document.id, absolute);

    const rows = listDocumentAssets(document.id);
    const textMap = new Map<number, string>();
    for (const passage of passages) {
      const match = /^slide\s+(\d+)$/.exec(passage.location);
      if (match) textMap.set(Number(match[1]), passage.content);
    }

    let imagesBySlide = new Map<number, SlideImagePreview[]>();
    let slideWidth = 0;
    let slideHeight = 0;

    if (rows.length > 0) {
      for (const row of rows) {
        const images = imagesBySlide.get(row.slide) ?? [];
        images.push({
          name: row.name,
          url: assetUrl(document.id, row.filePath),
          bbox: row.bbox ? { x: row.bbox.x, y: row.bbox.y, cx: row.bbox.cx, cy: row.bbox.cy } : null,
        });
        imagesBySlide.set(row.slide, images);

        if (row.bbox && row.bbox.slideWidth > 0 && row.bbox.slideHeight > 0) {
          slideWidth = row.bbox.slideWidth;
          slideHeight = row.bbox.slideHeight;
        }
      }
    } else {
      // 兜底：磁盘图片没有坐标，按堆叠展示。
      const groups = listSlideAssets(document.id);
      imagesBySlide = new Map(
        groups.map((group) => [
          group.slide,
          group.images.map((image) => ({ name: image.name, url: image.url, bbox: null })),
        ]),
      );
    }

    const slideNumbers = new Set<number>([...textMap.keys(), ...imagesBySlide.keys()]);
    const slides = [...slideNumbers]
      .sort((a, b) => a - b)
      .map((slide) => ({
        slide,
        text: textMap.get(slide) ?? '',
        width: slideWidth,
        height: slideHeight,
        images: imagesBySlide.get(slide) ?? [],
      }))
      // 空页（无文字、无图片）不渲染。
      .filter((slide) => slide.images.length > 0 || slide.text.trim().length > 0);

    if (slides.length === 0) {
      return { type: 'none', reason: '未能读取到幻灯片内容。' };
    }

    return { type: 'slides', slides };
  }

  if (extension === '.md' || extension === '.markdown' || extension === '.txt') {
    return { type: 'text', text: fs.readFileSync(absolute, 'utf8') };
  }

  return { type: 'none', reason: '暂不支持该格式的原文预览。' };
}
