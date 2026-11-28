'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/badge';
import {
  THEMES,
  applyTheme,
  persistTheme,
  readStoredTheme,
  type ThemeId,
} from '@/lib/theme';

/** 设置页「外观」区块：色卡选择主题，localStorage 持久化。 */
export function ThemeSwitcher() {
  const [theme, setTheme] = useState<ThemeId>('blue');

  useEffect(() => {
    setTheme(readStoredTheme());
  }, []);

  function choose(next: ThemeId) {
    setTheme(next);
    applyTheme(next);
    persistTheme(next);
  }

  return (
    <section className="app-card app-card-pad mt-4" aria-labelledby="appearance-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="appearance-heading" className="app-subheading">
            外观主题
          </h2>
          <p className="mt-1 text-body app-muted">
            选择一套配色，改动会立即生效并保存在本机；主题只影响外观，不影响任何学习数据。
          </p>
        </div>
        <Badge tone="neutral">5 套配色</Badge>
      </div>

      <div
        role="radiogroup"
        aria-label="外观主题"
        className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        {THEMES.map((option) => {
          const selected = theme === option.id;

          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => choose(option.id)}
              className={`app-card app-card-hover flex w-full items-start gap-3 p-3 text-left ${
                selected ? 'border-brand ring-2 ring-brand/25' : ''
              }`}
            >
              <span className="flex shrink-0 gap-1" aria-hidden>
                {option.swatch.map((color) => (
                  <span
                    key={color}
                    className="h-9 w-3 rounded-full border border-black/5"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="text-body font-semibold text-ink">{option.label}</span>
                  {selected ? <Badge tone="accent">当前</Badge> : null}
                </span>
                <span className="mt-0.5 block text-meta app-subtle">{option.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
