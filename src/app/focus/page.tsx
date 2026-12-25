import type { Metadata } from 'next';
import Link from 'next/link';
import { PomodoroPanel } from '@/components/pomodoro-panel';
import {
  getTodayFocusSummary,
  listRecentPomodoroSessions,
} from '@/lib/pomodoro/repository';

export const metadata: Metadata = {
  title: '专注',
};

export const dynamic = 'force-dynamic';

export default function FocusPage() {
  const now = new Date();
  const today = getTodayFocusSummary(now);
  const sessions = listRecentPomodoroSessions(8);

  return (
    <main className="app-page app-page-wide">
      <header>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-meta font-semibold tracking-[0.16em] text-brand uppercase">Focus</p>
            <h1 className="app-heading mt-1">专注</h1>
            <p className="mt-1 text-body app-muted">
              用番茄钟把学习切成不被打断的专注段。计时在全局持续，切到任何页面都不会中断；每段专注完成后自动记录。
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/overview" className="app-link text-body">
              查看学习概览
            </Link>
            <Link href="/todos" className="app-link text-body">
              管理待办
            </Link>
          </div>
        </div>
      </header>

      <PomodoroPanel today={today} sessions={sessions} />
    </main>
  );
}
