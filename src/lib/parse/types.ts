/** 单个原文段落：content 为原文文本，location 为可溯源的位置依据。 */
export type ParsedPassage = {
  ordinal: number;
  content: string;
  location: string;
};

export type ParsedKind = 'pdf' | 'markdown' | 'text' | 'docx';

export type ParseResult = {
  kind: ParsedKind;
  passages: ParsedPassage[];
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
