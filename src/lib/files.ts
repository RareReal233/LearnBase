import fs from 'node:fs';
import path from 'node:path';
import type { ParsedAsset } from './parse/types';

/** 原始文件与 PPTX 图片存放目录（data/ 已被 gitignore）。 */
export const FILES_DIR = path.join(process.cwd(), 'data', 'files');

export function saveDocumentFile(documentId: number, extension: string, buffer: Buffer): string {
  fs.mkdirSync(FILES_DIR, { recursive: true });
  const relative = path.posix.join('data', 'files', `${documentId}${extension}`);
  fs.writeFileSync(path.resolve(process.cwd(), relative), buffer);
  return relative;
}

/** 只允许访问 data/files 下的路径，避免路径穿越。 */
export function resolveStoredPath(relative: string): string | null {
  const absolute = path.resolve(process.cwd(), relative);
  return absolute.startsWith(FILES_DIR + path.sep) ? absolute : null;
}

export function saveSlideAssets(documentId: number, assets: ParsedAsset[]): void {
  for (const asset of assets) {
    const safeName = path.basename(asset.name);
    const directory = path.join(FILES_DIR, String(documentId), 'slides', `slide-${asset.slide}`);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, safeName), asset.data);
  }
}

export function deleteDocumentFiles(documentId: number): void {
  fs.rmSync(path.join(FILES_DIR, String(documentId)), { recursive: true, force: true });

  try {
    for (const entry of fs.readdirSync(FILES_DIR)) {
      if (entry.startsWith(`${documentId}.`)) {
        fs.rmSync(path.join(FILES_DIR, entry), { force: true });
      }
    }
  } catch {
    // 目录不存在时忽略
  }
}

export type SlideAssetGroup = {
  slide: number;
  images: Array<{ name: string; url: string }>;
};

/** 读取某文档已落盘的 PPTX 页面图片，按 slide 分组。 */
export function listSlideAssets(documentId: number): SlideAssetGroup[] {
  const slidesDir = path.join(FILES_DIR, String(documentId), 'slides');
  if (!fs.existsSync(slidesDir)) return [];

  const groups: SlideAssetGroup[] = [];

  for (const entry of fs.readdirSync(slidesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const match = /^slide-(\d+)$/.exec(entry.name);
    if (!match) continue;

    const slide = Number(match[1]);
    const directory = path.join(slidesDir, entry.name);
    const images = fs
      .readdirSync(directory)
      .filter((name) => !name.startsWith('.'))
      .sort()
      .map((name) => ({
        name,
        url: `/api/documents/${documentId}/file?asset=${encodeURIComponent(`slides/${entry.name}/${name}`)}`,
      }));

    if (images.length > 0) {
      groups.push({ slide, images });
    }
  }

  return groups.sort((a, b) => a.slide - b.slide);
}

export function resolveDocumentAsset(documentId: number, assetPath: string): string | null {
  const base = path.join(FILES_DIR, String(documentId));
  const absolute = path.resolve(base, assetPath);
  if (!absolute.startsWith(base + path.sep)) return null;
  return absolute;
}

export function guessContentType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.pdf':
      return 'application/pdf';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.bmp':
      return 'image/bmp';
    case '.md':
      return 'text/markdown; charset=utf-8';
    case '.txt':
      return 'text/plain; charset=utf-8';
    case '.docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    default:
      return 'application/octet-stream';
  }
}
