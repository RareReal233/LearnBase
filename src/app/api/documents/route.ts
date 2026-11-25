import path from 'node:path';
import { NextResponse } from 'next/server';
import { insertParsedDocument } from '@/lib/documents';
import { ParseError, parseFile } from '@/lib/parse';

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
    const { passages, kind } = await parseFile(filename, buffer);
    const documentId = insertParsedDocument({ filename, mime, size: file.size, passages });

    return NextResponse.json(
      { id: documentId, filename, type: kind, passageCount: passages.length },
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
