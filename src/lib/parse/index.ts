import path from 'node:path';
import { parseDocx } from './docx';
import { parsePdf } from './pdf';
import { parsePptx } from './pptx';
import { parseText } from './text';
import { ParseError, type ParseResult } from './types';

export { ParseError } from './types';
export type {
  DocumentParseStatus,
  ParsedAsset,
  ParsedKind,
  ParsedPassage,
  ParseResult,
} from './types';

/** 上传入口允许的文件类型。 */
export const SUPPORTED_EXTENSIONS = ['.pdf', '.md', '.txt', '.docx', '.pptx'] as const;

export function getExtension(filename: string): string {
  return path.extname(filename).toLowerCase();
}

/**
 * 解析入口：按扩展名分发，输出带原文位置依据的段落列表。
 * PDF 无文本层时返回 0 段并标记 original_only，由上层降级导入。
 */
export async function parseFile(filename: string, buffer: Buffer): Promise<ParseResult> {
  const extension = getExtension(filename);

  switch (extension) {
    case '.pdf': {
      const passages = await parsePdf(buffer);
      return {
        kind: 'pdf',
        passages,
        status: passages.length > 0 ? 'parsed' : 'original_only',
      };
    }
    case '.md':
    case '.markdown':
      return { kind: 'markdown', passages: parseText(buffer), status: 'parsed' };
    case '.txt':
      return { kind: 'text', passages: parseText(buffer), status: 'parsed' };
    case '.docx':
      return { kind: 'docx', passages: await parseDocx(buffer), status: 'parsed' };
    case '.pptx': {
      const { passages, assets } = await parsePptx(buffer);
      return {
        kind: 'pptx',
        passages,
        status: passages.length > 0 ? 'parsed' : 'original_only',
        assets,
      };
    }
    case '.ppt':
      throw new ParseError('不支持旧格式 .ppt，请在 PowerPoint / WPS 中另存为 .pptx 后再导入。');
    default:
      throw new ParseError(
        `不支持的文件类型「${extension || '无扩展名'}」，本轮仅支持 PDF / Markdown / TXT / DOCX / PPTX。`,
      );
  }
}
