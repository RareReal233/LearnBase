'use client';

import Link from 'next/link';
import { Badge } from '@/components/badge';
import { usePomodoro, type Settings } from '@/components/pomodoro-dock';
import type {
  RecentPomodoroSession,
  TodayFocusSummary,
} from '@/lib/pomodoro/repository';

type Props = {
  today: TodayFocusSummary;
  sessions: RecentPomodoroSession[];
};

const SETTING_FIELDS: Array<{ key: keyof Settings; label: string; min: number; max: number; hint: string }> = [
  { key: 'focusMinutes', label: '专注时长', min: 1, max: 180, hint: '默认 25 分钟' },
  { key: 'breakMinutes', label: '短休时长', min: 1, max: 60, hint: '默认 5 分钟' },
  { key: 'longBreakMinutes', label: '长休时长', min: 1, max: 120, hint: '每 4 段后 15 分钟' },
];

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatStartedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function PomodoroPanel({ today, sessions }: Props) {
  const {
    settings,
    timer,
    countdownText,
    phaseLabel,
    progress,
    cycleDots,
    canEditFocus,
    todoOptions,
    saveError,
    pendingSave,
    startFocus,
    togglePause,
    resetFocus,
    skipBreak,
    updateSetting,
    selectTodo,
    refreshTodos,
    retrySave,
  } = usePomodoro();

  const statusLabel =
    timer.status === 'running' ? '进行中' : timer.status === 'paused' ? '已暂停' : '准备开始';
  const statusTone = timer.status === 'running' ? 'success' : timer.status === 'paused' ? 'warning' : 'neutral';
  const phaseHint =
    timer.phase === 'focus'
      ? timer.status === 'idle'
        ? '选好要关联的待办，开始一段不被打断的专注。'
        : '保持专注，切到其他页面计时也不会中断。'
      : timer.phase === 'longBreak'
        ? '完成四段专注后的长休，离开屏幕休息一下。'
        : '短暂休息一下，下一段专注会更稳。';

  return (
    <div className="mt-6 space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        <section
          aria-labelledby="focus-timer-heading"
          className="relative overflow-hidden rounded-card border border-line bg-gradient-to-br from-surface via-surface to-brand/5 p-5 shadow-card"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-brand/10 blur-3xl"
          />
          <div className="relative">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full ${
                    timer.phase === 'focus' ? 'bg-danger' : 'bg-accent'
                  }`}
                  aria-hidden
                />
                <h2 id="focus-timer-heading" className="app-subheading">
                  番茄钟
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge tone={timer.phase === 'focus' ? 'brand' : 'accent'}>{phaseLabel}</Badge>
                <Badge tone={statusTone}>{statusLabel}</Badge>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
              <p
                className="tabular-nums text-[64px] leading-none font-semibold tracking-tight text-ink"
                aria-live="off"
              >
                {countdownText}
              </p>
              <div className="min-w-44">
                <p className="text-meta app-subtle">四段循环进度</p>
                <div className="mt-2 flex items-center gap-1.5" aria-label={`已完成 ${cycleDots} / 4 段专注`}>
                  {Array.from({ length: 4 }, (_, index) => (
                    <span
                      key={index}
                      className={`h-2 w-7 rounded-full transition-colors ${
                        index < cycleDots ? 'bg-brand' : 'bg-track'
                      }`}
                    />
                  ))}
                </div>
                <p className="mt-1.5 text-meta app-subtle">已专注 {cycleDots} / 4 段</p>
              </div>
            </div>

            <p className="mt-3 text-body app-muted">{phaseHint}</p>

            <div className="mt-4 h-2 overflow-hidden rounded-full bg-track" aria-hidden>
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${
                  timer.phase === 'focus' ? 'bg-brand' : 'bg-accent'
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {canEditFocus ? (
                <button
                  type="button"
                  onClick={startFocus}
                  className="app-btn app-btn-primary control-lg px-6"
                >
                  开始专注
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={togglePause}
                    className="app-btn app-btn-primary control-lg px-6"
                  >
                    {timer.status === 'running' ? '暂停' : '继续'}
                  </button>
                  {timer.phase === 'focus' ? (
                    <button
                      type="button"
                      onClick={resetFocus}
                      className="app-btn app-btn-secondary control-lg"
                    >
                      结束本段
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={skipBreak}
                      className="app-btn app-btn-secondary control-lg"
                    >
                      跳过休息
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className="block text-meta app-subtle">
                关联待办（可选，时长会累计到该待办）
                <select
                  value={timer.todoId === null ? '' : String(timer.todoId)}
                  onChange={(event) => selectTodo(event.target.value)}
                  onFocus={() => void refreshTodos()}
                  disabled={!canEditFocus}
                  className="control-md mt-1 block w-full rounded-control border border-line-strong bg-surface px-2 text-body text-ink disabled:opacity-70"
                >
                  <option value="">不关联待办</option>
                  {todoOptions.map((todo) => (
                    <option key={todo.id} value={String(todo.id)}>
                      {todo.title}
                      {todo.focusSeconds && todo.focusSeconds > 0
                        ? `（已专注 ${Math.round(todo.focusSeconds / 60)} 分钟）`
                        : ''}
                    </option>
                  ))}
                </select>
              </label>
              <Link href="/todos" className="app-link text-meta sm:pb-2">
                管理待办
              </Link>
            </div>

            {saveError ? (
              <div
                role="alert"
                className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-meta text-danger"
              >
                <p>{saveError}</p>
                {pendingSave ? (
                  <button type="button" onClick={retrySave} className="app-btn app-btn-secondary control-sm mt-1.5">
                    重试保存
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>

        <div className="space-y-4">
          <section className="app-card app-card-pad" aria-labelledby="focus-today-heading">
            <div className="flex items-center justify-between gap-2">
              <h2 id="focus-today-heading" className="app-subheading">
                今日专注
              </h2>
              <Badge tone="accent">番茄工作法</Badge>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-control border border-line bg-canvas px-3 py-2">
                <p className="text-meta app-subtle">完成段数</p>
                <p className="mt-1 text-title font-semibold tabular-nums text-ink">{today.sessions} 段</p>
              </div>
              <div className="rounded-control border border-line bg-canvas px-3 py-2">
                <p className="text-meta app-subtle">专注时长</p>
                <p className="mt-1 text-title font-semibold tabular-nums text-ink">{today.minutes} 分钟</p>
              </div>
            </div>
            <p className="mt-3 text-body app-muted">
              今日专注 {today.sessions} 段共 {today.minutes} 分钟
            </p>
            <p className="mt-1 text-meta app-subtle">
              每段专注结束时自动记录；默认 25 分钟专注 + 5 分钟休息，每 4 段后进入 15 分钟长休。
            </p>
          </section>

          <section className="app-card app-card-pad" aria-labelledby="focus-settings-heading">
            <h2 id="focus-settings-heading" className="app-subheading">
              时长设置
            </h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {SETTING_FIELDS.map((field) => (
                <label key={field.key} className="block text-meta app-subtle">
                  {field.label}
                  <span className="ml-1 text-[10px]">分钟</span>
                  <input
                    type="number"
                    min={field.min}
                    max={field.max}
                    step={1}
                    value={settings[field.key]}
                    onChange={(event) => updateSetting(field.key, event.target.value)}
                    aria-label={`${field.label}分钟数`}
                    className="control-md mt-1 w-full rounded-control border border-line-strong bg-surface px-2 text-center text-body font-medium text-ink"
                  />
                </label>
              ))}
            </div>
            <p className="mt-2 text-meta app-subtle">修改后自动记住上次设置；空闲时立即生效，计时中从下一段生效。</p>
          </section>
        </div>
      </div>

      <section className="app-card app-card-pad" aria-labelledby="focus-history-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="focus-history-heading" className="app-subheading">
              最近专注记录
            </h2>
            <p className="mt-1 text-meta app-subtle">每段完成的专注都会记录开始时间、时长与关联待办。</p>
          </div>
          <Link href="/overview" className="app-link text-meta">
            返回概览
          </Link>
        </div>
        {sessions.length === 0 ? (
          <div className="mt-4 rounded-control border border-dashed border-line-strong bg-canvas px-4 py-8 text-center">
            <p className="text-body font-medium text-ink">还没有专注记录</p>
            <p className="mt-1 text-body app-subtle">开始第一段专注，完成后这里会出现你的专注记录。</p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-control border border-line">
            {sessions.map((session) => (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 bg-canvas px-4 py-3">
                <div className="min-w-0">
                  <p className="text-body font-medium text-ink">
                    {Math.max(1, Math.round(session.durationSeconds / 60))} 分钟专注
                    <span className="ml-2 text-meta font-normal app-subtle">{formatStartedAt(session.startedAt)}</span>
                  </p>
                  <p className="mt-0.5 truncate text-meta app-subtle">
                    {session.todoTitle ? `关联待办：${session.todoTitle}` : '未关联待办'}
                  </p>
                </div>
                {session.todoTitle ? <Badge tone="accent">已累计到待办</Badge> : <Badge tone="neutral">独立专注</Badge>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
