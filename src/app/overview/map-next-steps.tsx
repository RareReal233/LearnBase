'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

export type MapNextStepView = {
  title: string;
  level: 'chapter' | 'section' | 'subsection';
};

export type MapNextStepItem = {
  id: number;
  filename: string;
  subject: string;
  /** 按锁引导（正常模式）计算的下一步。 */
  nextLocked: MapNextStepView | null;
  /** 忽略锁（自由 / 冲刺）计算的下一步。 */
  nextFree: MapNextStepView | null;
};

type Mode = 'normal' | 'free' | 'sprint';

const FREE_MODE_KEY = 'learnbase.map.freeMode';

const LEVEL_LABELS: Record<MapNextStepView['level'], string> = {
  chapter: '章',
  section: '节',
  subsection: '小节',
};

const MODE_OPTIONS: Array<{ value: Mode; label: string; hint: string }> = [
  { value: 'normal', label: '正常', hint: '按章内锁引导计算下一步' },
  { value: 'free', label: '自由模式', hint: '忽略锁，按轨道顺序取下一步' },
  { value: 'sprint', label: '冲刺', hint: '忽略锁；仅影响地图视觉，下一步与自由模式一致' },
];

/** 概览页的地图下一步预览：与 /map 共用同一函数结果，只在前端切换口径。 */
export function MapNextSteps({ items }: { items: MapNextStepItem[] }) {
  const [mode, setMode] = useState<Mode>('normal');

  // 默认跟随地图页保存的显示模式（localStorage）。
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FREE_MODE_KEY);
      setMode(raw === '2' ? 'sprint' : raw === '1' || raw === 'free' ? 'free' : 'normal');
    } catch {
      setMode('normal');
    }
  }, []);

  const usesFree = mode !== 'normal';

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-meta app-subtle">预览口径</span>
        <div
          role="group"
          aria-label="预览解锁口径"
          className="inline-flex items-center rounded-control border border-line bg-canvas p-0.5 text-meta"
        >
          {MODE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={mode === option.value}
              title={option.hint}
              onClick={() => setMode(option.value)}
              className={`inline-flex control-sm items-center rounded-[6px] px-2.5 transition-colors ${
                mode === option.value
                  ? 'bg-brand text-brand-contrast'
                  : 'text-muted hover:bg-surface hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <span className="text-meta app-subtle">
          {usesFree ? '忽略锁，按轨道顺序取最上面的未完成节点' : '按章内锁引导，跳过未解锁节点'}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="mt-3 rounded-control border border-dashed border-line-strong px-3 py-6 text-center text-body app-subtle">
          还没有学习地图；先到学习地图页按资料建图。
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((item) => {
            const next = usesFree ? item.nextFree : item.nextLocked;
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-2 rounded-control border border-line bg-canvas px-3 py-2"
              >
                <span className="min-w-0 flex-1 truncate text-body text-ink">{item.filename}</span>
                <span className="text-meta app-subtle">{item.subject}</span>
                {next ? (
                  <Link
                    href={`/map/${item.id}`}
                    className="text-meta text-brand underline decoration-brand underline-offset-4 hover:text-ink"
                  >
                    下一步：{next.title}（{LEVEL_LABELS[next.level]}）
                  </Link>
                ) : (
                  <span className="text-meta text-success">路线已完成</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
