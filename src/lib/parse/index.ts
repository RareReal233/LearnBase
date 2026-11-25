import path from 'node:path';
import { parseDocx } from './docx';
import { parsePdf } from './pdf';
import { parseText } from './text';
import { ParseError, type ParseResult } from './types';

export { ParseError } from './types';
export type { ParsedKind, ParsedPassage, ParseResult } from './types';

/** 本轮上传入口允许的文件类型。 */
export const SUPPORTED_EXTENSIONS = ['.pdf', '.md', '.txt', '.docx'] as const;

export function getExtension(filename: string): string {
  return path.extname(filename).toLowerCase();
}

/**
 * 解析入口：按扩展名分发到对应解析器，输出带原文位置依据的段落列表。
 * 任何失败都会抛出 ParseError，调用方据此返回明确错误且不写库。
 */
export async function parseFile(filename: string, buffer: Buffer): Promise<ParseResult> {
  const extension = getExtension(filename);

  switch (extension) {
    case '.pdf':
      return { kind: 'pdf', passages: await parsePdf(buffer) };
    case '.md':
    case '.markdown':
      return { kind: 'markdown', passages: parseText(buffer) };
    case '.txt':
      return { kind: 'text', passages: parseText(buffer) };
    case '.docx':
      return { kind: 'docx', passages: await parseDocx(buffer) };
    case '.ppt':
    case '.pptx':
      throw new ParseError('暂不支持 PPT/PPTX 解析，本轮仅支持 PDF / Markdown / TXT / DOCX。');
    default:
      throw new ParseError(`不支持的文件类型「${extension || '无扩展名'}」，本轮仅支持 PDF / Markdown / TXT / DOCX。`);
  }
}
