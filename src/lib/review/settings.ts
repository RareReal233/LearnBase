import { getDb } from '../db';

export const REVIEW_LIMIT_KEY = 'review_daily_limit';
export const DEFAULT_REVIEW_LIMIT = 50;
export const MAX_REVIEW_LIMIT = 500;

/** 每日复习上限存 settings 表，默认 50；非法或缺失时回退默认值。 */
export function readReviewDailyLimit(): number {
  const row = getDb()
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(REVIEW_LIMIT_KEY) as { value: string } | undefined;

  const parsed = Number.parseInt(row?.value ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_REVIEW_LIMIT;
  return Math.min(parsed, MAX_REVIEW_LIMIT);
}

export function saveReviewDailyLimit(limit: number): void {
  getDb()
    .prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(REVIEW_LIMIT_KEY, String(limit));
}

export type ParsedReviewLimit =
  | { ok: true; value: number }
  | { ok: false; error: string };

export function parseReviewDailyLimit(raw: unknown): ParsedReviewLimit {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_REVIEW_LIMIT) {
    return { ok: false, error: `每日复习上限需为 1–${MAX_REVIEW_LIMIT} 的整数。` };
  }
  return { ok: true, value };
}
