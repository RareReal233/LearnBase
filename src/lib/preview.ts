import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { listSlideAssets, resolveStoredPath } from './files';
import type { DocumentDetail } from './documents';

export type DocumentPreview =
  | { type: 'pdf'; url: string }
  | { type: 'html'; html: string }
  | { type: 'text'; text: string }
  | {
      type: 'slides';
      slides: Array<{ slide: number; text: string; images: Array<{ url: string; name: string }> }>;
    }
  | { type: 'none'; reason: string };

/**
 * 为详情页构建原文预览：
 * PDF → 内嵌原文件；DOCX → mammoth 转 HTML；MD/TXT → 纯文本；PPTX → 每页图片 + 文本。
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
    const imageGroups = listSlideAssets(document.id);
    const imageMap = new Map(imageGroups.map((group) => [group.slide, group.images]));

    const textMap = new Map<number, string>();
    for (const passage of passages) {
      const match = /^slide\s+(\d+)$/.exec(passage.location);
      if (match) textMap.set(Number(match[1]), passage.content);
    }

    const slideNumbers = new Set<number>([...textMap.keys(), ...imageMap.keys()]);
    const slides = [...slideNumbers]
      .sort((a, b) => a - b)
      .map((slide) => ({
        slide,
        text: textMap.get(slide) ?? '',
        images: imageMap.get(slide) ?? [],
      }));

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
