import { ParseError, type ParsedPassage } from './types';

/** 单段最多累积的字符数，超出后另起一段，避免单个段落过长。 */
const MAX_BLOCK_CHARS = 1200;

/**
 * Markdown / 纯文本：按空行切分段落，累计到长度上限另起一段，
 * location 记录该段在原文中的行号区间（如「第 3-18 行」），保证可回溯。
 */
export function parseText(buffer: Buffer): ParsedPassage[] {
  const source = new TextDecoder('utf-8').decode(buffer);
  const lines = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');

  if (source.trim().length === 0) {
    throw new ParseError('文件内容为空，没有可导入的文本。');
  }

  const passages: ParsedPassage[] = [];
  let bufferLines: string[] = [];
  let startLine = 0;
  let endLine = 0;
  let charCount = 0;

  const flush = () => {
    if (bufferLines.length === 0) return;
    const text = bufferLines.join('\n').trim();
    if (text.length > 0) {
      passages.push({
        ordinal: passages.length,
        content: text,
        location: startLine === endLine ? `第 ${startLine} 行` : `第 ${startLine}-${endLine} 行`,
      });
    }
    bufferLines = [];
    charCount = 0;
  };

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    const isBlank = line.trim().length === 0;

    if (bufferLines.length > 0 && charCount + line.length > MAX_BLOCK_CHARS) {
      flush();
    }

    if (bufferLines.length === 0) {
      startLine = lineNumber;
    }

    if (isBlank) {
      // 空行作为段落边界：结束当前段落（空行本身计入区间末尾）。
      endLine = lineNumber;
      flush();
      return;
    }

    bufferLines.push(line);
    endLine = lineNumber;
    charCount += line.length + 1;
  });

  flush();

  if (passages.length === 0) {
    throw new ParseError('文件内容为空，没有可导入的文本。');
  }

  return passages;
}
