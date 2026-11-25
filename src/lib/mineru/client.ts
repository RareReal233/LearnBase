import { assertSafeOutboundUrl } from '../http/outbound';
import { MINERU_MAX_FILE_SIZE, MINERU_MAX_PAGES } from './constants';
import type { MineruJobState } from './jobs';

/**
 * MinerU 云端解析客户端（mineru.net/doc/docs/）。
 * 注意：批量任务查询端点为按官方「批量小节」整理的假设：
 *   GET /api/v4/extract-results/batch/{batch_id} -> data.extract_result[0]
 */

export const MINERU_API_BASE = 'https://mineru.net/api/v4';

export { MINERU_MAX_FILE_SIZE, MINERU_MAX_PAGES };

export class MineruError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'MineruError';
    this.status = status;
  }
}

function redact(text: string, token: string): string {
  return token ? text.split(token).join('***') : text;
}

async function requestJson(
  url: string,
  init: RequestInit,
  token: string,
  timeoutMs = 60_000,
): Promise<Record<string, unknown>> {
  try {
    await assertSafeOutboundUrl(url);
  } catch (error) {
    throw new MineruError(error instanceof Error ? error.message : 'MinerU 地址不可访问。');
  }

  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new MineruError(`无法连接 MinerU：${redact(reason, token)}`);
  }

  const text = await response.text().catch(() => '');

  if (!response.ok) {
    throw new MineruError(
      `MinerU 返回 HTTP ${response.status}：${redact(text.slice(0, 300), token)}`,
      response.status,
    );
  }

  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new MineruError('MinerU 返回内容不是合法 JSON。', response.status);
  }
}

export type MineruRemoteStatus = {
  state: MineruJobState;
  extracted?: number;
  total?: number;
  errMsg?: string;
  zipUrl?: string;
};

function normalizeState(value: unknown): MineruJobState {
  if (value === 'pending' || value === 'running' || value === 'converting' || value === 'done' || value === 'failed') {
    return value;
  }
  return 'running';
}

/** 申请批量上传链接。 */
export async function requestMineruUpload(
  token: string,
  filename: string,
  dataId: string,
): Promise<{ batchId: string; uploadUrl: string }> {
  const payload = {
    files: [{ name: filename, data_id: dataId, is_ocr: true }],
    model_version: 'vlm',
    language: 'ch',
  };

  const body = await requestJson(
    `${MINERU_API_BASE}/file-urls/batch`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    },
    token,
  );

  if (body.code !== 0) {
    throw new MineruError(`MinerU 拒绝请求：${redact(String(body.msg ?? 'unknown'), token)}`);
  }

  const data = body.data as { batch_id?: unknown; file_urls?: unknown } | undefined;
  const batchId = typeof data?.batch_id === 'string' ? data.batch_id : '';
  const uploadUrl = Array.isArray(data?.file_urls) && typeof data.file_urls[0] === 'string'
    ? data.file_urls[0]
    : '';

  if (!batchId || !uploadUrl) {
    throw new MineruError('MinerU 未返回 batch_id 或上传链接。');
  }

  return { batchId, uploadUrl };
}

/** PUT 直传文件：按官方要求不带 Content-Type。 */
export async function uploadFileToMineru(uploadUrl: string, buffer: Buffer, token: string): Promise<void> {
  try {
    await assertSafeOutboundUrl(uploadUrl);
  } catch (error) {
    throw new MineruError(error instanceof Error ? error.message : '上传地址不可访问。');
  }

  let response: Response;
  try {
    response = await fetch(uploadUrl, {
      method: 'PUT',
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(300_000),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new MineruError(`上传到 MinerU 失败：${redact(reason, token)}`);
  }

  if (!response.ok) {
    throw new MineruError(`上传到 MinerU 失败：HTTP ${response.status}`, response.status);
  }
}

/** 查询批量任务状态（假设端点，见文件头注释）。 */
export async function getMineruBatchStatus(token: string, batchId: string): Promise<MineruRemoteStatus> {
  const body = await requestJson(
    `${MINERU_API_BASE}/extract-results/batch/${encodeURIComponent(batchId)}`,
    { method: 'GET', headers: { authorization: `Bearer ${token}` } },
    token,
  );

  if (body.code !== 0) {
    throw new MineruError(`MinerU 查询失败：${redact(String(body.msg ?? 'unknown'), token)}`);
  }

  const data = body.data as Record<string, unknown> | undefined;
  const results = data?.extract_result;
  const result = Array.isArray(results) && results.length > 0
    ? (results[0] as Record<string, unknown>)
    : (data ?? {});

  const progress = result.extract_progress as { extracted_pages?: unknown; total_pages?: unknown } | undefined;

  return {
    state: normalizeState(result.state),
    extracted: typeof progress?.extracted_pages === 'number' ? progress.extracted_pages : undefined,
    total: typeof progress?.total_pages === 'number' ? progress.total_pages : undefined,
    errMsg: typeof result.err_msg === 'string' ? result.err_msg : undefined,
    zipUrl: typeof result.full_zip_url === 'string' ? result.full_zip_url : undefined,
  };
}

/** 下载解析结果 zip 到内存。 */
export async function downloadMineruZip(zipUrl: string, token: string): Promise<Buffer> {
  try {
    await assertSafeOutboundUrl(zipUrl);
  } catch (error) {
    throw new MineruError(error instanceof Error ? error.message : '结果下载地址不可访问。');
  }

  let response: Response;
  try {
    response = await fetch(zipUrl, { signal: AbortSignal.timeout(300_000) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new MineruError(`下载 MinerU 结果失败：${redact(reason, token)}`);
  }

  if (!response.ok) {
    throw new MineruError(`下载 MinerU 结果失败：HTTP ${response.status}`, response.status);
  }

  return Buffer.from(await response.arrayBuffer());
}
