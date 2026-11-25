import { getDb } from '../db';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '../crypto/secret';
import { isBlockedHostname, isBlockedIp, stripIpv6Brackets } from '../http/outbound';
import { findPreset } from './providers';

/** 本地保存的 AI 配置（api_key 原文仅存在于本机 SQLite）。 */
export type StoredAISettings = {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  updatedAt: string;
};

export type AISettingsInput = {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
};

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function readStoredAISettings(): StoredAISettings | null {
  const rows = getDb()
    .prepare(
      `SELECT key, value FROM settings
        WHERE key IN ('provider', 'base_url', 'model', 'api_key', 'updated_at')`,
    )
    .all() as Array<{ key: string; value: string }>;

  if (rows.length === 0) return null;

  const values = new Map(rows.map((row) => [row.key, row.value]));
  const provider = values.get('provider')?.trim() ?? '';
  const baseUrl = values.get('base_url')?.trim() ?? '';
  const model = values.get('model')?.trim() ?? '';

  // 配置不完整视为「未配置」，由调用方回退到 .env。
  if (!provider || !baseUrl || !model) return null;

  const rawApiKey = values.get('api_key') ?? '';
  let apiKey = '';

  if (rawApiKey) {
    try {
      apiKey = decryptSecret(rawApiKey);
    } catch {
      // 密钥文件丢失或密文损坏：按未配置处理，让用户重新填写，避免页面直接崩溃。
      apiKey = '';
    }

    // 历史明文平滑迁移为密文（只写一次，失败不影响本次读取）。
    if (apiKey && !isEncryptedSecret(rawApiKey)) {
      try {
        getDb()
          .prepare("UPDATE settings SET value = ? WHERE key = 'api_key'")
          .run(encryptSecret(apiKey));
      } catch {
        // 忽略迁移失败
      }
    }
  }

  return {
    provider,
    baseUrl,
    model,
    apiKey,
    updatedAt: values.get('updated_at') ?? '',
  };
}

export function saveStoredAISettings(input: AISettingsInput): StoredAISettings {
  const db = getDb();
  const updatedAt = new Date().toISOString();

  const entries: Array<[string, string]> = [
    ['provider', input.provider],
    ['base_url', input.baseUrl],
    ['model', input.model],
    // 静态加密后再落库，数据库文件被单独拷走时不直接暴露 Key。
    ['api_key', encryptSecret(input.apiKey)],
    ['updated_at', updatedAt],
  ];

  const upsert = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );

  db.transaction(() => {
    for (const [key, value] of entries) {
      upsert.run(key, value);
    }
  })();

  return { ...input, updatedAt };
}

/** 只暴露可辨识片段，例如 sk-***abcd；短 Key 直接全部遮蔽。 */
export function maskApiKey(apiKey: string): string {
  if (!apiKey) return '';
  if (apiKey.length <= 8) return '***';
  return `${apiKey.slice(0, 3)}***${apiKey.slice(-4)}`;
}

/** 任何返回给浏览器或写入日志的文本都要先经过这里，防止 Key 泄漏。 */
export function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join('***');
}

export type ParseSettingsResult =
  | { ok: true; value: AISettingsInput }
  | { ok: false; error: string };

/**
 * 校验来自浏览器的配置输入。
 * `requireApiKey: false` 用于「测试连接」和「保存时沿用已保存 Key」这两种场景。
 */
export function parseAISettingsInput(
  raw: unknown,
  options: { requireApiKey?: boolean } = {},
): ParseSettingsResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: '请求体必须是 JSON 对象。' };
  }

  const input = raw as Record<string, unknown>;
  const provider = typeof input.provider === 'string' ? input.provider.trim() : '';
  if (!provider) return { ok: false, error: '请选择服务商。' };

  const preset = findPreset(provider);
  if (!preset) return { ok: false, error: `未知的服务商预设：${provider}。` };

  const baseUrl = typeof input.baseUrl === 'string' ? stripTrailingSlash(input.baseUrl.trim()) : '';
  if (!baseUrl) return { ok: false, error: 'Base URL 不能为空。' };

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    return { ok: false, error: 'Base URL 不是合法 URL。' };
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return { ok: false, error: 'Base URL 只接受 http:// 或 https:// 协议。' };
  }

  // 保存阶段先拦掉字面量形式的元数据/链路本地地址；域名解析结果在请求前再校验。
  const hostname = stripIpv6Brackets(parsedUrl.hostname);
  if (isBlockedHostname(hostname) || isBlockedIp(hostname)) {
    return { ok: false, error: '出于安全考虑，Base URL 不能指向云元数据地址或链路本地地址。' };
  }

  const model = typeof input.model === 'string' ? input.model.trim() : '';
  if (!model) return { ok: false, error: '模型名不能为空。' };

  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (options.requireApiKey !== false && !apiKey && !preset.keyOptional) {
    return { ok: false, error: `${preset.label} 需要填写 API Key。` };
  }

  return { ok: true, value: { provider, baseUrl, model, apiKey } };
}

/**
 * 表单里 Key 留空时沿用已保存的 Key（仅当服务商一致），
 * 避免用户为了重测/改模型而重新粘贴 Key。
 */
export function resolveApiKeyFor(
  input: Pick<AISettingsInput, 'provider' | 'apiKey'>,
  stored: StoredAISettings | null = readStoredAISettings(),
): string {
  if (input.apiKey) return input.apiKey;
  if (stored && stored.provider === input.provider && stored.apiKey) return stored.apiKey;
  return '';
}
