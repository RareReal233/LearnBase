'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { AiTagButton } from '@/components/ai-tag-button';
import { LatexText } from '@/components/latex-text';
import { TagEditor, TagFilterBar, matchesTags, useItemTags } from '@/components/tag-controls';
import type { FlashcardItem, FlashcardType } from '@/lib/flashcards/repository';
import type { FlashcardDraft } from '@/lib/flashcards/types';
import type { ItemTag } from '@/lib/tags/constants';

type Props = {
  cards: FlashcardItem[];
  initialTags: ItemTag[];
};

const TABS: Array<{ key: FlashcardType; label: string; hint: string }> = [
  { key: 'knowledge', label: '知识闪卡', hint: '来自知识点' },
  { key: 'wrong', label: '错题闪卡', hint: '来自错题本' },
  { key: 'memory', label: '记忆闪卡', hint: '手写或 AI 代写' },
];

type Group = {
  key: string;
  label: string;
  hint?: string;
  items: FlashcardItem[];
};

function displayName(card: FlashcardItem): string {
  const alias = card.groupAlias?.trim();
  return alias ? alias : card.filename ?? '未关联资料';
}

export function FlashcardsBrowser({ cards, initialTags }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<FlashcardType>('knowledge');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [editNote, setEditNote] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<ItemTag[]>(initialTags);
  const [selectedCardIds, setSelectedCardIds] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const { tagsByItem, setItemTags } = useItemTags(
    'flashcard',
    cards.map((card) => card.id),
  );

  const [manualFront, setManualFront] = useState('');
  const [manualBack, setManualBack] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  const [topic, setTopic] = useState('');
  const [points, setPoints] = useState('');
  const [draft, setDraft] = useState<FlashcardDraft | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);

  const tabCards = useMemo(
    () =>
      cards.filter(
        (card) => card.type === tab && matchesTags(tagsByItem, card.id, selectedTags),
      ),
    [cards, tab, tagsByItem, selectedTags],
  );

  const untaggedCards = useMemo(
    () =>
      tabCards
        .filter((card) => (tagsByItem[card.id] ?? []).length === 0)
        .map((card) => ({
          id: card.id,
          label: card.front.length > 60 ? `${card.front.slice(0, 60)}…` : card.front,
        })),
    [tabCards, tagsByItem],
  );

  const groups = useMemo<Group[]>(() => {
    if (tab === 'memory') {
      return tabCards.length > 0
        ? [{ key: 'memory', label: '记忆闪卡', hint: '手写或 AI 代写', items: tabCards }]
        : [];
    }

    const map = new Map<number, Group>();
    for (const card of tabCards) {
      const id = card.documentId ?? 0;
      const group = map.get(id) ?? {
        key: `document-${id}`,
        label: displayName(card),
        hint: card.groupAlias?.trim() ? card.filename ?? undefined : undefined,
        items: [],
      };
      group.items.push(card);
      map.set(id, group);
    }

    return [...map.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([, group]) => group);
  }, [tab, tabCards]);

  function toggleCollapsed(key: string) {
    setCollapsed((current) =>
      current.includes(key) ? current.filter((value) => value !== key) : [...current, key],
    );
  }

  function startEdit(card: FlashcardItem) {
    setEditingId(card.id);
    setEditFront(card.front);
    setEditBack(card.back);
    setEditNote(card.note ?? '');
    setError(null);
  }

  async function saveEdit(id: number) {
    setBusyId(id);
    setError(null);

    try {
      const response = await fetch(`/api/flashcards/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ front: editFront, back: editBack, note: editNote }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }

      setEditingId(null);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: number) {
    if (!window.confirm('删除这张闪卡？对应知识点的「生成闪卡」按钮会恢复。')) return;

    setBusyId(id);
    setError(null);

    try {
      const response = await fetch(`/api/flashcards/${id}`, { method: 'DELETE' });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }

      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusyId(null);
    }
  }

  async function removeSelected() {
    if (selectedCardIds.length === 0) return;
    if (!window.confirm(`删除选中的 ${selectedCardIds.length} 张闪卡？`)) return;

    setBatchBusy(true);
    setError(null);

    try {
      for (const id of selectedCardIds) {
        const response = await fetch(`/api/flashcards/${id}`, { method: 'DELETE' });
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; error?: string }
          | null;
        if (!response.ok || !data?.ok) {
          setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
          return;
        }
      }
      setSelectedCardIds([]);
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBatchBusy(false);
    }
  }

  async function saveManual() {
    setManualBusy(true);
    setError(null);

    try {
      const response = await fetch('/api/flashcards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'memory', front: manualFront, back: manualBack, note: manualNote }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }

      setManualFront('');
      setManualBack('');
      setManualNote('');
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setManualBusy(false);
    }
  }

  async function generateDraft() {
    setAiBusy(true);
    setError(null);

    try {
      const response = await fetch('/api/flashcards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'ai-draft', topic, points }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; draft?: FlashcardDraft; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.draft) {
        setError(data?.error ?? `AI 代写失败（HTTP ${response.status}）。`);
        return;
      }

      setDraft(data.draft);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setAiBusy(false);
    }
  }

  async function saveDraft() {
    if (!draft) return;
    setDraftBusy(true);
    setError(null);

    try {
      const response = await fetch('/api/flashcards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'memory', front: draft.front, back: draft.back, note: draft.note ?? '' }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `保存失败（HTTP ${response.status}）。`);
        return;
      }

      setDraft(null);
      setTopic('');
      setPoints('');
      router.refresh();
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setDraftBusy(false);
    }
  }

  const tabClass = (active: boolean) =>
    `inline-flex h-9 items-center gap-1 rounded-control border px-3 text-meta transition-colors ${
      active
        ? 'border-brand bg-brand text-brand-contrast'
        : 'border-line-strong bg-surface text-muted hover:bg-canvas hover:text-ink'
    }`;

  return (
    <>
      <div role="tablist" aria-label="闪卡类型" className="mt-5 flex flex-wrap items-center gap-2">
        {TABS.map((item) => {
          const count = cards.filter((card) => card.type === item.key).length;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => {
                setTab(item.key);
                setSelectedCardIds([]);
              }}
              className={tabClass(tab === item.key)}
            >
              {item.label}
              <span className="opacity-80">{count}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <TagFilterBar
            selected={selectedTags}
            onToggle={(tag) =>
              setSelectedTags((current) =>
                current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag],
              )
            }
            onClear={() => setSelectedTags([])}
          />
          <AiTagButton
            itemType="flashcard"
            candidates={untaggedCards}
            tagsByItem={tagsByItem}
            onApplied={(id, tags) => setItemTags(id, tags)}
          />
        </div>
        {selectedCardIds.length > 0 ? (
          <div className="flex items-center gap-2">
            <span className="text-meta app-subtle">已选 {selectedCardIds.length} 张</span>
            <button
              type="button"
              onClick={() => setSelectedCardIds([])}
              className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
            >
              清除选择
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void removeSelected()}
              className="inline-flex h-8 items-center rounded-control border border-danger-line px-3 text-meta text-danger hover:bg-danger-surface disabled:opacity-60"
            >
              {batchBusy ? '删除中…' : '删除选中'}
            </button>
          </div>
        ) : null}
      </div>

      {tab === 'memory' ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section className="app-card app-card-pad" aria-labelledby="manual-card-heading">
            <h2 id="manual-card-heading" className="app-subheading">
              手写闪卡
            </h2>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="manual-front" className="block text-body font-medium text-ink">
                  正面
                </label>
                <textarea
                  id="manual-front"
                  value={manualFront}
                  onChange={(event) => setManualFront(event.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                />
              </div>
              <div>
                <label htmlFor="manual-back" className="block text-body font-medium text-ink">
                  背面
                </label>
                <textarea
                  id="manual-back"
                  value={manualBack}
                  onChange={(event) => setManualBack(event.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                />
              </div>
              <div>
                <label htmlFor="manual-note" className="block text-body font-medium text-ink">
                  解析/备注（可选）
                </label>
                <input
                  id="manual-note"
                  value={manualNote}
                  onChange={(event) => setManualNote(event.target.value)}
                  className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                />
              </div>
              <button
                type="button"
                disabled={manualBusy}
                onClick={() => void saveManual()}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
              >
                {manualBusy ? '保存中…' : '保存记忆闪卡'}
              </button>
            </div>
          </section>

          <section className="app-card app-card-pad" aria-labelledby="ai-draft-heading">
            <h2 id="ai-draft-heading" className="app-subheading">
              AI 代写
            </h2>
            <p className="mt-1 text-meta app-subtle">输入主题与要点，生成草稿后可编辑确认，丢弃则不落库。</p>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="draft-topic" className="block text-body font-medium text-ink">
                  主题
                </label>
                <input
                  id="draft-topic"
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  placeholder="例如：傅里叶变换的时移性质"
                  className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                />
              </div>
              <div>
                <label htmlFor="draft-points" className="block text-body font-medium text-ink">
                  要点（可选）
                </label>
                <textarea
                  id="draft-points"
                  value={points}
                  onChange={(event) => setPoints(event.target.value)}
                  rows={3}
                  placeholder="写下希望闪卡覆盖的要点"
                  className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                />
              </div>
              <button
                type="button"
                disabled={aiBusy || !topic.trim()}
                onClick={() => void generateDraft()}
                className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
              >
                {aiBusy ? '生成中…' : draft ? '重新生成' : 'AI 代写'}
              </button>

              {draft ? (
                <div className="rounded-control border border-accent-line bg-accent-surface/40 p-3">
                  <p className="text-meta text-accent">草稿预览（未保存）</p>
                  <label htmlFor="draft-front" className="mt-2 block text-body font-medium text-ink">
                    正面
                  </label>
                  <textarea
                    id="draft-front"
                    value={draft.front}
                    onChange={(event) => setDraft({ ...draft, front: event.target.value })}
                    rows={2}
                    className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
                  />
                  <label htmlFor="draft-back" className="mt-2 block text-body font-medium text-ink">
                    背面
                  </label>
                  <textarea
                    id="draft-back"
                    value={draft.back}
                    onChange={(event) => setDraft({ ...draft, back: event.target.value })}
                    rows={2}
                    className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
                  />
                  <label htmlFor="draft-note" className="mt-2 block text-body font-medium text-ink">
                    解析/备注
                  </label>
                  <input
                    id="draft-note"
                    value={draft.note ?? ''}
                    onChange={(event) => setDraft({ ...draft, note: event.target.value })}
                    className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={draftBusy}
                      onClick={() => void saveDraft()}
                      className="inline-flex h-8 items-center rounded-control bg-brand px-3 text-meta text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
                    >
                      {draftBusy ? '保存中…' : '保存草稿'}
                    </button>
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => void generateDraft()}
                      className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas"
                    >
                      重新生成
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft(null)}
                      className="inline-flex h-8 items-center rounded-control border border-danger-line px-3 text-meta text-danger hover:bg-danger-surface"
                    >
                      丢弃
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {tab !== 'memory' && groups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">
            {tab === 'knowledge' ? '还没有知识闪卡' : '还没有错题闪卡'}
          </p>
          <p className="mt-1 text-body app-subtle">
            在{tab === 'knowledge' ? '知识库' : '错题本'}对应条目点击「生成闪卡」。
          </p>
        </div>
      ) : null}

      {groups.map((group) => {
        const isCollapsed = collapsed.includes(group.key);

        return (
          <section key={group.key} className="mt-6" aria-label={group.label}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleCollapsed(group.key)}
                  className="inline-flex h-8 items-center gap-1 rounded-control border border-line-strong bg-surface px-2 text-meta text-muted hover:bg-canvas hover:text-ink"
                >
                  <span aria-hidden>{isCollapsed ? '▸' : '▾'}</span>
                  {isCollapsed ? '展开' : '收起'}
                </button>
                <h2 className="app-subheading break-all">{group.label}</h2>
                {group.hint ? <span className="text-meta app-subtle">（{group.hint}）</span> : null}
                <span className="rounded-full border border-line bg-surface px-3 py-1 text-meta app-subtle">
                  {group.items.length} 张
                </span>
              </div>
            </div>

            {!isCollapsed ? (
              <ul className="mt-3 grid gap-3 md:grid-cols-2">
                {group.items.map((card) => {
                  const editing = editingId === card.id;
                  const busy = busyId === card.id;

                  return (
                    <li key={card.id} className="app-card app-card-pad">
                      {editing ? (
                        <div className="space-y-2">
                          <textarea
                            value={editFront}
                            onChange={(event) => setEditFront(event.target.value)}
                            rows={2}
                            aria-label="正面"
                            className="w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
                          />
                          <textarea
                            value={editBack}
                            onChange={(event) => setEditBack(event.target.value)}
                            rows={3}
                            aria-label="背面"
                            className="w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
                          />
                          <input
                            value={editNote}
                            onChange={(event) => setEditNote(event.target.value)}
                            aria-label="解析/备注"
                            placeholder="解析/备注（可选）"
                            className="h-9 w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void saveEdit(card.id)}
                              className="inline-flex h-8 items-center rounded-control bg-brand px-3 text-meta text-brand-contrast hover:bg-brand/85 disabled:opacity-60"
                            >
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="text-body font-medium leading-6 text-ink">
                            <LatexText text={card.front} />
                          </p>
                          <p className="mt-2 text-body leading-6 text-slate-700">
                            <LatexText text={card.back} />
                          </p>
                          {card.note ? (
                            <p className="mt-2 text-meta app-muted">
                              解析/备注：<LatexText text={card.note} />
                            </p>
                          ) : null}
                          <p className="mt-2 text-meta app-subtle">
                            来源：{card.sourceTitle ?? '记忆闪卡'}
                            {card.filename ? ` · ${card.filename}` : ''}
                          </p>
                          <div className="mt-2">
                            <TagEditor
                              itemType="flashcard"
                              itemId={card.id}
                              tags={tagsByItem[card.id] ?? []}
                              onChange={(tags) => setItemTags(card.id, tags)}
                            />
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <label className="inline-flex h-8 items-center gap-1 rounded-control border border-line-strong px-3 text-meta text-muted">
                              <input
                                type="checkbox"
                                checked={selectedCardIds.includes(card.id)}
                                onChange={() =>
                                  setSelectedCardIds((current) =>
                                    current.includes(card.id)
                                      ? current.filter((value) => value !== card.id)
                                      : [...current, card.id],
                                  )
                                }
                                aria-label="选择这张闪卡"
                              />
                              选择
                            </label>
                            <button
                              type="button"
                              onClick={() => startEdit(card)}
                              className="inline-flex h-8 items-center rounded-control border border-line-strong px-3 text-meta text-muted hover:bg-canvas hover:text-ink"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void remove(card.id)}
                              className="inline-flex h-8 items-center rounded-control border border-danger-line px-3 text-meta text-danger hover:bg-danger-surface disabled:opacity-60"
                            >
                              删除
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        );
      })}

      {tab === 'memory' && groups.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <p className="text-body font-medium text-ink">还没有记忆闪卡</p>
          <p className="mt-1 text-body app-subtle">用上方表单手写一张，或让 AI 代写。</p>
        </div>
      ) : null}
    </>
  );
}
