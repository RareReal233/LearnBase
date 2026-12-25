'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Badge } from '@/components/badge';

type Phase = 'focus' | 'shortBreak' | 'longBreak';
type TimerStatus = 'idle' | 'running' | 'paused';

export type Settings = {
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
};

export type TimerState = {
  phase: Phase;
  status: TimerStatus;
  endAt: number | null;
  remainingMs: number;
  plannedMs: number;
  cycleFocusDone: number;
  sessionStartedAt: string | null;
  todoId: number | null;
};

export type TodoOption = {
  id: number;
  title: string;
  note: string;
  done: boolean;
  focusSeconds?: number;
};

export type PomodoroContextValue = {
  settings: Settings;
  timer: TimerState;
  countdownText: string;
  phaseLabel: string;
  progress: number;
  cycleDots: number;
  canEditFocus: boolean;
  todos: TodoOption[];
  todoOptions: TodoOption[];
  saveError: string | null;
  pendingSave: PendingSession | null;
  startFocus: () => void;
  togglePause: () => void;
  resetFocus: () => void;
  skipBreak: () => void;
  updateSetting: (key: keyof Settings, raw: string | number) => void;
  selectTodo: (raw: string) => void;
  refreshTodos: () => Promise<void>;
  retrySave: () => void;
};

const PomodoroContext = createContext<PomodoroContextValue | null>(null);

/** 在页面内读取全局番茄钟状态（需位于 PomodoroProvider 内）。 */
export function usePomodoro(): PomodoroContextValue {
  const context = useContext(PomodoroContext);
  if (!context) throw new Error('usePomodoro 必须在 PomodoroProvider 内使用');
  return context;
}

type Notice = {
  id: number;
  tone: 'success' | 'info';
  title: string;
  text: string;
};

type PendingSession = {
  startedAt: string;
  durationSeconds: number;
  todoId: number | null;
  endedAt?: string;
};

const SETTINGS_KEY = 'learnbase.pomodoro.settings.v1';
const STATE_KEY = 'learnbase.pomodoro.state.v1';
const COLLAPSE_KEY = 'learnbase.pomodoro.collapsed.v1';
const TITLE_SUFFIX = ' · LearnBase';
const CYCLE_LENGTH = 4;

const DEFAULT_SETTINGS: Settings = {
  focusMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
};

const LIMITS: Record<keyof Settings, [number, number]> = {
  focusMinutes: [1, 180],
  breakMinutes: [1, 60],
  longBreakMinutes: [1, 120],
};

function clampSetting(raw: unknown, fallback: number, key: keyof Settings): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  const [min, max] = LIMITS[key];
  return Math.min(max, Math.max(min, Math.round(value)));
}

function phaseDurationMs(phase: Phase, settings: Settings): number {
  if (phase === 'focus') return settings.focusMinutes * 60000;
  if (phase === 'longBreak') return settings.longBreakMinutes * 60000;
  return settings.breakMinutes * 60000;
}

function idleFocusState(settings: Settings, cycleFocusDone: number, todoId: number | null): TimerState {
  const ms = phaseDurationMs('focus', settings);
  return {
    phase: 'focus',
    status: 'idle',
    endAt: null,
    remainingMs: ms,
    plannedMs: ms,
    cycleFocusDone,
    sessionStartedAt: null,
    todoId,
  };
}

function normalizeRestoredState(raw: unknown, settings: Settings): TimerState {
  if (!raw || typeof raw !== 'object') return idleFocusState(settings, 0, null);
  const record = raw as Record<string, unknown>;
  const phase: Phase =
    record.phase === 'shortBreak' || record.phase === 'longBreak' || record.phase === 'focus'
      ? record.phase
      : 'focus';
  const rawStatus = record.status;
  const status: TimerStatus =
    rawStatus === 'running' || rawStatus === 'paused' ? rawStatus : 'idle';
  const cycleFocusDone =
    typeof record.cycleFocusDone === 'number' && Number.isFinite(record.cycleFocusDone)
      ? Math.max(0, Math.min(CYCLE_LENGTH, Math.floor(record.cycleFocusDone)))
      : 0;
  const todoId =
    typeof record.todoId === 'number' && Number.isInteger(record.todoId) && record.todoId > 0
      ? record.todoId
      : null;
  const endAt =
    typeof record.endAt === 'number' && Number.isFinite(record.endAt) ? record.endAt : null;
  const fallbackMs = phaseDurationMs(phase, settings);
  const remainingMs =
    typeof record.remainingMs === 'number' && Number.isFinite(record.remainingMs)
      ? Math.max(0, record.remainingMs)
      : fallbackMs;
  const plannedMs =
    typeof record.plannedMs === 'number' && Number.isFinite(record.plannedMs) && record.plannedMs > 0
      ? record.plannedMs
      : fallbackMs;
  const sessionStartedAt =
    typeof record.sessionStartedAt === 'string' && record.sessionStartedAt
      ? record.sessionStartedAt
      : null;

  // 休息阶段不保留「空闲」态；无效状态回落到专注空闲。
  if (status === 'idle' && phase !== 'focus') {
    return idleFocusState(settings, cycleFocusDone, todoId);
  }
  if (status === 'idle') {
    return idleFocusState(settings, cycleFocusDone, todoId);
  }
  if (status === 'running' && (!endAt || endAt <= 0)) {
    return {
      phase,
      status: 'paused',
      endAt: null,
      remainingMs: remainingMs > 0 ? remainingMs : plannedMs,
      plannedMs,
      cycleFocusDone,
      sessionStartedAt,
      todoId,
    };
  }
  return {
    phase,
    status,
    endAt: status === 'running' ? endAt : null,
    remainingMs,
    plannedMs,
    cycleFocusDone,
    sessionStartedAt,
    todoId,
  };
}

/**
 * 全局番茄钟 Provider：挂在根布局上，切页不中断；状态与设置存 localStorage。
 * 渲染全局浮层小组件（/focus 专注页内改由大面板承载），并通过 context 向页面提供状态。
 * 默认 25 分钟专注 + 5 分钟休息，每 4 段专注后自动进入 15 分钟长休。
 * 倒计时同步到浏览器标签标题；阶段结束时在页面内显示明显提示（不使用系统弹窗）。
 */
export function PomodoroProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [timer, setTimer] = useState<TimerState>(() => idleFocusState(DEFAULT_SETTINGS, 0, null));
  const [now, setNow] = useState<number>(() => Date.now());
  const [loaded, setLoaded] = useState(false);
  // 常驻浮窗默认收起为小胶囊，避免遮挡页面右下角内容；展开/收起偏好仍持久化。
  const [collapsed, setCollapsed] = useState(true);
  const [todos, setTodos] = useState<TodoOption[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingSave, setPendingSave] = useState<PendingSession | null>(null);
  const completedEndRef = useRef<number | null>(null);
  const wasActiveRef = useRef(false);
  const baseTitleRef = useRef('');

  // 首次挂载：读取上次设置 / 计时状态 / 折叠状态。
  useEffect(() => {
    let restoredSettings = { ...DEFAULT_SETTINGS };
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        restoredSettings = {
          focusMinutes: clampSetting(parsed.focusMinutes, DEFAULT_SETTINGS.focusMinutes, 'focusMinutes'),
          breakMinutes: clampSetting(parsed.breakMinutes, DEFAULT_SETTINGS.breakMinutes, 'breakMinutes'),
          longBreakMinutes: clampSetting(
            parsed.longBreakMinutes,
            DEFAULT_SETTINGS.longBreakMinutes,
            'longBreakMinutes',
          ),
        };
      }
    } catch {
      restoredSettings = { ...DEFAULT_SETTINGS };
    }
    setSettings(restoredSettings);

    let restoredTimer = idleFocusState(restoredSettings, 0, null);
    try {
      const raw = window.localStorage.getItem(STATE_KEY);
      if (raw) restoredTimer = normalizeRestoredState(JSON.parse(raw), restoredSettings);
    } catch {
      restoredTimer = idleFocusState(restoredSettings, 0, null);
    }
    setTimer(restoredTimer);
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) !== '0');
    } catch {
      // ignore
    }
    setNow(Date.now());
    setLoaded(true);
  }, []);

  // 持久化设置与计时状态，刷新/重开页面后可恢复。
  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings, loaded]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STATE_KEY, JSON.stringify(timer));
    } catch {
      // ignore
    }
  }, [timer, loaded]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [collapsed, loaded]);

  const refreshTodos = useCallback(async () => {
    try {
      const response = await fetch('/api/todos');
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; todos?: TodoOption[] }
        | null;
      if (response.ok && data?.ok && Array.isArray(data.todos)) {
        setTodos(data.todos);
      }
    } catch {
      // 待办列表加载失败不阻塞番茄钟
    }
  }, []);

  useEffect(() => {
    if (!loaded) return;
    void refreshTodos();
    const onFocus = () => void refreshTodos();
    window.addEventListener('focus', onFocus);
    window.addEventListener('learnbase:todos-updated', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('learnbase:todos-updated', onFocus);
    };
  }, [loaded, refreshTodos]);

  // 运行中每 250ms 刷新一次当前时间，保持倒计时与标签标题流畅准确。
  useEffect(() => {
    if (timer.status !== 'running' || !timer.endAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [timer.status, timer.endAt]);

  const saveSession = useCallback(
    async (payload: PendingSession) => {
      setSaveError(null);
      try {
        const response = await fetch('/api/pomodoro/sessions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; error?: string }
          | null;
        if (!response.ok || !data?.ok) {
          setSaveError(data?.error ?? `专注记录保存失败（HTTP ${response.status}）。`);
          setPendingSave(payload);
          return;
        }
        setPendingSave(null);
        setSaveError(null);
        void refreshTodos();
        // 刷新服务端数据，让概览「今日专注」与待办专注时长立即更新。
        router.refresh();
      } catch {
        setSaveError('专注记录保存失败：请确认本地服务仍在运行。');
        setPendingSave(payload);
      }
    },
    [refreshTodos, router],
  );

  // 阶段到点结算：专注完成写记录并自动进入短休/长休；休息结束回到专注空闲。
  useEffect(() => {
    if (!loaded || timer.status !== 'running' || !timer.endAt) return;
    if (now < timer.endAt) {
      completedEndRef.current = null;
      return;
    }
    if (completedEndRef.current === timer.endAt) return;
    completedEndRef.current = timer.endAt;

    const finishedAt = Date.now();
    if (timer.phase === 'focus') {
      const durationSeconds = Math.max(1, Math.round(timer.plannedMs / 1000));
      const startedAt =
        timer.sessionStartedAt ?? new Date(timer.endAt - timer.plannedMs).toISOString();
      const nextCycle = timer.cycleFocusDone + 1;
      const isLong = nextCycle > 0 && nextCycle % CYCLE_LENGTH === 0;
      const breakMinutes = isLong ? settings.longBreakMinutes : settings.breakMinutes;
      const breakMs = breakMinutes * 60000;
      setTimer({
        phase: isLong ? 'longBreak' : 'shortBreak',
        status: 'running',
        endAt: finishedAt + breakMs,
        remainingMs: breakMs,
        plannedMs: breakMs,
        cycleFocusDone: nextCycle,
        sessionStartedAt: null,
        todoId: timer.todoId,
      });
      const todoTitle =
        timer.todoId !== null ? todos.find((todo) => todo.id === timer.todoId)?.title : null;
      setNotice({
        id: finishedAt,
        tone: 'success',
        title: '专注完成！',
        text: `${Math.round(durationSeconds / 60)} 分钟专注已记录${
          todoTitle ? `到待办「${todoTitle}」` : ''
        }，已自动进入 ${breakMinutes} 分钟${isLong ? '长休' : '休息'}。`,
      });
      setNow(finishedAt);
      void saveSession({
        startedAt,
        durationSeconds,
        todoId: timer.todoId,
        endedAt: new Date(finishedAt).toISOString(),
      });
    } else {
      const wasLong = timer.phase === 'longBreak';
      const focusMs = settings.focusMinutes * 60000;
      setTimer({
        phase: 'focus',
        status: 'idle',
        endAt: null,
        remainingMs: focusMs,
        plannedMs: focusMs,
        cycleFocusDone: wasLong ? 0 : timer.cycleFocusDone,
        sessionStartedAt: null,
        todoId: timer.todoId,
      });
      setNotice({
        id: finishedAt,
        tone: 'info',
        title: '休息结束',
        text: '准备好后点击「开始专注」，继续下一段番茄钟。',
      });
      setNow(finishedAt);
    }
  }, [loaded, now, timer, settings, todos, saveSession]);

  // 页面内提示 12 秒后自动收起（也可手动关闭）。
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => {
      setNotice((current) => (current?.id === notice.id ? null : current));
    }, 12000);
    return () => window.clearTimeout(id);
  }, [notice]);

  const totalSeconds = Math.max(0, Math.ceil((timer.status === 'running' && timer.endAt ? Math.max(0, timer.endAt - now) : timer.remainingMs) / 1000));
  const countdownText = `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(
    totalSeconds % 60,
  ).padStart(2, '0')}`;
  const phaseLabel = timer.phase === 'focus' ? '专注' : timer.phase === 'longBreak' ? '长休' : '短休';
  const progress = Math.max(
    0,
    Math.min(
      100,
      (1 -
        (timer.status === 'running' && timer.endAt
          ? Math.max(0, timer.endAt - now)
          : timer.remainingMs) /
          Math.max(1, timer.plannedMs)) *
        100,
    ),
  );

  // 标签标题：计时进行/暂停时显示倒计时；恢复空闲时还原原标题。
  useEffect(() => {
    const active = timer.status === 'running' || timer.status === 'paused';
    if (active) {
      if (!wasActiveRef.current) {
        baseTitleRef.current = document.title;
        wasActiveRef.current = true;
      }
      const prefix = timer.status === 'paused' ? '已暂停 ' : '';
      document.title = `${prefix}${countdownText} · ${phaseLabel}${TITLE_SUFFIX}`;
    } else if (wasActiveRef.current) {
      wasActiveRef.current = false;
      document.title = baseTitleRef.current || 'LearnBase';
    }
  }, [timer.status, countdownText, phaseLabel, pathname]);

  const canEditFocus = timer.phase === 'focus' && timer.status === 'idle';
  const cycleDots = Math.min(CYCLE_LENGTH, Math.max(0, timer.cycleFocusDone));

  function startFocus() {
    if (!canEditFocus) return;
    const focusMs = settings.focusMinutes * 60000;
    const started = Date.now();
    completedEndRef.current = null;
    setNotice(null);
    setSaveError(null);
    setNow(started);
    setTimer({
      phase: 'focus',
      status: 'running',
      endAt: started + focusMs,
      remainingMs: focusMs,
      plannedMs: focusMs,
      cycleFocusDone: timer.cycleFocusDone,
      sessionStartedAt: new Date(started).toISOString(),
      todoId: timer.todoId,
    });
  }

  function togglePause() {
    const current = Date.now();
    if (timer.status === 'running' && timer.endAt) {
      setTimer({
        ...timer,
        status: 'paused',
        endAt: null,
        remainingMs: Math.max(0, timer.endAt - current),
      });
    } else if (timer.status === 'paused') {
      completedEndRef.current = null;
      setNow(current);
      setTimer({
        ...timer,
        status: 'running',
        endAt: current + Math.max(0, timer.remainingMs),
      });
    }
  }

  function resetFocus() {
    const focusMs = settings.focusMinutes * 60000;
    completedEndRef.current = null;
    setNotice(null);
    setNow(Date.now());
    setTimer({
      phase: 'focus',
      status: 'idle',
      endAt: null,
      remainingMs: focusMs,
      plannedMs: focusMs,
      cycleFocusDone: timer.cycleFocusDone,
      sessionStartedAt: null,
      todoId: timer.todoId,
    });
  }

  function skipBreak() {
    if (timer.phase === 'focus') return;
    const wasLong = timer.phase === 'longBreak';
    const focusMs = settings.focusMinutes * 60000;
    completedEndRef.current = null;
    setNotice(null);
    setNow(Date.now());
    setTimer({
      phase: 'focus',
      status: 'idle',
      endAt: null,
      remainingMs: focusMs,
      plannedMs: focusMs,
      cycleFocusDone: wasLong ? 0 : timer.cycleFocusDone,
      sessionStartedAt: null,
      todoId: timer.todoId,
    });
  }

  function updateSetting(key: keyof Settings, raw: string | number) {
    const value = clampSetting(raw, settings[key], key);
    const next = { ...settings, [key]: value };
    setSettings(next);
    if (key === 'focusMinutes' && canEditFocus) {
      const ms = value * 60000;
      setTimer((current) => ({ ...current, remainingMs: ms, plannedMs: ms }));
    }
  }

  function selectTodo(raw: string) {
    if (!canEditFocus) return;
    const nextId = raw === '' ? null : Number(raw);
    setTimer((current) => ({
      ...current,
      todoId: nextId !== null && Number.isInteger(nextId) && nextId > 0 ? nextId : null,
    }));
  }

  const todoOptions = (() => {
    const open = todos.filter((todo) => !todo.done);
    if (timer.todoId !== null && !open.some((todo) => todo.id === timer.todoId)) {
      const current = todos.find((todo) => todo.id === timer.todoId);
      if (current && current.done) return [...open, current];
      if (!current) {
        return [...open, { id: timer.todoId, title: `待办 #${timer.todoId}（已删除）`, note: '', done: false }];
      }
    }
    return open;
  })();

  const contextValue: PomodoroContextValue = {
    settings,
    timer,
    countdownText,
    phaseLabel,
    progress,
    cycleDots,
    canEditFocus,
    todos,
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
    retrySave: () => {
      if (pendingSave) void saveSession(pendingSave);
    },
  };

  return (
    <PomodoroContext.Provider value={contextValue}>
      {children}
      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className={`app-pop fixed left-1/2 top-4 z-[70] w-[min(92vw,560px)] -translate-x-1/2 rounded-card border bg-surface px-4 py-3 shadow-overlay ${
            notice.tone === 'success' ? 'border-brand/60' : 'border-line'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-section font-semibold text-ink">{notice.title}</p>
              <p className="mt-1 text-body app-muted">{notice.text}</p>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="app-btn app-btn-secondary control-sm shrink-0"
            >
              知道了
            </button>
          </div>
        </div>
      ) : null}

      {pathname === '/focus' ? null : collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label={`展开番茄钟，当前${phaseLabel}倒计时 ${countdownText}`}
          className="app-card fixed bottom-5 right-5 z-40 flex items-center gap-2 px-3 py-2 shadow-popover"
        >
          <span className="text-meta font-medium text-ink">番茄钟</span>
          <Badge tone={timer.phase === 'focus' ? 'brand' : 'accent'}>{phaseLabel}</Badge>
          <span className="tabular-nums text-body font-semibold text-ink">{countdownText}</span>
        </button>
      ) : (
        <aside
          aria-label="番茄钟"
          className="app-card fixed bottom-5 right-5 z-40 w-[292px] max-w-[calc(100vw-2rem)] p-3 shadow-popover"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  timer.phase === 'focus' ? 'bg-danger' : 'bg-accent'
                }`}
                aria-hidden
              />
              <span className="text-body font-semibold text-ink">番茄钟</span>
              <Badge tone={timer.phase === 'focus' ? 'brand' : 'accent'}>{phaseLabel}</Badge>
            </div>
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="收起番茄钟"
              className="control-sm rounded-control border border-line px-2 text-meta text-muted hover:bg-canvas"
            >
              收起
            </button>
          </div>

          <div className="mt-2 flex items-end justify-between gap-2">
            <p className="tabular-nums text-stat font-semibold leading-none text-ink">{countdownText}</p>
            <div className="text-right">
              <p className="text-meta app-subtle">已专注 {cycleDots} / {CYCLE_LENGTH} 段</p>
              <div className="mt-1 flex justify-end gap-1" aria-hidden>
                {Array.from({ length: CYCLE_LENGTH }, (_, index) => (
                  <span
                    key={index}
                    className={`h-1.5 w-3 rounded-full ${
                      index < cycleDots ? 'bg-brand' : 'bg-track'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-track" aria-hidden>
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${
                timer.phase === 'focus' ? 'bg-brand' : 'bg-accent'
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {canEditFocus ? (
              <button
                type="button"
                onClick={startFocus}
                className="app-btn app-btn-primary control-sm flex-1"
              >
                开始专注
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={togglePause}
                  className="app-btn app-btn-secondary control-sm"
                >
                  {timer.status === 'running' ? '暂停' : '继续'}
                </button>
                {timer.phase === 'focus' ? (
                  <button
                    type="button"
                    onClick={resetFocus}
                    className="app-btn app-btn-secondary control-sm"
                  >
                    结束
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={skipBreak}
                    className="app-btn app-btn-secondary control-sm"
                  >
                    跳过休息
                  </button>
                )}
              </>
            )}
          </div>

          <label className="mt-2.5 block text-meta app-subtle">
            关联待办（可选）
            <select
              value={timer.todoId === null ? '' : String(timer.todoId)}
              onChange={(event) => selectTodo(event.target.value)}
              onFocus={() => void refreshTodos()}
              disabled={!canEditFocus}
              className="control-sm mt-1 block w-full rounded-control border border-line-strong bg-surface px-2 text-body text-ink disabled:opacity-70"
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

          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {(
              [
                ['focusMinutes', '专注'],
                ['breakMinutes', '短休'],
                ['longBreakMinutes', '长休'],
              ] as Array<[keyof Settings, string]>
            ).map(([key, label]) => (
              <label key={key} className="block text-meta app-subtle">
                {label}
                <span className="ml-1 text-[10px]">分钟</span>
                <input
                  type="number"
                  min={LIMITS[key][0]}
                  max={LIMITS[key][1]}
                  step={1}
                  value={settings[key]}
                  onChange={(event) => updateSetting(key, event.target.value)}
                  aria-label={`${label}分钟数`}
                  className="control-sm mt-1 w-full rounded-control border border-line-strong bg-surface px-1.5 text-center text-body text-ink"
                />
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-4 app-subtle">
            默认 25 + 5 分钟，每 4 段专注后长休 15 分钟；设置自动记住。
          </p>

          {saveError ? (
            <div
              role="alert"
              className="mt-2 rounded-control border border-danger-line bg-danger-surface px-2.5 py-2 text-meta text-danger"
            >
              <p>{saveError}</p>
              {pendingSave ? (
                <button
                  type="button"
                  onClick={() => void saveSession(pendingSave)}
                  className="app-btn app-btn-secondary control-sm mt-1.5"
                >
                  重试保存
                </button>
              ) : null}
            </div>
          ) : null}
        </aside>
      )}
    </PomodoroContext.Provider>
  );
}

/** 兼容旧命名：浮层小组件由 Provider 内建渲染。 */
export const PomodoroDock = PomodoroProvider;
