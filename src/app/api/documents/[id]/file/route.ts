import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { getDocumentFileInfo } from '@/lib/documents';
import { guessContentType, resolveDocumentAsset, resolveStoredPath } from '@/lib/files';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' } as const;

/**
 * 提供文档原文件与页面资源：
 * - 默认返回导入时保存的原文件（PDF 可被浏览器内嵌渲染）；
 * - ?asset=slides/slide-1/1.png 返回 PPTX 页内图片，路径限制在该文档目录内。
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status, headers: NO_STORE });
  }

  const { id } = await context.params;
  const documentId = Number.parseInt(id, 10);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    return NextResponse.json({ ok: false, error: '无效的文档 ID。' }, { status: 400, headers: NO_STORE });
  }

  const document = getDocumentFileInfo(documentId);
  if (!document) {
    return NextResponse.json({ ok: false, error: '文档不存在。' }, { status: 404, headers: NO_STORE });
  }

  const asset = new URL(request.url).searchParams.get('asset');
  const absolute = asset
    ? resolveDocumentAsset(documentId, asset)
    : document.filePath
      ? resolveStoredPath(document.filePath)
      : null;

  if (!absolute || !fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    return NextResponse.json(
      { ok: false, error: '原始文件不存在（可能是旧版导入未保存原文件）。' },
      { status: 404, headers: NO_STORE },
    );
  }

  const buffer = fs.readFileSync(absolute);
  const filename = path.basename(absolute);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'content-type': guessContentType(absolute),
      'content-length': String(buffer.length),
      'cache-control': 'no-store',
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}
