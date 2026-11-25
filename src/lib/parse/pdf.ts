import { ParseError, errorMessage, type ParsedPassage } from './types';

function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** PDF：按页提取文本，location 记录页码，保证知识点可溯源到具体页面。 */
export async function parsePdf(buffer: Buffer): Promise<ParsedPassage[]> {
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(buffer) });

  try {
    const result = await parser.getText();
    const pages = result.pages
      .map((page) => ({ pageNumber: page.num, text: normalize(page.text) }))
      .filter((page) => page.text.length > 0);

    if (pages.length === 0) {
      throw new ParseError('未能从 PDF 中提取到文本，可能是扫描版或纯图片 PDF。');
    }

    return pages.map((page, index) => ({
      ordinal: index,
      content: page.text,
      location: `第 ${page.pageNumber} 页`,
    }));
  } catch (error) {
    if (error instanceof ParseError) throw error;
    throw new ParseError(`PDF 解析失败：${errorMessage(error)}`);
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}
