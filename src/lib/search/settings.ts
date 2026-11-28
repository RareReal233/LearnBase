import { getDb } from '../db';
import { decryptSecret, encryptSecret } from '../crypto/secret';
import { loadAIConfig } from '../ai/provider';
import { maskApiKey } from '../ai/settings';
import type { SearchChannel } from './channel';

export type { SearchChannel } from './channel';
export { SEARCH_CHANNEL_HINT, searchChannelBadgeLabel, searchChannelLabel } from './channel';

const ENABLED_KEY = 'search_enabled';
const API_KEY = 'search_api_key';

export type SearchSettings = {
  enabled: boolean;
  apiKey: string;
};

export type DeepSeekSearchConfig = {
  baseUrl: string;
  apiKey: string;
};

/**
 * 复用 AI 配置识别 DeepSeek：DB 配置看 provider，.env 配置看 Base URL 主机。
 * 只读取配置，不发送任何请求。
 */
export function resolveDeepSeekSearchConfig(
  env: NodeJS.ProcessEnv = process.env,
): DeepSeekSearchConfig | null {
  try {
    const config = loadAIConfig(env);
    if (!config.apiKey) return null;

    let host = '';
    try {
      host = new URL(config.baseUrl).hostname.toLowerCase();
    } catch {
      return null;
    }

    const isDeepSeek =
      config.provider === 'deepseek' || host === 'api.deepseek.com' || host.endsWith('.deepseek.com');

    return isDeepSeek ? { baseUrl: config.baseUrl, apiKey: config.apiKey } : null;
  } catch {
    return null;
  }
}

/** Tavily 需要显式启用并配置 Key；DeepSeek 只要模型服务商为 DeepSeek 且有 Key 即可用。 */
export function resolveSearchChannel(): SearchChannel | null {
  const settings = readSearchSettings();
  if (settings.enabled && settings.apiKey.length > 0) return 'tavily';
  if (resolveDeepSeekSearchConfig()) return 'deepseek';
  return null;
}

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

export type PublicSearchSettings = {
  enabled: boolean;
  apiKey: string;
  hasApiKey: boolean;
  channel: SearchChannel | null;
  tavilyConfigured: boolean;
  deepseekConfigured: boolean;
};

export function getPublicSearchSettings(): PublicSearchSettings {
  const settings = readSearchSettings();
  const deepseek = resolveDeepSeekSearchConfig();
  const tavilyConfigured = settings.enabled && settings.apiKey.length > 0;

  return {
    enabled: settings.enabled,
    apiKey: maskApiKey(settings.apiKey),
    hasApiKey: settings.apiKey.length > 0,
    channel: tavilyConfigured ? 'tavily' : deepseek ? 'deepseek' : null,
    tavilyConfigured,
    deepseekConfigured: Boolean(deepseek),
  };
}
