import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { getDb } from '../db';
import { FILES_DIR } from '../files';

/** 用 pdf-parse 统计原始 PDF 页数（扫描版同样返回页数）。 */
export async function getPdfPageCount(buffer: Buffer): Promise<number> {
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return result.total > 0 ? result.total : result.pages.length;
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

type ContentBlock = {
  page_idx?: unknown;
  bbox?: unknown;
  text?: unknown;
  type?: unknown;
  img_path?: unknown;
};

type LayoutImage = {
  page: number;
  bbox: number[] | null;
  imgPath: string | null;
};

export type MineruIngestResult = {
  pages: number;
  passages: number;
  images: number;
};

function readNumberArray(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const numbers = value.map(Number);
  return numbers.every((item) => Number.isFinite(item)) ? numbers : null;
}

function pickImagePath(node: Record<string, unknown>): string | null {
  for (const key of ['img_path', 'image_path', 'path']) {
    const value = node[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/**
 * 从 middle.json（layout.json）的 pdf_info 中收集图片块 bbox。
 * 页面尺寸与块坐标同属一套坐标系，详情页按百分比绝对定位。
 */
function collectLayoutImages(pdfInfo: unknown[]): LayoutImage[] {
  const images: LayoutImage[] = [];

  pdfInfo.forEach((page, pageIndex) => {
    const stack: unknown[] = [page];
    while (stack.length > 0) {
      const node = stack.pop();
      if (Array.isArray(node)) {
        stack.push(...node);
        continue;
      }
      if (!node || typeof node !== 'object') continue;

      const record = node as Record<string, unknown>;
      if (record.type === 'image') {
        images.push({
          page: pageIndex,
          bbox: readNumberArray(record.bbox),
          imgPath: pickImagePath(record),
        });
        continue;
      }

      for (const value of Object.values(record)) {
        if (value && typeof value === 'object') stack.push(value);
      }
    }
  });

  return images;
}

function baseName(value: string): string {
  const normalized = value.replace(/\\/g, '/');
  return normalized.slice(normalized.lastIndexOf('/') + 1);
}

/**
 * 把 MinerU 结果 zip 落库：
 * - 文本按 page_idx 合并，location 记为 `page N`；
 * - 图片按 bbox 写入 document_assets（slide = 页码）；
 * - 页数必须与原 PDF 一致，否则整批放弃。
 */
export async function ingestMineruZip(
  documentId: number,
  zipBuffer: Buffer,
  expectedPages: number,
): Promise<MineruIngestResult> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const names = Object.keys(zip.files);

  const contentName =
    names.find((name) => /_content_list\.json$/i.test(name)) ??
    names.find((name) => /content_list\.json$/i.test(name));
  if (!contentName) throw new Error('MinerU 结果中缺少 content_list.json。');

  const contentFile = zip.file(contentName);
  if (!contentFile) throw new Error('MinerU 结果中缺少 content_list.json。');

  let blocks: ContentBlock[];
  try {
    const parsed = JSON.parse(await contentFile.async('string')) as unknown;
    if (!Array.isArray(parsed)) throw new Error('not array');
    blocks = parsed as ContentBlock[];
  } catch {
    throw new Error('MinerU content_list.json 解析失败。');
  }

  const middleName =
    names.find((name) => /_middle\.json$/i.test(name)) ??
    names.find((name) => /layout\.json$/i.test(name));

  const pageSizes: Array<[number, number]> = [];
  const layoutImages: LayoutImage[] = [];
  let parsedPages = 0;

  if (middleName) {
    const middleFile = zip.file(middleName);
    if (middleFile) {
      try {
        const middle = JSON.parse(await middleFile.async('string')) as {
          pdf_info?: unknown;
        };
        if (Array.isArray(middle.pdf_info)) {
          parsedPages = middle.pdf_info.length;
          for (const page of middle.pdf_info as Array<Record<string, unknown>>) {
            const size = Array.isArray(page?.page_size) ? page.page_size.map(Number) : [];
            pageSizes.push(
              size.length === 2 && size.every((item) => Number.isFinite(item))
                ? [size[0], size[1]]
                : [0, 0],
            );
          }
          layoutImages.push(...collectLayoutImages(middle.pdf_info));
        }
      } catch {
        // 忽略版面信息缺失，后续按无坐标处理
      }
    }
  }

  const textByPage = new Map<number, string[]>();
  const contentImages: Array<{ page: number; imgPath: string; bbox: number[] | null }> = [];

  for (const block of blocks) {
    const page = Number(block.page_idx);
    if (!Number.isInteger(page) || page < 0) continue;

    if (block.type === 'image') {
      if (typeof block.img_path === 'string' && block.img_path.trim()) {
        contentImages.push({ page, imgPath: block.img_path.trim(), bbox: readNumberArray(block.bbox) });
      }
      continue;
    }

    const text = typeof block.text === 'string' ? block.text.trim() : '';
    if (text) {
      const list = textByPage.get(page) ?? [];
      list.push(text);
      textByPage.set(page, list);
    }
  }

  // 插图坐标优先取 layout.json（middle.json）的 bbox，content_list 的 bbox 作为兜底。
  const layoutByPage = new Map<number, LayoutImage[]>();
  for (const image of layoutImages) {
    const list = layoutByPage.get(image.page) ?? [];
    list.push(image);
    layoutByPage.set(image.page, list);
  }

  const usedLayout = new Set<LayoutImage>();
  const imageBlocks: Array<{ page: number; imgPath: string; bbox: number[] | null }> = contentImages.map(
    (image) => {
      const candidates = layoutByPage.get(image.page) ?? [];
      const name = baseName(image.imgPath);
      const match =
        candidates.find(
          (item) => !usedLayout.has(item) && item.imgPath !== null && baseName(item.imgPath) === name,
        ) ?? candidates.find((item) => !usedLayout.has(item));

      if (match) usedLayout.add(match);
      return { page: image.page, imgPath: image.imgPath, bbox: match?.bbox ?? image.bbox };
    },
  );

  // content_list 未列出、但 layout.json 有路径的插图也一并落库，避免漏图。
  for (const image of layoutImages) {
    if (usedLayout.has(image) || !image.imgPath) continue;
    imageBlocks.push({ page: image.page, imgPath: image.imgPath, bbox: image.bbox });
  }

  const contentPages = [...textByPage.keys(), ...imageBlocks.map((image) => image.page)].map(
    (page) => page + 1,
  );
  const observedPages = parsedPages > 0 ? parsedPages : Math.max(0, ...contentPages);

  if (contentPages.length === 0) {
    throw new Error('MinerU 结果中没有可用的页面内容。');
  }
  if (observedPages !== expectedPages) {
    throw new Error(
      `MinerU 返回页数（${observedPages}）与原 PDF 页数（${expectedPages}）不一致，已放弃落库。`,
    );
  }

  const savedAssets: Array<{
    slide: number;
    name: string;
    filePath: string;
    bbox: string | null;
  }> = [];

  for (const image of imageBlocks) {
    const entryName = image.imgPath.replace(/^\.?\//, '');
    const file =
      zip.file(entryName) ??
      zip.file(names.find((name) => name.endsWith(entryName)) ?? '');

    if (!file) continue;

    const data = await file.async('nodebuffer');
    const name = path.basename(entryName);
    const directory = path.join(FILES_DIR, String(documentId), 'mineru', `page-${image.page + 1}`);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, name), data);

    const [width, height] = pageSizes[image.page] ?? [0, 0];
    const bbox =
      image.bbox && width > 0 && height > 0
        ? JSON.stringify({
            x: image.bbox[0],
            y: image.bbox[1],
            cx: Math.max(image.bbox[2] - image.bbox[0], 0),
            cy: Math.max(image.bbox[3] - image.bbox[1], 0),
            slideWidth: width,
            slideHeight: height,
          })
        : null;

    savedAssets.push({
      slide: image.page + 1,
      name,
      filePath: path.posix.join(
        'data',
        'files',
        String(documentId),
        'mineru',
        `page-${image.page + 1}`,
        name,
      ),
      bbox,
    });
  }

  const db = getDb();
  const insertPassage = db.prepare(
    'INSERT INTO raw_passages (document_id, ordinal, content, location) VALUES (?, ?, ?, ?)',
  );
  const insertAsset = db.prepare(
    `INSERT INTO document_assets (document_id, slide, name, file_path, bbox, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  const createdAt = new Date().toISOString();
  let passageCount = 0;

  db.transaction(() => {
    db.prepare('DELETE FROM raw_passages WHERE document_id = ?').run(documentId);
    db.prepare('DELETE FROM document_assets WHERE document_id = ?').run(documentId);

    for (let page = 0; page < expectedPages; page += 1) {
      const texts = textByPage.get(page);
      if (!texts || texts.length === 0) continue;
      insertPassage.run(documentId, passageCount, texts.join('\n'), `page ${page + 1}`);
      passageCount += 1;
    }

    for (const asset of savedAssets) {
      insertAsset.run(documentId, asset.slide, asset.name, asset.filePath, asset.bbox, createdAt);
    }

    db.prepare("UPDATE documents SET status = 'parsed' WHERE id = ?").run(documentId);
  })();

  return { pages: expectedPages, passages: passageCount, images: savedAssets.length };
}
