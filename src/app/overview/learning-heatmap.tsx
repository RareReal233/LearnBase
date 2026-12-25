'use client';

import { useMemo, useState } from 'react';
import type { HeatmapDay, OverviewHeatmap } from '@/lib/overview/repository';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const LEVEL_LABELS = ['0', '1–2', '3–5', '6–10', '11+'];

function levelOf(total: number): number {
  if (total <= 0) return 0;
  if (total <= 2) return 1;
  if (total <= 5) return 2;
  if (total <= 10) return 3;
  return 4;
}

function formatDay(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return `${year} 年 ${month} 月 ${day} 日 · 周${WEEKDAYS[date.getDay()]}`;
}

/** 供屏幕阅读器与键盘焦点使用的当天完整描述（不依赖颜色）。 */
function describeDay(day: HeatmapDay): string {
  const base = formatDay(day.date);
  if (day.total === 0) return `${base}，没有学习记录`;
  const documents =
    day.reviewDocuments.length > 0
      ? `，复习资料：${day.reviewDocuments.map((item) => `${item.name} ${item.count} 次`).join('、')}`
      : '';
  return `${base}，复习 ${day.reviews} 卡${documents}，刷题 ${day.attempts} 题，答对 ${day.correct}，答错 ${day.wrong}，考试 ${day.exams} 场，学习量 ${day.total}`;
}

type Hover = { day: HeatmapDay; x: number; y: number };

/** 近 12 个月学习热力图：列=周、行=星期，悬停或键盘聚焦显示当天明细。 */
export function LearningHeatmap({ data }: { data: OverviewHeatmap }) {
  const [hover, setHover] = useState<Hover | null>(null);

  const weeks = useMemo(() => {
    const result: HeatmapDay[][] = [];
    for (let index = 0; index < data.days.length; index += 7) {
      result.push(data.days.slice(index, index + 7));
    }
    return result;
  }, [data.days]);

  const monthLabels = useMemo(
    () =>
      weeks.map((week, index) => {
        if (week.length === 0) return null;
        const month = Number(week[0].date.slice(5, 7));
        const previousMonth =
          index === 0 ? null : Number(weeks[index - 1][0]?.date.slice(5, 7) ?? month);
        return previousMonth === month ? null : `${month} 月`;
      }),
    [weeks],
  );

  function showTooltip(day: HeatmapDay, element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    const width = typeof window === 'undefined' ? 160 : Math.min(150, window.innerWidth / 2 - 16);
    const x = Math.min(
      Math.max(rect.left + rect.width / 2, width),
      (typeof window === 'undefined' ? rect.left : window.innerWidth - width),
    );
    setHover({ day, x, y: rect.top - 8 });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body app-muted">
          近 12 个月 · 学习 {data.activeDays} 天 · 复习 {data.totalReviews} 次 · 刷题{' '}
          {data.totalAttempts} 题 · 考试 {data.totalExams} 场
        </p>
        <div
          className="flex items-end gap-1 text-meta app-subtle"
          aria-label="热力图色阶：0，1 到 2，3 到 5，6 到 10，11 以上"
        >
          <span className="mr-0.5">少</span>
          {LEVEL_LABELS.map((label, level) => (
            <span key={label} className="flex flex-col items-center gap-0.5">
              <span className={`heat-cell heat-l${level}`} aria-hidden />
              <span className="text-[9px] leading-none tabular-nums">{label}</span>
            </span>
          ))}
          <span className="ml-0.5">多</span>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <div className="flex shrink-0 flex-col gap-[3px] pt-[1.15rem]" aria-hidden>
          {WEEKDAYS.map((label, index) => (
            <div key={label} className="h-3 text-[10px] leading-3 app-subtle">
              {index === 1 || index === 3 || index === 5 ? label : ''}
            </div>
          ))}
        </div>

        <div className="overflow-x-auto pb-1" role="group" aria-label="近 12 个月学习热力图">
          <div className="inline-block">
            <div className="flex gap-[3px]" aria-hidden>
              {monthLabels.map((label, index) => (
                <div key={`month-${index}`} className="relative h-4 w-3 shrink-0">
                  {label ? (
                    <span className="absolute left-0 top-0 whitespace-nowrap text-[10px] app-subtle">
                      {label}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="flex gap-[3px]">
              {weeks.map((week, weekIndex) => (
                <div key={`week-${weekIndex}`} className="flex flex-col gap-[3px]">
                  {week.map((day) => {
                    const level = levelOf(day.total);
                    const isToday = day.date === data.endDate;
                    const focusable = day.total > 0;
                    return (
                      <div
                        key={day.date}
                        role="img"
                        tabIndex={focusable ? 0 : -1}
                        className={`heat-cell heat-l${level}${isToday ? ' heat-today' : ''} ${
                          focusable ? 'cursor-help' : ''
                        }`}
                        title={describeDay(day)}
                        aria-label={describeDay(day)}
                        onMouseEnter={(event) => showTooltip(day, event.currentTarget)}
                        onMouseLeave={() => setHover(null)}
                        onFocus={(event) => showTooltip(day, event.currentTarget)}
                        onBlur={() => setHover(null)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {data.activeDays === 0 ? (
        <p className="mt-2 text-meta app-subtle">
          近 12 个月还没有学习记录；完成一次复习、刷题或考试后，对应日期会点亮。
        </p>
      ) : null}

      {/* 无障碍数据表：颜色之外的可读明细（仅供屏幕阅读器）；用 div 承载 sr-only，避免 table 忽略 1px 高度撑出空白滚动区 */}
      <div className="sr-only">
        <table>
          <caption>近 12 个月有学习记录的日期明细</caption>
          <thead>
            <tr>
              <th scope="col">日期</th>
              <th scope="col">复习</th>
              <th scope="col">刷题</th>
              <th scope="col">考试</th>
              <th scope="col">学习量</th>
            </tr>
          </thead>
          <tbody>
            {data.days
              .filter((day) => day.total > 0)
              .map((day) => (
                <tr key={`sr-${day.date}`}>
                  <th scope="row">{day.date}</th>
                  <td>{day.reviews}</td>
                  <td>{day.attempts}</td>
                  <td>{day.exams}</td>
                  <td>{day.total}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {hover ? (
        <div
          className="pointer-events-none fixed z-50 w-64 rounded-card border border-line bg-surface px-3 py-2 text-meta shadow-overlay app-pop"
          style={{ left: hover.x, top: hover.y, transform: 'translate(-50%, -100%)' }}
          role="tooltip"
        >
          <p className="font-medium text-ink">{formatDay(hover.day.date)}</p>
          {hover.day.total === 0 ? (
            <p className="mt-1 app-subtle">当天没有学习记录。</p>
          ) : (
            <div className="mt-1 space-y-1 app-muted">
              <p>
                复习 <span className="font-semibold text-ink">{hover.day.reviews}</span> 卡
                {hover.day.reviewDocuments.length > 0
                  ? `（${hover.day.reviewDocuments
                      .map((item) => `${item.name} ×${item.count}`)
                      .join('、')}）`
                  : ''}
              </p>
              <p>
                刷题 <span className="font-semibold text-ink">{hover.day.attempts}</span> 题（对{' '}
                {hover.day.correct} / 错 {hover.day.wrong}）
              </p>
              <p>
                考试 <span className="font-semibold text-ink">{hover.day.exams}</span> 场
              </p>
              <p className="app-subtle">学习量合计 {hover.day.total}</p>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
