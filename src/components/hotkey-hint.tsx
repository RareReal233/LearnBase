'use client';

import { useEffect, useState } from 'react';
import { isEditableTarget } from '@/lib/hooks/use-hotkeys';

export type HotkeyItem = {
  keys: string[];
  label: string;
};

type Props = {
  /** 默认展示的一行精简提示。 */
  summary: string;
  items: HotkeyItem[];
  className?: string;
};

function Kbd({ children }: { children: string }) {
  return <kbd className="app-kbd">{children}</kbd>;
}

/** 快捷键提示：默认一行精简提示，按「?」或点击按钮展开完整表。 */
export function HotkeyHint({ summary, items, className }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && open) {
        setOpen(false);
        return;
      }
      if (event.key !== '?' || isEditableTarget(event.target)) return;
      event.preventDefault();
      setOpen((value) => !value);
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2 text-meta app-subtle">
        <span className="font-medium text-muted">快捷键</span>
        <span>{summary}</span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="app-btn app-btn-secondary control-sm gap-1.5"
        >
          {open ? '收起' : '全部'}
          <Kbd>?</Kbd>
        </button>
      </div>

      {open ? (
        <div className="app-pop mt-2 grid gap-1.5 rounded-control border border-line bg-canvas px-3 py-2 sm:grid-cols-2">
          {items.map((item) => (
            <div key={`${item.label}-${item.keys.join('-')}`} className="flex items-center gap-2 text-meta">
              <span className="flex shrink-0 items-center gap-1">
                {item.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
              <span className="app-muted">{item.label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
