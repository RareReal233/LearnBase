import type { Metadata } from 'next';
import { listTodos } from '@/lib/todos/repository';
import { TodosView } from './todos-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '待办',
};

export default function TodosPage() {
  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">待办</h1>
        <p className="mt-1 text-body app-muted">
          记录学习安排与截止日期；倒计时按本地日期计算，逾期会红色提示。
        </p>
      </header>
      <TodosView initial={listTodos()} />
    </main>
  );
}
