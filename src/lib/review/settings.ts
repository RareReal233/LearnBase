import { getDb } from '../db';

/** 分项上限：到期卡与新卡分别计数（Stage 2.11 起）。 */
export const REVIEW_DUE_LIMIT_KEY = 'review_due_limit';
export const REVIEW_NEW_LIMIT_KEY = 'review_new_limit';
/** Stage 2.11 之前的单一每日上限，仅作为旧库回退值。 */
export const LEGACY_REVIEW_LIMIT_KEY = 'review_daily_limit';
export const DEFAULT_REVIEW_LIMIT = 50;
export const MAX_REVIEW_LIMIT = 500;

export type ReviewLimits = { due: number; new: number };

function readSettingNumber(key: string): number | null {
  const row = getDb()
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(key) as { value: string } | undefined;

  const parsed = Number.parseInt(row?.value ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(parsed, MAX_REVIEW_LIMIT);
}

/**
 * 读取到期卡/新卡每日上限。
 * 旧库只有 review_daily_limit 时，两项都回退到该值，保持原行为。
 */
export function readReviewLimits(): ReviewLimits {
  const legacy = readSettingNumber(LEGACY_REVIEW_LIMIT_KEY) ?? DEFAULT_REVIEW_LIMIT;
  return {
    due: readSettingNumber(REVIEW_DUE_LIMIT_KEY) ?? legacy,
    new: readSettingNumber(REVIEW_NEW_LIMIT_KEY) ?? legacy,
  };
}

export function saveReviewLimits(limits: ReviewLimits): void {
  const db = getDb();
  const upsert = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
  upsert.run(REVIEW_DUE_LIMIT_KEY, String(limits.due));
  upsert.run(REVIEW_NEW_LIMIT_KEY, String(limits.new));
}

export type ParsedReviewLimit =
  | { ok: true; value: number }
  | { ok: false; error: string };

export function parseReviewLimit(raw: unknown, label: string): ParsedReviewLimit {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_REVIEW_LIMIT) {
    return { ok: false, error: `${label}需为 1–${MAX_REVIEW_LIMIT} 的整数。` };
  }
  return { ok: true, value };
}
