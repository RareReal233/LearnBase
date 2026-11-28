import { redactSecret } from '../ai/settings';
import { assertSafeOutboundUrl, BlockedOutboundError } from '../http/outbound';
import {
  SEARCH_CHANNEL_HINT,
  readSearchSettings,
  resolveDeepSeekSearchConfig,
  resolveSearchChannel,
  type DeepSeekSearchConfig,
} from './settings';

/**
 * 联网检索（Tavily 优先，回退 DeepSeek Search API）。
 * 红线：query 只允许包含科目名、章节标题等派生文本，禁止携带资料原文；
 * 日志与错误回显统一经过 redactSecret。
 */

export type WebSearchResult = {
  title: string;
  url: string;
  snippet: string;
};

export type SearchErrorCode = 'disabled' | 'missing_key' | 'unsafe' | 'request';

export class SearchError extends Error {
  code: SearchErrorCode;

  constructor(message: string, code: SearchErrorCode) {
    super(message);
    this.name = 'SearchError';
    this.code = code;
  }
}

const TAVILY_DEFAULT_ENDPOINT = 'https://api.tavily.com/search';
const DEEPSEEK_DEFAULT_ENDPOINT = 'https://api.deepseek.com/v1/tools/search';
const TIMEOUT_MS = 15_000;
const MAX_SNIPPET_LENGTH = 240;

function tavilyEndpoint(): string {
  const override = process.env.TAVILY_SEARCH_ENDPOINT?.trim();
  return override || TAVILY_DEFAULT_ENDPOINT;
}

/** 以 AI Base URL 的源拼接官方 Search 端点；本地验收可用环境变量覆盖。 */
function deepSeekEndpoint(baseUrl: string): string {
  const override = process.env.DEEPSEEK_SEARCH_ENDPOINT?.trim();
  if (override) return override;
  try {
    return `${new URL(baseUrl).origin}/v1/tools/search`;
  } catch {
    return DEEPSEEK_DEFAULT_ENDPOINT;
  }
}

function unknownToArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    : [];
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 两条通道统一归一化：过滤非法 URL、标题与摘要截断规则一致。 */
function normalizeResults(
  items: Array<Record<string, unknown>>,
  snippetKeys: string[],
): WebSearchResult[] {
  const results: WebSearchResult[] = [];

  for (const item of items) {
    const title = String(item.title ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const url = String(item.url ?? '').trim();
    if (!title || !isValidHttpUrl(url)) continue;

    const rawSnippet =
      snippetKeys
        .map((key) => item[key])
        .find((value): value is string => typeof value === 'string' && value.trim().length > 0) ?? '';
    const snippet = String(rawSnippet)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_SNIPPET_LENGTH);

    results.push({
      title: title.slice(0, 160),
      url: url.slice(0, 500),
      snippet,
    });
  }

  return results;
}

async function assertSearchEndpoint(url: string): Promise<void> {
  try {
    await assertSafeOutboundUrl(url);
  } catch (error) {
    if (error instanceof BlockedOutboundError) {
      throw new SearchError(error.message, 'unsafe');
    }
    throw new SearchError('检索服务地址校验失败。', 'unsafe');
  }
}

function requestFailureMessage(
  error: unknown,
  apiKey: string,
  label: string,
): SearchError {
  const reason = error instanceof Error ? error.message : String(error);
  const isTimeout =
    error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
  return new SearchError(
    redactSecret(
      isTimeout
        ? `${label}检索超时（${TIMEOUT_MS}ms）。`
        : `无法连接${label}检索服务：${reason}`,
      apiKey,
    ),
    'request',
  );
}

async function readSearchResponse(
  response: Response,
  apiKey: string,
  snippetKeys: string[],
): Promise<WebSearchResult[]> {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const snippet = redactSecret(body.slice(0, 200), apiKey);
    throw new SearchError(
      `检索服务返回 HTTP ${response.status}${snippet ? `：${snippet}` : ''}`,
      'request',
    );
  }

  const data = (await response.json().catch(() => null)) as { results?: unknown } | null;
  if (!data || !Array.isArray(data.results)) {
    throw new SearchError('检索服务返回内容格式不正确。', 'request');
  }

  return normalizeResults(unknownToArray(data.results), snippetKeys);
}

async function searchTavily(
  query: string,
  apiKey: string,
  maxResults: number,
): Promise<WebSearchResult[]> {
  const url = tavilyEndpoint();
  await assertSearchEndpoint(url);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        max_results: maxResults,
        search_depth: 'basic',
        include_answer: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw requestFailureMessage(error, apiKey, '联网');
  }

  return readSearchResponse(response, apiKey, ['content']);
}

async function searchDeepSeek(
  query: string,
  config: DeepSeekSearchConfig,
  maxResults: number,
): Promise<WebSearchResult[]> {
  const url = deepSeekEndpoint(config.baseUrl);
  await assertSearchEndpoint(url);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        query: query.slice(0, 128),
        count: maxResults,
        need_content: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw requestFailureMessage(error, config.apiKey, 'DeepSeek');
  }

  // 官方字段：results[].title / url / snippet / summary；snippet 为空时回退 summary。
  return readSearchResponse(response, config.apiKey, ['snippet', 'summary']);
}

export function isSearchConfigured(): boolean {
  return resolveSearchChannel() !== null;
}

/** 调用当前可用通道搜索；只返回标题、URL 与摘要。 */
export async function searchWeb(
  query: string,
  options: { maxResults?: number } = {},
): Promise<WebSearchResult[]> {
  const settings = readSearchSettings();
  const maxResults = Math.min(10, Math.max(1, options.maxResults ?? 5));

  const trimmed = query.trim();
  if (!trimmed) return [];

  const tavilyKey = settings.enabled ? settings.apiKey : '';
  if (tavilyKey) {
    return searchTavily(trimmed, tavilyKey, maxResults);
  }

  const deepseek = resolveDeepSeekSearchConfig();
  if (deepseek) {
    return searchDeepSeek(trimmed, deepseek, maxResults);
  }

  if (!settings.enabled) {
    throw new SearchError(
      '联网检索未开启，且当前没有可用的 Tavily 或 DeepSeek 通道。',
      'disabled',
    );
  }

  throw new SearchError(`联网检索未配置。${SEARCH_CHANNEL_HINT}。`, 'missing_key');
}