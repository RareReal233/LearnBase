import { redactSecret } from '../ai/settings';
import { assertSafeOutboundUrl, BlockedOutboundError } from '../http/outbound';
import { readSearchSettings } from './settings';

/**
 * 联网检索（Tavily）。红线：query 只允许包含科目名、章节标题等派生文本，
 * 禁止携带资料原文；日志与错误回显统一经过 redactSecret。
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

const DEFAULT_ENDPOINT = 'https://api.tavily.com/search';
const TIMEOUT_MS = 15_000;
const MAX_SNIPPET_LENGTH = 240;

function endpoint(): string {
  const override = process.env.TAVILY_SEARCH_ENDPOINT?.trim();
  return override || DEFAULT_ENDPOINT;
}

export function isSearchConfigured(): boolean {
  const settings = readSearchSettings();
  return settings.enabled && settings.apiKey.length > 0;
}

/** 调用 Tavily 搜索；只返回标题、URL 与摘要。 */
export async function searchWeb(
  query: string,
  options: { maxResults?: number } = {},
): Promise<WebSearchResult[]> {
  const settings = readSearchSettings();
  if (!settings.enabled) {
    throw new SearchError('联网检索未开启。', 'disabled');
  }
  if (!settings.apiKey) {
    throw new SearchError('联网检索未配置 API Key。', 'missing_key');
  }

  const trimmed = query.trim();
  if (!trimmed) return [];

  const url = endpoint();
  try {
    await assertSafeOutboundUrl(url);
  } catch (error) {
    if (error instanceof BlockedOutboundError) {
      throw new SearchError(error.message, 'unsafe');
    }
    throw new SearchError('检索服务地址校验失败。', 'unsafe');
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        query: trimmed,
        max_results: Math.min(10, Math.max(1, options.maxResults ?? 5)),
        search_depth: 'basic',
        include_answer: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new SearchError(
      redactSecret(
        isTimeout ? `联网检索超时（${TIMEOUT_MS}ms）。` : `无法连接检索服务：${reason}`,
        settings.apiKey,
      ),
      'request',
    );
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const snippet = redactSecret(body.slice(0, 200), settings.apiKey);
    throw new SearchError(
      `检索服务返回 HTTP ${response.status}${snippet ? `：${snippet}` : ''}`,
      'request',
    );
  }

  const data = (await response.json().catch(() => null)) as
    | { results?: Array<{ title?: unknown; url?: unknown; content?: unknown }> }
    | null;

  if (!data || !Array.isArray(data.results)) {
    throw new SearchError('检索服务返回内容格式不正确。', 'request');
  }

  const results: WebSearchResult[] = [];
  for (const item of data.results) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title ?? '').trim();
    const resultUrl = String(item.url ?? '').trim();
    if (!title || !/^https?:\/\//i.test(resultUrl)) continue;
    results.push({
      title: title.slice(0, 160),
      url: resultUrl.slice(0, 500),
      snippet: String(item.content ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_SNIPPET_LENGTH),
    });
  }

  return results;
}
