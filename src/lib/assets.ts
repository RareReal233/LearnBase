import path from 'node:path';
import { getDb } from './db';
import type { ParsedAsset } from './parse/types';

/** 落库的图片位置：EMU 坐标 + 幻灯片尺寸。 */
export type StoredBBox = {
  x: number;
  y: number;
  cx: number;
  cy: number;
  slideWidth: number;
  slideHeight: number;
};

export type DocumentAsset = {
  id: number;
  documentId: number;
  slide: number;
  name: string;
  filePath: string;
  bbox: StoredBBox | null;
};

type AssetRow = {
  id: number;
  documentId: number;
  slide: number;
  name: string;
  filePath: string;
  bbox: string | null;
};

function parseBBox(value: string | null): StoredBBox | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<StoredBBox>;
    const keys: Array<keyof StoredBBox> = ['x', 'y', 'cx', 'cy', 'slideWidth', 'slideHeight'];
    if (keys.some((key) => typeof parsed[key] !== 'number')) return null;
    return parsed as StoredBBox;
  } catch {
    return null;
  }
}

export function clearDocumentAssets(documentId: number): void {
  getDb().prepare('DELETE FROM document_assets WHERE document_id = ?').run(documentId);
}

/** 把 PPTX 图片的位置元数据写入 document_assets（文件本身由 saveSlideAssets 落盘）。 */
export function insertDocumentAssets(documentId: number, assets: ParsedAsset[]): void {
  if (assets.length === 0) return;

  const db = getDb();
  const insert = db.prepare(
    `INSERT INTO document_assets (document_id, slide, name, file_path, bbox, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const createdAt = new Date().toISOString();

  db.transaction(() => {
    for (const asset of assets) {
      const name = path.basename(asset.name);
      const filePath = path.posix.join(
        'data',
        'files',
        String(documentId),
        'slides',
        `slide-${asset.slide}`,
        name,
      );

      const bbox: StoredBBox | null = asset.bbox
        ? {
            ...asset.bbox,
            slideWidth: asset.slideWidth ?? 0,
            slideHeight: asset.slideHeight ?? 0,
          }
        : null;

      insert.run(documentId, asset.slide, name, filePath, bbox ? JSON.stringify(bbox) : null, createdAt);
    }
  })();
}

export function listDocumentAssets(documentId: number): DocumentAsset[] {
  const rows = getDb()
    .prepare(
      `SELECT id,
              document_id AS documentId,
              slide,
              name,
              file_path AS filePath,
              bbox
         FROM document_assets
        WHERE document_id = ?
        ORDER BY slide ASC, id ASC`,
    )
    .all(documentId) as AssetRow[];

  return rows.map((row) => ({
    id: row.id,
    documentId: row.documentId,
    slide: row.slide,
    name: row.name,
    filePath: row.filePath,
    bbox: parseBBox(row.bbox),
  }));
}
