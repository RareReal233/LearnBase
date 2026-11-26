/** 本地时区的「今天 / 明天」边界，避免直接按 UTC 截断导致跨日错位。 */
export function startOfLocalDay(date: Date = new Date()): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}
