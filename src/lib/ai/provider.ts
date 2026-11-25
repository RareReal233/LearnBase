import { findPreset, resolveProtocol } from './providers';
import { maskApiKey, readStoredAISettings, redactSecret } from './settings';
import { assertSafeOutboundUrl, BlockedOutboundError } from '../http/outbound';
import type { AIProtocol, AITestResult, PublicAISettings, ResolvedAIConfig } from './types';

export type { AITestResult, PublicAISettings, ResolvedAIConfig } from './types';

/**
 * AI 能力边界（Stage 0.5）：
 * 只做配置与连通性测试，不做知识点抽取、不做习题生成。
 * 测试固定发送合成文本 `ping`，用户导入的资料不会发往任何外部服务。
 */

/** 配置缺失或非法。 */
export class AIConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIConfigError';
  }
}

/** 请求层失败，携带 HTTP 状态码（可为空表示网络层错误）。 */
export class AIRequestError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AIRequestError';
    this.status = status;
  }
}

/** 连通性测试固定使用的合成文本。 */
export const SMOKE_PROMPT = 'ping';

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TEST_TOKENS = 16;

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function assertHttpUrl(baseUrl: string, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new AIConfigError(`${label} 不是合法 URL：${baseUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AIConfigError(`${label} 只接受 http:// 或 https:// 协议。`);
  }
}

function readEnvAIConfig(env: NodeJS.ProcessEnv): ResolvedAIConfig | null {
  const baseUrl = env.AI_BASE_URL?.trim();
  const model = env.AI_MODEL?.trim();
  const apiKey = env.AI_API_KEY?.trim();

  if (!baseUrl || !model || !apiKey) return null;

  return {
    provider: 'custom',
    protocol: 'openai',
    baseUrl: stripTrailingSlash(baseUrl),
    model,
    apiKey,
    source: 'env',
  };
}

/**
 * 解析顺序：数据库配置 → .env → 抛错。
 * DB 优先保证「界面保存的配置」即时生效，.env 仅作为无 DB 配置时的兼容回退。
 */
export function loadAIConfig(env: NodeJS.ProcessEnv = process.env): ResolvedAIConfig {
  const stored = readStoredAISettings();
  if (stored) {
    assertHttpUrl(stored.baseUrl, '数据库中的 Base URL');
    return {
      provider: stored.provider,
      protocol: resolveProtocol(stored.provider),
      baseUrl: stored.baseUrl,
      model: stored.model,
      apiKey: stored.apiKey,
      source: 'db',
    };
  }

  const envConfig = readEnvAIConfig(env);
  if (envConfig) {
    assertHttpUrl(envConfig.baseUrl, 'AI_BASE_URL');
    return envConfig;
  }

  const missing: string[] = [];
  if (!env.AI_BASE_URL?.trim()) missing.push('AI_BASE_URL');
  if (!env.AI_MODEL?.trim()) missing.push('AI_MODEL');
  if (!env.AI_API_KEY?.trim()) missing.push('AI_API_KEY');

  throw new AIConfigError(
    `缺少 AI 配置（${missing.join('、')}）。请先在 /settings 页面保存模型配置，或在 .env 中补齐后重试。`,
  );
}

/** 供 /settings 页面与 GET /api/settings 使用：Key 永远只返回掩码。 */
export function getPublicAISettings(env: NodeJS.ProcessEnv = process.env): PublicAISettings {
  const stored = readStoredAISettings();
  if (stored) {
    return {
      provider: stored.provider,
      baseUrl: stored.baseUrl,
      model: stored.model,
      apiKey: maskApiKey(stored.apiKey),
      hasApiKey: stored.apiKey.length > 0,
      updatedAt: stored.updatedAt,
      source: 'db',
    };
  }

  const envConfig = readEnvAIConfig(env);
  if (envConfig) {
    return {
      provider: envConfig.provider,
      baseUrl: envConfig.baseUrl,
      model: envConfig.model,
      apiKey: maskApiKey(envConfig.apiKey),
      hasApiKey: true,
      updatedAt: '',
      source: 'env',
    };
  }

  const preset = findPreset('openai');
  return {
    provider: 'openai',
    baseUrl: preset?.baseUrl ?? 'https://api.openai.com/v1',
    model: preset?.defaultModel ?? 'gpt-4o-mini',
    apiKey: '',
    hasApiKey: false,
    updatedAt: '',
    source: 'default',
  };
}

type PreparedRequest = {
  url: string;
  headers: Record<string, string>;
  body: string;
};

function prepareRequest(
  config: Pick<ResolvedAIConfig, 'protocol' | 'baseUrl' | 'model' | 'apiKey'>,
  prompt: string,
  maxTokens: number,
): PreparedRequest {
  const baseUrl = stripTrailingSlash(config.baseUrl);

  if (config.protocol === 'anthropic') {
    return {
      url: `${baseUrl}/messages`,
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: prompt }],
      }),
    };
  }

  if (config.protocol === 'gemini') {
    return {
      // Key 放在请求头而不是 query string，避免 URL 进入日志时泄漏。
      url: `${baseUrl}/models/${encodeURIComponent(config.model)}:generateContent`,
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': config.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature: 0 },
      }),
    };
  }

  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;

  return {
    url: `${baseUrl}/chat/completions`,
    headers,
    body: JSON.stringify({
      model: config.model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: maxTokens,
      temperature: 0,
      stream: false,
    }),
  };
}

function extractReplyText(protocol: AIProtocol, data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;

  if (protocol === 'anthropic') {
    const content = record.content;
    if (!Array.isArray(content)) return null;
    const text = content
      .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
        ? (part as { text: string }).text
        : ''))
      .join('')
      .trim();
    return text || null;
  }

  if (protocol === 'gemini') {
    const candidates = record.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const parts = (candidates[0] as { content?: { parts?: unknown } } | undefined)?.content?.parts;
    if (!Array.isArray(parts)) return null;
    const text = parts
      .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
        ? (part as { text: string }).text
        : ''))
      .join('')
      .trim();
    return text || null;
  }

  const choices = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const message = (choices[0] as { message?: { content?: unknown } } | undefined)?.message;
  if (!message) return null;

  if (typeof message.content === 'string') return message.content.trim() || null;
  if (Array.isArray(message.content)) {
    const text = message.content
      .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
        ? (part as { text: string }).text
        : ''))
      .join('')
      .trim();
    return text || null;
  }

  return null;
}

export type CompletionResult = {
  text: string;
  status: number;
  latencyMs: number;
};

/**
 * 发送一次最小补全请求。失败抛出 AIRequestError（含状态码，且已剔除 Key）。
 */
export async function requestCompletion(
  config: Pick<ResolvedAIConfig, 'protocol' | 'baseUrl' | 'model' | 'apiKey'>,
  prompt: string,
  options: { maxTokens?: number; timeoutMs?: number } = {},
): Promise<CompletionResult> {
  // 默认值仍为测试用的小额度；上限放宽以支持知识点抽取等长输出场景。
  const maxTokens = Math.min(options.maxTokens ?? MAX_TEST_TOKENS, 4096);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const request = prepareRequest(config, prompt, maxTokens);

  // 请求前做 SSRF 防护：拒绝云元数据/链路本地地址，并校验 DNS 解析结果。
  try {
    await assertSafeOutboundUrl(request.url);
  } catch (error) {
    if (error instanceof BlockedOutboundError) {
      throw new AIRequestError(error.message);
    }
    throw new AIRequestError('出于安全考虑，已拒绝访问该地址。');
  }

  const started = Date.now();

  let response: Response;
  try {
    response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new AIRequestError(
      isTimeout
        ? `请求超时（${timeoutMs}ms），请检查 Base URL 与网络连通性。`
        : `无法连接 AI 接口 ${stripTrailingSlash(config.baseUrl)}：${redactSecret(reason, config.apiKey)}`,
    );
  }

  const latencyMs = Date.now() - started;
  const rawBody = await response.text().catch(() => '');

  if (!response.ok) {
    const snippet = redactSecret(rawBody.slice(0, 300), config.apiKey);
    throw new AIRequestError(
      `接口返回 HTTP ${response.status}${snippet ? `：${snippet}` : ''}`,
      response.status,
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(rawBody);
  } catch {
    throw new AIRequestError('接口返回内容不是合法 JSON，请确认所选协议与 Base URL 是否匹配。', response.status);
  }

  const text = extractReplyText(config.protocol, data);
  if (!text) {
    throw new AIRequestError('接口返回内容为空，或响应格式与所选协议不匹配。', response.status);
  }

  return { text, status: response.status, latencyMs };
}

/** 测试连接：永不抛错，统一返回结果结构。 */
export async function testAIConnection(config: ResolvedAIConfig): Promise<AITestResult> {
  const started = Date.now();
  try {
    const result = await requestCompletion(config, SMOKE_PROMPT, { maxTokens: MAX_TEST_TOKENS });
    return {
      ok: true,
      latencyMs: result.latencyMs,
      status: result.status,
      reply: result.text.slice(0, 200),
    };
  } catch (error) {
    const latencyMs = Date.now() - started;
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      latencyMs,
      status: error instanceof AIRequestError ? error.status : undefined,
      error: redactSecret(message, config.apiKey),
    };
  }
}

/** 冒烟脚本入口：复用同一套配置解析与请求逻辑。 */
export async function pingAI(options: { timeoutMs?: number } = {}): Promise<string> {
  const config = loadAIConfig();
  const result = await requestCompletion(config, SMOKE_PROMPT, {
    maxTokens: MAX_TEST_TOKENS,
    timeoutMs: options.timeoutMs,
  });
  return result.text;
}
