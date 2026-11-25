import mammoth from 'mammoth';
import { ParseError, errorMessage, type ParsedPassage } from './types';

/** DOCX：用 mammoth 抽取纯文本，按段落切分，location 记录段落序号。 */
export async function parseDocx(buffer: Buffer): Promise<ParsedPassage[]> {
  let rawText: string;
  try {
    const result = await mammoth.extractRawText({ buffer });
    rawText = result.value;
  } catch (error) {
    throw new ParseError(`DOCX 解析失败：文件可能已损坏或不是有效的 .docx 文档（${errorMessage(error)}）`);
  }

  const paragraphs = rawText
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map((paragraph) => paragraph.replace(/[ \t]+/g, ' ').trim())
    .filter((paragraph) => paragraph.length > 0);

  if (paragraphs.length === 0) {
    throw new ParseError('未能从 DOCX 中提取到文本，文档可能是空的。');
  }

  return paragraphs.map((paragraph, index) => ({
    ordinal: index,
    content: paragraph,
    location: `段落 ${index + 1}`,
  }));
}
