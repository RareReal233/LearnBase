'use client';

import { useState } from 'react';
import { Badge } from '@/components/badge';
import { isExamAnswerAnswered } from '@/lib/exam/types';
import { QUESTION_TYPE_LABELS } from '@/lib/questions/types';
import type { QuestionAnswer, QuestionType } from '@/lib/questions/types';

type PanelItem = {
  id: number;
  ordinal: number;
  type: QuestionType;
};

type Props = {
  items: PanelItem[];
  answers: Record<number, QuestionAnswer | null>;
  currentIndex: number;
  onJump: (index: number) => void;
};

const TYPE_ORDER: QuestionType[] = [
  'single_choice',
  'multiple_choice',
  'true_false',
  'fill_blank',
  'short_answer',
  'calculation',
];

/** ①②③… 循环：1–20 用 2460 段，21–35 用 3251 段，36–50 用 32B1 段，之后从头循环。 */
function circledNumber(value: number): string {
  const index = (value - 1) % 50;
  if (index < 20) return String.fromCodePoint(0x2460 + index);
  if (index < 35) return String.fromCodePoint(0x3251 + (index - 20));
  return String.fromCodePoint(0x32b1 + (index - 35));
}

/** 学习通式跳题面板：按题型分区、统计已答数，点击题号跳转。 */
export function ExamJumpPanel({ items, answers, currentIndex, onJump }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const groups = TYPE_ORDER.map((type) => {
    const entries = items
      .map((item, index) => ({ item, index }))
      .filter((entry) => entry.item.type === type);
    const answered = entries.filter((entry) =>
      isExamAnswerAnswered(answers[entry.item.id] ?? null),
    ).length;
    return { type, entries, answered };
  }).filter((group) => group.entries.length > 0);

  const answeredTotal = items.filter((item) =>
    isExamAnswerAnswered(answers[item.id] ?? null),
  ).length;

  function content() {
    return (
      <div className="space-y-3">
        {groups.map((group) => (
          <div key={group.type}>
            <div className="flex items-center justify-between gap-2 text-meta">
              <span className="font-medium text-ink">{QUESTION_TYPE_LABELS[group.type]}</span>
              <span className="app-subtle">
                已答 {group.answered}/{group.entries.length}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {group.entries.map(({ item, index }) => {
                const answered = isExamAnswerAnswered(answers[item.id] ?? null);
                const active = index === currentIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onJump(index)}
                    aria-current={active ? 'true' : undefined}
                    aria-label={`第 ${index + 1} 题${answered ? '，已作答' : '，未作答'}`}
                    title={`第 ${index + 1} 题${answered ? ' · 已答' : ' · 未答'}`}
                    className={`grid h-7 w-7 place-items-center rounded-control border text-meta transition-colors ${
                      active
                        ? 'border-brand bg-brand text-brand-contrast ring-2 ring-brand/35'
                        : answered
                          ? 'border-success-line bg-success-surface text-success'
                          : 'border-line bg-surface text-muted hover:bg-canvas'
                    }`}
                  >
                    {circledNumber(index + 1)}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      {/* 宽屏：右侧固定面板 */}
      <aside
        className="fixed right-4 top-24 z-20 hidden w-64 rounded-card border border-line bg-surface p-3 shadow-card xl:block"
        aria-label="考试跳题面板"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-semibold text-ink">跳题</span>
          <Badge tone="neutral">
            已答 {answeredTotal}/{items.length}
          </Badge>
        </div>
        <div className="mt-2 max-h-[calc(100vh-14rem)] overflow-y-auto pr-1">{content()}</div>
        <p className="mt-2 text-[11px] leading-4 app-subtle">
          当前题高亮描边；绿色为已答，灰色为未答。
        </p>
      </aside>

      {/* 窄屏：折叠面板 */}
      <div className="xl:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen((value) => !value)}
          aria-expanded={mobileOpen}
          className="app-btn app-btn-secondary control-sm"
        >
          {mobileOpen ? '收起跳题面板' : '跳题面板'}
          <span className="ml-1 tabular-nums app-subtle">
            {answeredTotal}/{items.length}
          </span>
        </button>
        {mobileOpen ? (
          <div className="app-pop mt-2 rounded-card border border-line bg-surface p-3 shadow-card">
            {content()}
          </div>
        ) : null}
      </div>
    </>
  );
}
