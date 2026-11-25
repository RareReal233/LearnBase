import type { QuestionType } from '../questions/types';

/** 文本类答案归一化：忽略空白、大小写与常见中英文标点。 */
export function normalizeTextAnswer(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[，。；;、,.:：!！?？"'“”‘’()（）\[\]【】]/g, '');
}

/**
 * 客观题判分；简答 / 计算返回 null（需自评）。
 * 用户答案结构不合法时同样返回 null，由调用方按 400 处理。
 */
export function gradeObjectiveAnswer(
  type: QuestionType,
  correct: unknown,
  user: unknown,
): boolean | null {
  if (type === 'single_choice') {
    if (typeof correct !== 'number') return null;
    if (typeof user !== 'number' || !Number.isInteger(user)) return null;
    return correct === user;
  }

  if (type === 'multiple_choice') {
    if (!Array.isArray(correct)) return null;
    if (!Array.isArray(user)) return null;
    if (!user.every((item) => typeof item === 'number' && Number.isInteger(item))) return null;

    const userSet = [...new Set(user as number[])].sort((a, b) => a - b);
    const correctSet = [...new Set(correct as number[])].sort((a, b) => a - b);
    if (userSet.length !== correctSet.length) return false;
    return userSet.every((value, index) => value === correctSet[index]);
  }

  if (type === 'true_false') {
    return typeof correct === 'boolean' && typeof user === 'boolean' ? correct === user : null;
  }

  if (type === 'fill_blank') {
    if (typeof correct !== 'string' || typeof user !== 'string') return null;
    return normalizeTextAnswer(correct) === normalizeTextAnswer(user);
  }

  return null;
}

export function requiresSelfGrading(type: QuestionType): boolean {
  return type === 'short_answer' || type === 'calculation';
}
