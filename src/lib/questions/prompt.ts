import type { QuestionType } from './types';

export type KnowledgePointForQuestion = {
  id: number;
  title: string;
  content: string;
  location: string;
};

const TYPE_HINTS = [
  '- single_choice：单选，answer 为正确选项下标（从 0 开始）',
  '- multiple_choice：多选，answer 为正确选项下标数组（至少两个）',
  '- true_false：判断，answer 为 true / false',
  '- fill_blank：填空，answer 为字符串（多个空可用「；」分隔）',
  '- short_answer：简答，answer 为字符串',
  '- calculation：计算，answer 为字符串（含关键步骤与结果）',
].join('\n');

/** 构造单批习题生成提示词；知识点以批内下标编号，返回时用 kpIndex 关联。 */
export function buildQuestionPrompt(knowledgePoints: KnowledgePointForQuestion[]): string {
  const blocks = knowledgePoints
    .map(
      (point, index) =>
        `[知识点 ${index}] 位置：${point.location}\n标题：${point.title}\n内容：${point.content}`,
    )
    .join('\n---\n');

  return [
    '你是学习习题生成助手。请依据下面给出的知识点，生成用于巩固的练习题。',
    '',
    '只输出 JSON 数组，不要输出任何解释，不要使用 Markdown 代码块。',
    '每个元素的格式：',
    '{"kpIndex": 0, "type": "single_choice", "stem": "题干", "options": ["选项A", "选项B", "选项C", "选项D"], "answer": 0, "explanation": "解析"}',
    '',
    '题型与答案要求：',
    TYPE_HINTS,
    '',
    '其他要求：',
    '1. kpIndex 必须是上面给出的知识点编号之一，不得编造。',
    '2. 选择题 options 为 2-6 个非空字符串；非选择题不要输出 options。',
    '3. 题干自洽、不直接泄露答案；同一个知识点最多 2 题，整批不超过 12 题。',
    '4. explanation 用中文简短说明为什么答案正确，不超过 200 字。',
    '5. 鼓励混合多种题型（单选、多选、判断、填空、简答、计算按知识点特点选择）。',
    '',
    '知识点：',
    '---',
    blocks,
  ].join('\n');
}

export type { QuestionType };
