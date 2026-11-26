/** 习题相关的共享类型与展示辅助（纯模块，可被客户端组件安全引入）。 */

export const QUESTION_TYPES = [
  'single_choice',
  'multiple_choice',
  'true_false',
  'fill_blank',
  'short_answer',
  'calculation',
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: '单选',
  multiple_choice: '多选',
  true_false: '判断',
  fill_blank: '填空',
  short_answer: '问答',
  calculation: '计算',
};

export function isQuestionType(value: unknown): value is QuestionType {
  return typeof value === 'string' && (QUESTION_TYPES as readonly string[]).includes(value);
}

export function isChoiceType(type: QuestionType): boolean {
  return type === 'single_choice' || type === 'multiple_choice';
}

/** 选择题存选项下标，判断题存布尔，其余存文本。 */
export type QuestionAnswer = number | number[] | boolean | string;

export type QuestionDraft = {
  knowledgePointId: number;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
};

export type QuestionView = QuestionDraft & {
  id: number;
  status: string;
  createdAt: string;
  kpTitle: string;
};

export function formatAnswer(question: {
  type: QuestionType;
  options: string[] | null;
  answer: QuestionAnswer;
}): string {
  const { type, options, answer } = question;

  if (type === 'single_choice' && options && typeof answer === 'number') {
    return `${String.fromCharCode(65 + answer)}. ${options[answer] ?? ''}`;
  }
  if (type === 'multiple_choice' && options && Array.isArray(answer)) {
    return answer
      .map((index) => `${String.fromCharCode(65 + index)}. ${options[index] ?? ''}`)
      .join('；');
  }
  if (type === 'true_false') {
    return answer === true ? '正确' : answer === false ? '错误' : String(answer);
  }
  return typeof answer === 'string' ? answer : JSON.stringify(answer);
}
