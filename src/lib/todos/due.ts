export type TodoDueTone = 'danger' | 'warning' | 'accent' | 'neutral';

export type TodoDueInfo = {
  /** 距截止日期的天数：负数表示逾期。 */
  diffDays: number | null;
  label: string;
  tone: TodoDueTone;
};

/** 把 YYYY-MM-DD 解析成本地日期的零点；非法日期返回 null。 */
export function parseDueDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/** 待办倒计时文案：今天 / 明天 / N 天后 / 逾期 N 天 / 无截止日期。 */
export function describeTodoDue(dueDate: string | null, now: Date = new Date()): TodoDueInfo {
  if (!dueDate) return { diffDays: null, label: '无截止日期', tone: 'neutral' };

  const target = parseDueDate(dueDate);
  if (!target) return { diffDays: null, label: '无截止日期', tone: 'neutral' };

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);

  if (diffDays < 0) {
    return { diffDays, label: `逾期 ${-diffDays} 天`, tone: 'danger' };
  }
  if (diffDays === 0) return { diffDays, label: '今天', tone: 'warning' };
  if (diffDays === 1) return { diffDays, label: '明天', tone: 'accent' };
  return { diffDays, label: `${diffDays} 天后`, tone: 'neutral' };
}
