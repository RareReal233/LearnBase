import type { Metadata } from 'next';
import { listReaderNoteSummary } from '@/lib/reader-notes/repository';
import { NotesView } from './notes-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '笔记',
};

export default function NotesPage() {
  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">笔记</h1>
        <p className="mt-1 text-body app-muted">
          阅读器里保存的页级文字便签、划选高亮与手写记录，按资料汇总在这里；点击「打开定位」可回到原文对应页。
        </p>
      </header>
      <NotesView initial={listReaderNoteSummary()} />
    </main>
  );
}
