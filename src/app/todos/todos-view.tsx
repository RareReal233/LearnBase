'use client';

import { useMemo, useState } from 'react';
import { Badge } from '@/components/badge';
import { formatDateTime } from '@/lib/format';
import { describeTodoDue } from '@/lib/todos/due';
import type { Todo } from '@/lib/todos/repository';

function sortOpen(todos: Todo[]): Todo[] {
  return todos.slice().sort((left, right) => {
    if (left.dueDate === null && right.dueDate !== null) return 1;
    if (left.dueDate !== null && right.dueDate === null) return -1;
    if (left.dueDate !== right.dueDate) {
      return (left.dueDate ?? '').localeCompare(right.dueDate ?? '');
    }
    return left.createdAt.localeCompare(right.createdAt);
  });
}

function sortDone(todos: Todo[]): Todo[] {
  return todos.slice().sort((left, right) => {
    const leftTime = left.completedAt ?? left.createdAt;
    const rightTime = right.completedAt ?? right.createdAt;
    return rightTime.localeCompare(leftTime);
  });
}

const DUE_STRIPES: Record<'danger' | 'warning' | 'accent' | 'neutral', string> = {
  danger: 'border-l-danger/60',
  warning: 'border-l-warning/60',
  accent: 'border-l-accent/60',
  neutral: 'border-l-line-strong',
};

export function TodosView({ initial }: { initial: Todo[] }) {
  const [todos, setTodos] = useState(initial);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmTodo, setConfirmTodo] = useState<Todo | null>(null);

  const openTodos = useMemo(() => sortOpen(todos.filter((todo) => !todo.done)), [todos]);
  const doneTodos = useMemo(() => sortDone(todos.filter((todo) => todo.done)), [todos]);

  async function addTodo() {
    const trimmed = title.trim();
    if (!trimmed) {
      setError('标题不能为空。');
      return;
    }
    setBusy('add');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/todos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: trimmed,
          note: note.trim(),
          dueDate: dueDate || null,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; todo?: Todo; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.todo) {
        setError(data?.error ?? `添加失败（HTTP ${response.status}）。`);
        return;
      }
      setTodos((current) => [...current, data.todo as Todo]);
      setTitle('');
      setNote('');
      setDueDate('');
      setNotice('已添加待办。');
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(null);
    }
  }

  async function toggleDone(todo: Todo, done: boolean) {
    setBusy(`toggle-${todo.id}`);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/todos', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: todo.id, done }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; todo?: Todo; error?: string }
        | null;
      if (!response.ok || !data?.ok || !data.todo) {
        setError(data?.error ?? `更新失败（HTTP ${response.status}）。`);
        return;
      }
      setTodos((current) => current.map((item) => (item.id === todo.id ? (data.todo as Todo) : item)));
      setNotice(done ? '已标记完成。' : '已恢复为未完成。');
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(null);
    }
  }

  async function removeTodo(todo: Todo) {
    setBusy(`delete-${todo.id}`);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/todos', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: todo.id }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `删除失败（HTTP ${response.status}）。`);
        return;
      }
      setTodos((current) => current.filter((item) => item.id !== todo.id));
      setConfirmTodo(null);
      setNotice(`已删除待办：${todo.title}`);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(null);
    }
  }

  const row = (todo: Todo) => {
    const due = describeTodoDue(todo.dueDate);
    return (
      <li
        key={todo.id}
        className={`flex flex-wrap items-start justify-between gap-3 rounded-card border border-line border-l-[3px] bg-surface px-4 py-3 ${
          todo.done ? 'border-l-line-strong' : DUE_STRIPES[due.tone]
        }`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <input
            type="checkbox"
            checked={todo.done}
            disabled={busy !== null}
            onChange={(event) => void toggleDone(todo, event.target.checked)}
            aria-label={todo.done ? `取消完成：${todo.title}` : `完成：${todo.title}`}
            className="mt-1"
          />
          <div className="min-w-0">
            <p className={`text-body font-medium ${todo.done ? 'text-subtle line-through' : 'text-ink'}`}>
              {todo.title}
            </p>
            {todo.note ? (
              <p className="mt-1 whitespace-pre-wrap text-meta app-subtle">{todo.note}</p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-meta app-subtle">
              <Badge tone={due.tone}>{due.label}</Badge>
              {todo.focusSeconds > 0 ? (
                <Badge tone="accent">已专注 {Math.round(todo.focusSeconds / 60)} 分钟</Badge>
              ) : null}
              {todo.dueDate ? <span>截止 {todo.dueDate}</span> : null}
              {todo.done && todo.completedAt ? (
                <span>完成于 {formatDateTime(todo.completedAt)}</span>
              ) : null}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setConfirmTodo(todo)}
          disabled={busy !== null}
          className="app-btn app-btn-danger control-sm shrink-0"
        >
          删除
        </button>
      </li>
    );
  };

  return (
    <div className="mt-4">
      <section className="app-card app-card-pad" aria-labelledby="todo-add-heading">
        <h2 id="todo-add-heading" className="app-subheading">
          添加待办
        </h2>
        <div className="mt-3 grid gap-3">
          <div>
            <label htmlFor="todo-title" className="block text-meta font-medium text-ink">
              标题（必填）
            </label>
            <input
              id="todo-title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              placeholder="例如：完成第 3 章习题"
              className="control-md mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
            <div>
              <label htmlFor="todo-note" className="block text-meta font-medium text-ink">
                备注（可选）
              </label>
              <textarea
                id="todo-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="补充说明、资料页码等"
                className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />
            </div>
            <div>
              <label htmlFor="todo-due" className="block text-meta font-medium text-ink">
                截止日期（可选）
              </label>
              <input
                id="todo-due"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="control-md mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />
            </div>
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => void addTodo()}
              disabled={busy !== null || !title.trim()}
              className="app-btn app-btn-primary control-md"
            >
              {busy === 'add' ? '添加中…' : '添加待办'}
            </button>
          </div>
        </div>
      </section>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-control border border-success-line bg-success-surface px-3 py-2 text-body text-success">
            {notice}
          </p>
        ) : null}
      </div>

      <section className="mt-5" aria-labelledby="todo-open-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="todo-open-heading" className="app-subheading">
            未完成
          </h2>
          <Badge tone="neutral">{openTodos.length} 条</Badge>
        </div>
        {openTodos.length === 0 ? (
          <p className="mt-3 rounded-card border border-dashed border-line-strong bg-surface px-4 py-8 text-center text-body app-subtle">
            没有未完成的待办。
          </p>
        ) : (
          <ul className="mt-3 space-y-2">{openTodos.map(row)}</ul>
        )}
      </section>

      <section className="mt-6" aria-labelledby="todo-done-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="todo-done-heading" className="app-subheading">
            已完成
          </h2>
          <Badge tone="neutral">{doneTodos.length} 条</Badge>
        </div>
        {doneTodos.length === 0 ? (
          <p className="mt-3 rounded-card border border-dashed border-line-strong bg-surface px-4 py-8 text-center text-body app-subtle">
            还没有已完成的待办。
          </p>
        ) : (
          <ul className="mt-3 space-y-2">{doneTodos.map(row)}</ul>
        )}
      </section>

      {confirmTodo ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-4">
          <div className="app-pop w-full max-w-sm rounded-card border border-line bg-surface p-5 shadow-overlay">
            <h3 className="text-body font-semibold text-ink">确认删除</h3>
            <p className="mt-2 text-body app-muted">
              删除待办「{confirmTodo.title}」？此操作不可撤销。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTodo(null)}
                className="app-btn app-btn-secondary control-md"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void removeTodo(confirmTodo)}
                className="app-btn app-btn-danger control-md"
              >
                {busy === `delete-${confirmTodo.id}` ? '删除中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
