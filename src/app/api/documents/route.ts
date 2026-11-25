import path from 'node:path';
import { NextResponse } from 'next/server';
import { insertDocumentAssets } from '@/lib/assets';
import { deleteDocument, insertParsedDocument, updateDocumentFilePath } from '@/lib/documents';
import { deleteDocumentFiles, saveDocumentFile, saveSlideAssets } from '@/lib/files';
import { ParseError, getExtension, parseFile } from '@/lib/parse';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 单文件大小上限：20MB，避免本地解析耗时过长。 */
const MAX_FILE_SIZE = 20 * 1024 * 1024;

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: '请求格式错误，请使用 multipart/form-data 上传文件。' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: '请选择要上传的文件。' }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: '文件内容为空，无法导入。' }, { status: 400 });
  }
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: '文件超过 20MB 上限，请拆分后再导入。' }, { status: 413 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const filename = path.basename(file.name);
  const mime = file.type || 'application/octet-stream';

  try {
    // 先完整解析，解析成功后才在事务中写库，避免产生残缺数据。
    const { passages, kind, status, assets } = await parseFile(filename, buffer);
    const documentId = insertParsedDocument({ filename, mime, size: file.size, status, passages });

    // 原文件落盘（扫描版 PDF 也要保留，供详情页内嵌阅读）。
    try {
      const relativePath = saveDocumentFile(documentId, getExtension(filename), buffer);
      updateDocumentFilePath(documentId, relativePath);
      if (assets && assets.length > 0) {
        saveSlideAssets(documentId, assets);
        insertDocumentAssets(documentId, assets);
      }
    } catch (fileError) {
      deleteDocument(documentId);
      deleteDocumentFiles(documentId);
      console.error(
        '[api/documents] 原文件保存失败',
        fileError instanceof Error ? fileError.name : 'unknown',
      );
      return NextResponse.json({ error: '原文件保存失败，已回滚本次导入。' }, { status: 500 });
    }

    return NextResponse.json(
      { id: documentId, filename, type: kind, status, passageCount: passages.length },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ParseError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }

    console.error('[api/documents] 导入失败', error);
    return NextResponse.json({ error: '导入失败：服务器内部错误，请稍后重试。' }, { status: 500 });
  }
}
