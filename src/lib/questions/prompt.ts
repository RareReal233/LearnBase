import { QUESTION_TYPE_LABELS, QUESTION_TYPES, type QuestionType } from './types';

export type KnowledgePointForQuestion = {
  id: number;
  title: string;
  content: string;
  location: string;
};

export type QuestionTypeQuota = {
  type: QuestionType;
  count: number;
};

const TYPE_HINT_BY_TYPE: Record<QuestionType, string> = {
  single_choice: '- single_choice：单选，answer 为正确选项下标（从 0 开始）',
  multiple_choice: '- multiple_choice：多选，answer 为正确选项下标数组（至少两个）',
  true_false: '- true_false：判断，answer 为 true / false',
  fill_blank: '- fill_blank：填空，answer 为字符串（多个空可用「；」分隔）',
  short_answer: '- short_answer：简答，answer 为字符串',
  calculation: '- calculation：计算，answer 为字符串（含关键步骤与结果）',
};

function exampleAnswerFor(type: QuestionType): Record<string, unknown> {
  switch (type) {
    case 'single_choice':
      return { kpIndex: 0, type, stem: '题干', options: ['选项A', '选项B', '选项C', '选项D'], answer: 0, explanation: '解析' };
    case 'multiple_choice':
      return { kpIndex: 0, type, stem: '题干', options: ['选项A', '选项B', '选项C', '选项D'], answer: [0, 1], explanation: '解析' };
    case 'true_false':
      return { kpIndex: 0, type, stem: '题干', answer: true, explanation: '解析' };
    case 'fill_blank':
      return { kpIndex: 0, type, stem: '题干（含 ____）', answer: '答案', explanation: '解析' };
    case 'short_answer':
      return { kpIndex: 0, type, stem: '题干', answer: '参考答案', explanation: '解析' };
    case 'calculation':
      return { kpIndex: 0, type, stem: '题干', answer: '关键步骤与结果', explanation: '解析' };
  }
}

/**
 * 构造单批习题生成提示词；知识点以批内下标编号，返回时用 kpIndex 关联。
 * quotas 为空时保持原「六种题型各 2 题」的默认配额（每批最多 12 题）；
 * 未出现在 quotas 中的题型在本批中完全禁止生成。
 */
export function buildQuestionPrompt(
  knowledgePoints: KnowledgePointForQuestion[],
  quotas?: QuestionTypeQuota[],
): string {
  const effective = (
    quotas ?? QUESTION_TYPES.map((type) => ({ type, count: 2 }))
  )
    .filter((quota) => quota.count > 0)
    .slice()
    .sort((left, right) => left.type.localeCompare(right.type));
  const chosen = effective;
  const total = chosen.reduce((sum, quota) => sum + quota.count, 0);
  const firstType = chosen[0]?.type ?? 'single_choice';

  const blocks = knowledgePoints
    .map(
      (point, index) =>
        `[知识点 ${index}] 位置：${point.location}\n标题：${point.title}\n内容：${point.content}`,
    )
    .join('\n---\n');

  const typeHints = chosen.map((quota) => TYPE_HINT_BY_TYPE[quota.type]).join('\n');
  const quotaLines = chosen
    .map((quota) => `- ${quota.type}（${QUESTION_TYPE_LABELS[quota.type]}）：${quota.count} 题`)
    .join('\n');

  return [
    '你是学习习题生成助手。请依据下面给出的知识点，生成用于巩固的练习题。',
    '',
    '只输出 JSON 数组，不要输出任何解释，不要使用 Markdown 代码块。',
    '每个元素的格式（字段示例，实际 type 只能取下方配额中的题型）：',
    JSON.stringify(exampleAnswerFor(firstType)),
    '',
    `本批只允许生成以下题型（未列出的题型一律禁止生成）：`,
    typeHints,
    '',
    `本批题型与数量配额（必须严格遵守，合计 ${total} 题）：`,
    quotaLines,
    '',
    '其他要求：',
    '1. kpIndex 必须是上面给出的知识点编号之一，不得编造。',
    '2. 选择题 options 为 2-6 个非空字符串；非选择题不要输出 options。',
    '3. 题干自洽、不直接泄露答案；同一个知识点最多 2 题，整批不超过 12 题。',
    '4. explanation 用中文简短说明为什么答案正确，不超过 200 字。',
    '5. 严禁生成上面配额之外的任何题型；每种题型的实际数量必须与配额一致，不得多出或少出。',
    '',
    '知识点：',
    '---',
    blocks,
  ].join('\n');
}

export type { QuestionType };
