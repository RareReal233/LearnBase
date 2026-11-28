'use client';

import { useEffect, useState } from 'react';
import { ITEM_TAGS, type ItemTag, type TagItemType } from '@/lib/tags/constants';

type TagsByItem = Record<number, ItemTag[]>;

/** 批量读取某类条目的标签，供列表筛选与卡面展示。 */
export function useItemTags(itemType: TagItemType, ids: number[]) {
  const [tagsByItem, setTagsByItem] = useState<TagsByItem>({});
  const key = ids.join(',');

  useEffect(() => {
    let cancelled = false;
    if (!key) {
      setTagsByItem({});
      return;
    }

    const params = new URLSearchParams({ itemType, ids: key });
    fetch(`/api/tags?${params.toString()}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { ok?: boolean; tagsByItem?: TagsByItem } | null) => {
        if (!cancelled && data?.ok && data.tagsByItem) setTagsByItem(data.tagsByItem);
      })
      .catch(() => {
        // 标签读取失败不阻塞列表展示。
      });

    return () => {
      cancelled = true;
    };
  }, [itemType, key]);

  function setItemTags(itemId: number, tags: ItemTag[]) {
    setTagsByItem((current) => ({ ...current, [itemId]: tags }));
  }

  return { tagsByItem, setItemTags };
}

export function matchesTags(
  tagsByItem: TagsByItem,
  itemId: number,
  selected: ItemTag[],
): boolean {
  if (selected.length === 0) return true;
  const tags = tagsByItem[itemId] ?? [];
  return selected.every((tag) => tags.includes(tag));
}

export function TagFilterBar({
  selected,
  onToggle,
  onClear,
}: {
  selected: ItemTag[];
  onToggle: (tag: ItemTag) => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-meta">
      <span className="app-subtle">标签筛选</span>
      {ITEM_TAGS.map((tag) => {
        const active = selected.includes(tag);
        return (
          <button
            key={tag}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(tag)}
            className={`inline-flex control-sm items-center rounded-full border px-3 transition-colors ${
              active
                ? 'border-brand bg-brand text-brand-contrast'
                : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
            }`}
          >
            {tag}
          </button>
        );
      })}
      {selected.length > 0 ? (
        <button
          type="button"
          onClick={onClear}
          className="inline-flex control-sm items-center rounded-full border border-line-strong px-3 text-muted hover:bg-canvas hover:text-ink"
        >
          清除
        </button>
      ) : null}
    </div>
  );
}

export function TagChips({
  tags,
  onEdit,
}: {
  tags: ItemTag[];
  onEdit?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex h-6 items-center rounded-full border border-accent-line bg-accent-surface px-2 text-meta text-accent"
        >
          {tag}
        </span>
      ))}
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex h-6 items-center rounded-full border border-dashed border-line-strong px-2 text-meta app-subtle hover:bg-canvas hover:text-ink"
        >
          + 标签
        </button>
      ) : null}
    </div>
  );
}

/** 标签编辑：点击卡面 chips 打开多选弹层，保存后即时写入。 */
export function TagEditor({
  itemType,
  itemId,
  tags,
  onChange,
}: {
  itemType: TagItemType;
  itemId: number;
  tags: ItemTag[];
  onChange: (tags: ItemTag[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ItemTag[]>(tags);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit() {
    setDraft(tags);
    setError(null);
    setOpen(true);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/tags', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemType, itemId, tags: draft }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; tags?: ItemTag[]; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }
      onChange(data.tags ?? draft);
      setOpen(false);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TagChips tags={tags} onEdit={startEdit} />
      {open ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="app-pop w-full max-w-sm rounded-card border border-line bg-surface p-5 shadow-overlay">
            <h3 className="text-body font-semibold text-ink">编辑认知标签</h3>
            <p className="mt-1 text-meta app-subtle">可多选，多个标签表示条目同时具备这些属性。</p>
            <div className="mt-3 space-y-2">
              {ITEM_TAGS.map((tag) => (
                <label key={tag} className="flex items-center gap-2 text-body text-ink">
                  <input
                    type="checkbox"
                    checked={draft.includes(tag)}
                    onChange={(event) =>
                      setDraft((current) =>
                        event.target.checked
                          ? [...current, tag]
                          : current.filter((value) => value !== tag),
                      )
                    }
                  />
                  {tag}
                </label>
              ))}
            </div>
            {error ? <p className="mt-2 text-meta text-danger">{error}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
                className="inline-flex h-9 items-center rounded-control border border-line-strong px-4 text-body text-muted hover:bg-canvas"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save()}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
              >
                {busy ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
