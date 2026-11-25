/** 单批最多处理的原文段落数。 */
export const BATCH_SIZE = 10;

/** 单条知识点内容长度上限（按字符计）。 */
export const MAX_CONTENT_LENGTH = 300;

export type PassageForExtraction = {
  ordinal: number;
  content: string;
  location: string;
};

export type ValidKnowledgePoint = {
  title: string;
  content: string;
  location: string;
};

/** AI 返回内容无法解析为数组时抛出。 */
export class ExtractionParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtractionParseError';
  }
}
