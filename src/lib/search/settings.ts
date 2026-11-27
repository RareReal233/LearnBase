import { getDb } from '../db';
import { decryptSecret, encryptSecret } from '../crypto/secret';
import { maskApiKey } from '../ai/settings';

const ENABLED_KEY = 'search_enabled';
const API_KEY = 'search_api_key';

export type SearchSettings = {
  enabled: boolean;
  apiKey: string;
};

/** 联网检索配置：搜索 Key 与 AI Key 同等保密（加密落库、只返回掩码）。 */
export function readSearchSettings(): SearchSettings {
  const rows = getDb()
    .prepare("SELECT key, value FROM settings WHERE key IN ('search_enabled', 'search_api_key')")
    .all() as Array<{ key: string; value: string }>;

  const map = new Map(rows.map((row) => [row.key, row.value]));

  let apiKey = '';
  const rawKey = map.get(API_KEY) ?? '';
  if (rawKey) {
    try {
      apiKey = decryptSecret(rawKey);
    } catch {
      apiKey = '';
    }
  }

  return { enabled: map.get(ENABLED_KEY) === '1', apiKey };
}

export function saveSearchSettings(input: SearchSettings): void {
  const db = getDb();
  const upsert = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );

  const entries: Array<[string, string]> = [
    [ENABLED_KEY, input.enabled ? '1' : '0'],
    [API_KEY, input.apiKey ? encryptSecret(input.apiKey) : ''],
  ];

  db.transaction(() => {
    for (const [key, value] of entries) upsert.run(key, value);
  })();
}

export function getPublicSearchSettings(): {
  enabled: boolean;
  apiKey: string;
  hasApiKey: boolean;
} {
  const settings = readSearchSettings();
  return {
    enabled: settings.enabled,
    apiKey: maskApiKey(settings.apiKey),
    hasApiKey: settings.apiKey.length > 0,
  };
}
