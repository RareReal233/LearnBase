'use client';

import { useEffect, useState } from 'react';
import { ITEM_TAGS, type ItemTag, type TagItemType } from '@/lib/tags/constants';

type Candidate = { id: number; label: string };
type Suggestion = { id: number; tags: ItemTag[] };

const BATCH_LIMIT = 20;

type Props = {
  itemType: TagItemType;
  /** 当前筛选结果中尚未打标签的条目（可超过 20 条，单次只处理前 20 条）。 */
  candidates: Candidate[];
  tagsByItem: Record<number, ItemTag[]>;
  onApplied: (id: number, tags: ItemTag[]) => void;
};

function mergeTags(existing: ItemTag[], suggested: ItemTag[]): ItemTag[] {
  const set = new Set([...existing, ...suggested]);
  return ITEM_TAGS.filter((tag) => set.has(tag));
}

function mergeSuggestions(current: Suggestion[], next: Suggestion[]): Suggestion[] {
  const map = new Map(current.map((item) => [item.id, item]));
  for (const item of next) map.set(item.id, item);
  return [...map.values()];
}

type Draft = { suggestions: Suggestion[]; selected: number[] };

function draftKey(itemType: TagItemType, ids: number[]): string {
  return `learnbase:tag-suggest:${itemType}:${ids.join(',')}`;
}

function readDraft(itemType: TagItemType, ids: number[]): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(draftKey(itemType, ids));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Draft>;
    if (!Array.isArray(parsed.suggestions) || parsed.suggestions.length === 0) return null;
    return {
      suggestions: parsed.suggestions,
      selected: Array.isArray(parsed.selected) ? parsed.selected : [],
    };
  } catch {
    return null;
  }
}

function writeDraft(itemType: TagItemType, ids: number[], draft: Draft): void {
  try {
    window.sessionStorage.setItem(draftKey(itemType, ids), JSON.stringify(draft));
  } catch {
    // 存储不可用时忽略，草稿仅为体验优化。
  }
}

function clearDraft(itemType: TagItemType, ids: number[]): void {
  try {
    window.sessionStorage.removeItem(draftKey(itemType, ids));
  } catch {
    // 忽略。
  }
}

/** 显式触发的 AI 标签建议：预览确认后合并写入，不覆盖已有标签。 */
export function AiTagButton({ itemType, candidates, tagsByItem, onApplied }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selected, setSelected] = useState<number[]>([]);

  const batch = candidates.slice(0, BATCH_LIMIT);
  const batchIds = batch.map((item) => item.id);
  const batchKey = batchIds.join(',');
  const labelById = new Map(candidates.map((item) => [item.id, item.label]));
  const missing = batch.filter((item) => !suggestions.some((suggestion) => suggestion.id === item.id));

  // 草稿：刷新页面后重新打开同一批条目时直接恢复建议与勾选，避免重复调用模型。
  useEffect(() => {
    if (!open || suggestions.length === 0) return;
    writeDraft(itemType, batchIds, { suggestions, selected });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, suggestions, selected, itemType, batchKey]);

  async function requestSuggestions(ids: number[]): Promise<Suggestion[]> {
    const response = await fetch('/api/tags/suggest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ itemType, ids }),
    });
    const data = (await response.json().catch(() => null)) as
      | { ok?: boolean; suggestions?: Suggestion[]; error?: string }
      | null;
    if (!response.ok || !data?.ok || !data.suggestions) {
      throw new Error(data?.error ?? `生成建议失败（HTTP ${response.status}）。`);
    }
    return data.suggestions;
  }

  async function loadBatch(force: boolean) {
    if (batchIds.length === 0) return;

    if (!force) {
      const draft = readDraft(itemType, batchIds);
      if (draft) {
        setSuggestions(draft.suggestions);
        setSelected(draft.selected);
        return;
      }
    }

    setBusy(true);
    setError(null);

    try {
      const list = await requestSuggestions(batchIds);
      const nextSelected = list.map((item) => item.id);
      setSuggestions(list);
      setSelected(nextSelected);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  async function openDialog() {
    if (batch.length === 0) return;
    setOpen(true);
    setError(null);
    setSuggestions([]);
    setSelected([]);
    await loadBatch(false);
  }

  async function retryMissing() {
    if (missing.length === 0) return;
    setBusy(true);
    setError(null);

    try {
      const list = await requestSuggestions(missing.map((item) => item.id));
      const merged = mergeSuggestions(suggestions, list);
      const nextSelected = [...new Set([...selected, ...list.map((item) => item.id)])];
      setSuggestions(merged);
      setSelected(nextSelected);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: number) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  async function apply() {
    const picked = suggestions.filter((item) => selected.includes(item.id));
    if (picked.length === 0) {
      setOpen(false);
      return;
    }

    setApplyBusy(true);
    setError(null);

    try {
      for (const item of picked) {
        const tags = mergeTags(tagsByItem[item.id] ?? [], item.tags);
        const response = await fetch('/api/tags', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ itemType, itemId: item.id, tags }),
        });
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; tags?: ItemTag[]; error?: string }
          | null;
        if (!response.ok || !data?.ok) {
          setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
          return;
        }
        onApplied(item.id, data.tags ?? tags);
      }
      clearDraft(itemType, batchIds);
      setOpen(false);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setApplyBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={candidates.length === 0}
        onClick={() => void openDialog()}
        title={
          candidates.length === 0
            ? '当前筛选结果均已打标签'
            : `当前 ${candidates.length} 条未打标签，单次最多处理 ${BATCH_LIMIT} 条`
        }
        className="inline-flex h-8 items-center rounded-control border border-brand px-3 text-meta text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-50"
      >
        AI 建议标签（{candidates.length}）
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/30 px-4 py-8">
          <div className="app-pop w-full max-w-lg rounded-card border border-line bg-surface p-5 shadow-overlay">
            <h3 className="text-body font-semibold text-ink">AI 标签建议</h3>
            <p className="mt-1 text-meta app-subtle">
              条目的标题/题干与内容摘要将发送到你配置的模型服务商；建议不会自动写入，勾选后点击「应用」。
            </p>
            <p className="mt-1 text-meta app-subtle">
              本次发送 {batch.length} 条
              {candidates.length > BATCH_LIMIT
                ? `（当前共 ${candidates.length} 条未打标签，单次上限 ${BATCH_LIMIT} 条，其余可处理后再生成）`
                : ''}
              。
            </p>

            {busy ? <p className="mt-4 text-body app-muted">正在生成建议…</p> : null}
            {error ? <p className="mt-3 text-meta text-danger">{error}</p> : null}

            {!busy && suggestions.length > 0 ? (
              <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
                {suggestions.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start gap-2 rounded-control border border-line bg-canvas px-3 py-2"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(item.id)}
                      onChange={() => toggle(item.id)}
                      className="mt-1"
                      aria-label={`应用第 ${item.id} 条`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-body text-ink">
                        {labelById.get(item.id) ?? `条目 ${item.id}`}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex h-6 items-center rounded-full border border-accent-line bg-accent-surface px-2 text-meta text-accent"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            {!busy && missing.length > 0 && suggestions.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-meta app-subtle">
                <span>有 {missing.length} 条未返回建议。</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void retryMissing()}
                  className="inline-flex control-sm items-center rounded-control border border-line-strong px-3 text-muted hover:bg-canvas hover:text-ink disabled:opacity-60"
                >
                  重试未返回项
                </button>
              </div>
            ) : null}

            {!busy && !error && suggestions.length === 0 ? (
              <p className="mt-4 text-body app-subtle">AI 未返回可用的标签建议。</p>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy || applyBusy}
                onClick={() => void loadBatch(true)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas disabled:opacity-60"
              >
                重新生成
              </button>
              <button
                type="button"
                disabled={applyBusy}
                onClick={() => setOpen(false)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy || applyBusy || suggestions.length === 0}
                onClick={() => void apply()}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
              >
                {applyBusy ? '应用中…' : `应用选中（${selected.length}）`}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
