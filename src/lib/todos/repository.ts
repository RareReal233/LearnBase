import { getDb } from '../db';
import { parseDueDate } from './due';

export type Todo = {
  id: number;
  title: string;
  note: string;
  dueDate: string | null;
  done: boolean;
  createdAt: string;
  completedAt: string | null;
  /** 关联番茄钟累计专注秒数。 */
  focusSeconds: number;
};

type TodoRow = {
  id: number;
  title: string;
  note: string;
  due_date: string | null;
  done: number;
  created_at: string;
  completed_at: string | null;
  focus_seconds: number;
};

const TITLE_MAX = 200;
const NOTE_MAX = 2000;

function toTodo(row: TodoRow): Todo {
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    dueDate: row.due_date,
    done: row.done === 1,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    focusSeconds: row.focus_seconds ?? 0,
  };
}

/** 未完成按截止日期升序（无日期排后），已完成按完成时间倒序。 */
export function listTodos(): Todo[] {
  const rows = getDb()
    .prepare(
      `SELECT id, title, note, due_date, done, created_at, completed_at, focus_seconds
         FROM todos
        ORDER BY done ASC,
                 CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC,
                 due_date ASC,
                 created_at ASC,
                 id ASC`,
    )
    .all() as TodoRow[];

  return rows.map(toTodo);
}

export type TodoMutationResult =
  | { ok: true; todo: Todo }
  | { ok: false; error: string };

type DueParseResult = { ok: true; value: string | null } | { ok: false };

function normalizeDueDate(value: unknown): DueParseResult {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!parseDueDate(trimmed)) return { ok: false };
  return { ok: true, value: trimmed };
}

export function createTodo(input: {
  title: unknown;
  note?: unknown;
  dueDate?: unknown;
}): TodoMutationResult {
  if (typeof input.title !== 'string') return { ok: false, error: '标题不能为空。' };
  const title = input.title.trim();
  if (!title) return { ok: false, error: '标题不能为空。' };
  if (title.length > TITLE_MAX) return { ok: false, error: `标题不能超过 ${TITLE_MAX} 字。` };

  let note = '';
  if (typeof input.note === 'string') {
    note = input.note.trim();
    if (note.length > NOTE_MAX) return { ok: false, error: `备注不能超过 ${NOTE_MAX} 字。` };
  } else if (input.note !== undefined && input.note !== null) {
    return { ok: false, error: '备注必须是字符串。' };
  }

  const due = normalizeDueDate(input.dueDate);
  if (!due.ok) return { ok: false, error: '截止日期格式需为 YYYY-MM-DD。' };
  const dueDate = due.value;

  const createdAt = new Date().toISOString();
  const info = getDb()
    .prepare(
      `INSERT INTO todos (title, note, due_date, done, created_at)
       VALUES (?, ?, ?, 0, ?)`,
    )
    .run(title, note, dueDate, createdAt);

  return {
    ok: true,
    todo: {
      id: Number(info.lastInsertRowid),
      title,
      note,
      dueDate,
      done: false,
      createdAt,
      completedAt: null,
      focusSeconds: 0,
    },
  };
}

export function setTodoDone(id: number, done: boolean): TodoMutationResult {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, title, note, due_date, done, created_at, completed_at, focus_seconds
         FROM todos WHERE id = ?`,
    )
    .get(id) as TodoRow | undefined;
  if (!row) return { ok: false, error: '待办不存在。' };

  const completedAt = done ? new Date().toISOString() : null;
  db.prepare('UPDATE todos SET done = ?, completed_at = ? WHERE id = ?').run(
    done ? 1 : 0,
    completedAt,
    id,
  );

  return {
    ok: true,
    todo: { ...toTodo(row), done, completedAt },
  };
}

export function deleteTodo(id: number): boolean {
  const db = getDb();
  const info = db
    .prepare('DELETE FROM todos WHERE id = ?')
    .run(id);
  if (info.changes > 0) {
    // 待办被硬删除后，历史番茄钟记录保留但解除关联。
    db.prepare('UPDATE pomodoro_sessions SET todo_id = NULL WHERE todo_id = ?').run(id);
  }
  return info.changes > 0;
}

export type TodoSummary = {
  openCount: number;
  recent: Todo[];
};

/** 概览页使用：未完成总数 + 按截止日期升序的最近 3 条。 */
export function getTodoSummary(limit = 3): TodoSummary {
  const db = getDb();
  const openCount = (
    db.prepare('SELECT COUNT(1) AS c FROM todos WHERE done = 0').get() as { c: number }
  ).c;

  const rows = db
    .prepare(
      `SELECT id, title, note, due_date, done, created_at, completed_at, focus_seconds
         FROM todos
        WHERE done = 0
        ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC,
                 due_date ASC,
                 created_at ASC,
                 id ASC
        LIMIT ?`,
    )
    .all(limit) as TodoRow[];

  return { openCount, recent: rows.map(toTodo) };
}
