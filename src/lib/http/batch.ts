/** 批量操作的请求体解析（知识点 / 习题共用）。 */

export type BatchAction = 'publish' | 'draft' | 'delete';

export type BatchInput = {
  ids: number[];
  action: BatchAction;
};

const MAX_BATCH_IDS = 500;

export function parseBatchInput(
  raw: unknown,
): { ok: true; value: BatchInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: '请求体必须是 JSON 对象。' };
  }

  const input = raw as Record<string, unknown>;
  const action = input.action;
  if (action !== 'publish' && action !== 'draft' && action !== 'delete') {
    return { ok: false, error: 'action 只接受 publish、draft 或 delete。' };
  }

  if (!Array.isArray(input.ids) || input.ids.length === 0) {
    return { ok: false, error: 'ids 必须是非空数组。' };
  }
  if (input.ids.length > MAX_BATCH_IDS) {
    return { ok: false, error: `单次最多操作 ${MAX_BATCH_IDS} 条。` };
  }

  const ids = new Set<number>();
  for (const value of input.ids) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
      return { ok: false, error: 'ids 中包含非法 ID。' };
    }
    ids.add(value);
  }

  return { ok: true, value: { ids: [...ids], action } };
}
