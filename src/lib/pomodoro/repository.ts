import { getDb } from '../db';
import { addLocalDays, startOfLocalDay } from '../review/time';

export type PomodoroSession = {
  id: number;
  startedAt: string;
  durationSeconds: number;
  todoId: number | null;
  endedAt: string;
  createdAt: string;
};

export type TodayFocusSummary = {
  sessions: number;
  minutes: number;
  seconds: number;
};

export class PomodoroError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'PomodoroError';
    this.status = status;
  }
}

type SessionRow = {
  id: number;
  startedAt: string;
  durationSeconds: number;
  todoId: number | null;
  endedAt: string;
  createdAt: string;
};

export type RecentPomodoroSession = PomodoroSession & {
  todoTitle: string | null;
};

/** 最近的专注记录（含关联待办标题），用于专注页展示。 */
export function listRecentPomodoroSessions(limit = 8): RecentPomodoroSession[] {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 50);
  const rows = getDb()
    .prepare(
      `SELECT p.id,
              p.started_at AS startedAt,
              p.duration_seconds AS durationSeconds,
              p.todo_id AS todoId,
              p.ended_at AS endedAt,
              p.created_at AS createdAt,
              t.title AS todoTitle
         FROM pomodoro_sessions p
         LEFT JOIN todos t ON t.id = p.todo_id
        ORDER BY p.started_at DESC, p.id DESC
        LIMIT ?`,
    )
    .all(safeLimit) as Array<SessionRow & { todoTitle: string | null }>;
  return rows.map((row) => ({
    id: row.id,
    startedAt: row.startedAt,
    durationSeconds: row.durationSeconds,
    todoId: row.todoId,
    endedAt: row.endedAt,
    createdAt: row.createdAt,
    todoTitle: row.todoTitle ?? null,
  }));
}

/** 今日专注汇总：按开始时间落在本机今日的专注记录统计段数与分钟数。 */
export function getTodayFocusSummary(now: Date = new Date()): TodayFocusSummary {
  const start = startOfLocalDay(now);
  const end = addLocalDays(start, 1);
  const row = getDb()
    .prepare(
      `SELECT COUNT(1) AS sessions, COALESCE(SUM(duration_seconds), 0) AS seconds
         FROM pomodoro_sessions
        WHERE started_at >= ? AND started_at < ?`,
    )
    .get(start.toISOString(), end.toISOString()) as { sessions: number; seconds: number };
  return {
    sessions: row.sessions,
    minutes: Math.round(row.seconds / 60),
    seconds: row.seconds,
  };
}

/**
 * 记录一段完成的专注：
 * - 校验开始时间与时长；
 * - 写入 pomodoro_sessions；
 * - 若关联了未删除待办，同一事务把时长累计到 todos.focus_seconds。
 */
export function recordPomodoroSession(input: {
  startedAt?: unknown;
  durationSeconds?: unknown;
  todoId?: unknown;
  endedAt?: unknown;
}): { session: PomodoroSession; today: TodayFocusSummary } {
  if (typeof input.startedAt !== 'string' || !input.startedAt.trim()) {
    throw new PomodoroError('startedAt 需为 ISO 时间字符串。');
  }
  const startedDate = new Date(input.startedAt);
  if (Number.isNaN(startedDate.getTime())) {
    throw new PomodoroError('startedAt 不是有效时间。');
  }
  const durationSeconds = Number(input.durationSeconds);
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 86400) {
    throw new PomodoroError('durationSeconds 需为 1–86400 秒的整数。');
  }

  let todoId: number | null = null;
  if (input.todoId !== undefined && input.todoId !== null && input.todoId !== '') {
    const parsed = Number(input.todoId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new PomodoroError('无效的待办 ID。');
    }
    todoId = parsed;
  }

  const endedAt =
    typeof input.endedAt === 'string' && !Number.isNaN(new Date(input.endedAt).getTime())
      ? new Date(input.endedAt).toISOString()
      : new Date(startedDate.getTime() + durationSeconds * 1000).toISOString();
  const createdAt = new Date().toISOString();
  const db = getDb();

  let inserted: SessionRow | undefined;
  const run = db.transaction(() => {
    let linkedTodoId: number | null = null;
    if (todoId !== null) {
      const todo = db.prepare('SELECT id FROM todos WHERE id = ?').get(todoId) as
        | { id: number }
        | undefined;
      // 待办在计时期间被删除时仍保留这段专注记录，只是不再关联待办。
      linkedTodoId = todo ? todoId : null;
    }

    const info = db
      .prepare(
        `INSERT INTO pomodoro_sessions (started_at, duration_seconds, todo_id, ended_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(startedDate.toISOString(), durationSeconds, linkedTodoId, endedAt, createdAt);
    const id = Number(info.lastInsertRowid);
    if (linkedTodoId !== null) {
      db.prepare('UPDATE todos SET focus_seconds = focus_seconds + ? WHERE id = ?').run(
        durationSeconds,
        linkedTodoId,
      );
    }
    inserted = {
      id,
      startedAt: startedDate.toISOString(),
      durationSeconds,
      todoId: linkedTodoId,
      endedAt,
      createdAt,
    };
  });
  run();
  if (!inserted) throw new PomodoroError('记录专注失败，请稍后重试。', 500);
  return { session: inserted, today: getTodayFocusSummary() };
}
