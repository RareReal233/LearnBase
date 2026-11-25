import type { PassageForExtraction } from './types';

/**
 * 构造单批抽取提示词。
 * 要求模型只返回 JSON 数组，并强制 location 只能从本批片段的位置标记中选择，
 * 保证知识点可以回溯到 raw_passages 的原文位置。
 */
export function buildExtractionPrompt(passages: PassageForExtraction[]): string {
  const blocks = passages
    .map((passage) => `[位置] ${passage.location}\n${passage.content}`)
    .join('\n---\n');

  return [
    '你是学习资料知识点抽取助手。请从下面的原文片段中抽取知识点。',
    '',
    '要求：',
    '1. 只输出 JSON 数组，不要输出任何解释，不要使用 Markdown 代码块。',
    '2. 数组元素格式：{"title": "简短标题", "content": "知识点内容", "location": "原文位置"}。',
    '3. location 必须精确复制下面某个片段的位置标记（例如「第 1 页」或「第 3-4 行」），不得编造或改写。',
    '4. content 用中文概括该知识点的定义、结论或要点，不超过 300 字；title 不超过 30 字。',
    '5. 每个片段至少抽取 1 条、最多 2 条，整批总数不超过 12 条；确无知识点的片段可跳过。',
    '',
    '原文片段：',
    '---',
    blocks,
  ].join('\n');
}
