import { ParseError, errorMessage, type ParsedPassage } from './types';

function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * PDF：按页提取文本，location 记录页码。
 * 扫描版/纯图片 PDF 没有文本层时返回空数组，由上层降级为 original_only 导入。
 */
export async function parsePdf(buffer: Buffer): Promise<ParsedPassage[]> {
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(buffer) });

  try {
    const result = await parser.getText();
    const pages = result.pages
      .map((page) => ({ pageNumber: page.num, text: normalize(page.text) }))
      .filter((page) => page.text.length > 0);

    return pages.map((page, index) => ({
      ordinal: index,
      content: page.text,
      location: `第 ${page.pageNumber} 页`,
    }));
  } catch (error) {
    throw new ParseError(`PDF 解析失败：${errorMessage(error)}`);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}
