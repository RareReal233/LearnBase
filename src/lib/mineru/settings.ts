import { getDb } from '../db';
import { decryptSecret, encryptSecret } from '../crypto/secret';
import { maskApiKey } from '../ai/settings';

const ENABLED_KEY = 'mineru_enabled';
const TOKEN_KEY = 'mineru_token';

export type MineruSettings = {
  enabled: boolean;
  token: string;
};

/** MinerU Token 与 API Key 同等保密：加密落库、只返回掩码。 */
export function readMineruSettings(): MineruSettings {
  const rows = getDb()
    .prepare("SELECT key, value FROM settings WHERE key IN ('mineru_enabled', 'mineru_token')")
    .all() as Array<{ key: string; value: string }>;

  const map = new Map(rows.map((row) => [row.key, row.value]));

  let token = '';
  const rawToken = map.get(TOKEN_KEY) ?? '';
  if (rawToken) {
    try {
      token = decryptSecret(rawToken);
    } catch {
      token = '';
    }
  }

  return { enabled: map.get(ENABLED_KEY) === '1', token };
}

export function saveMineruSettings(input: MineruSettings): void {
  const db = getDb();
  const upsert = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );

  const entries: Array<[string, string]> = [
    [ENABLED_KEY, input.enabled ? '1' : '0'],
    [TOKEN_KEY, input.token ? encryptSecret(input.token) : ''],
  ];

  db.transaction(() => {
    for (const [key, value] of entries) upsert.run(key, value);
  })();
}

export function getPublicMineruSettings(): {
  enabled: boolean;
  mineru_token: string;
  hasToken: boolean;
} {
  const settings = readMineruSettings();
  return {
    enabled: settings.enabled,
    mineru_token: maskApiKey(settings.token),
    hasToken: settings.token.length > 0,
  };
}
