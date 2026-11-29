/** 考试相关的共享类型与展示辅助（纯模块，可被客户端组件安全引入）。 */

import type { QuestionAnswer, QuestionType } from '../questions/types';

export type ExamStatus = 'draft' | 'ongoing' | 'finished';

/** 客观题自动判分结果；主观题（问答/计算）固定为 pending。 */
export type ExamItemAutoResult = 'correct' | 'wrong' | 'pending';

/** 用户改判结果；未改判时为 null（此时以 AI 评分或待评为准）。 */
export type ExamItemFinalResult = 'correct' | 'wrong' | null;

export const EXAM_STATUS_LABELS: Record<ExamStatus, string> = {
  draft: '未开始',
  ongoing: '进行中',
  finished: '已结束',
};

/** 组卷候选（仅已发布题目）。 */
export type ExamCandidate = {
  id: number;
  documentId: number;
  filename: string;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  location: string;
};

export type ExamItemView = {
  id: number;
  questionId: number;
  ordinal: number;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  /** 考试结束后才返回参考答案，未结束时为 null。 */
  answer: QuestionAnswer | null;
  explanation: string | null;
  location: string;
  filename: string | null;
  kpTitle: string;
  userAnswer: QuestionAnswer | null;
  autoResult: ExamItemAutoResult;
  aiScore: number | null;
  aiReason: string | null;
  finalResult: ExamItemFinalResult;
  finalScore: number | null;
};

export type ExamSummary = {
  id: number;
  title: string;
  scopeDocumentId: number | null;
  scopeFilename: string | null;
  status: ExamStatus;
  durationSeconds: number | null;
  startedAt: string | null;
  submittedAt: string | null;
  autoScore: number | null;
  finalScore: number | null;
  createdAt: string;
  questionCount: number;
  /** 已交卷但仍未评分（无 AI 分数且未改判）的主观题数量。 */
  pendingCount: number;
};

export type ExamDetail = {
  exam: ExamSummary;
  items: ExamItemView[];
};

/** 判断某题是否已有作答（空字符串与空数组视为未答）。 */
export function isExamAnswerAnswered(value: QuestionAnswer | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** 每题 1 分；主观题可保留一位小数。 */
export function formatExamScore(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function formatExamDuration(seconds: number | null): string {
  if (!seconds) return '不限时';
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`;
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

/** 剩余时间格式化为 mm:ss（超过 1 小时为 h:mm:ss）。 */
export function formatRemainingTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const rest = safe % 60;
  const two = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${two(minutes)}:${two(rest)}` : `${two(minutes)}:${two(rest)}`;
}
