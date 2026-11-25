/** 单个原文段落：content 为原文文本，location 为可溯源的位置依据。 */
export type ParsedPassage = {
  ordinal: number;
  content: string;
  location: string;
};

export type ParsedKind = 'pdf' | 'markdown' | 'text' | 'docx' | 'pptx';

/** 解析状态：有可提取文本为 parsed；扫描版 PDF 等只有原文时为 original_only。 */
export type DocumentParseStatus = 'parsed' | 'original_only';

/** 图片在幻灯片上的位置与尺寸（单位：EMU）。 */
export type AssetBBox = {
  x: number;
  y: number;
  cx: number;
  cy: number;
};

/** 需要落盘的附属资源（如 PPTX 页内图片）。 */
export type ParsedAsset = {
  slide: number;
  name: string;
  data: Buffer;
  bbox?: AssetBBox;
  slideWidth?: number;
  slideHeight?: number;
};

export type ParseResult = {
  kind: ParsedKind;
  passages: ParsedPassage[];
  status: DocumentParseStatus;
  assets?: ParsedAsset[];
};

/** 可预期的解析失败（文件损坏、格式不支持、无可提取文本等）。 */
export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
