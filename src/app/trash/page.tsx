import type { Metadata } from 'next';
import { getTrash } from '@/lib/trash/repository';
import { TrashView } from './trash-view';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '回收站',
};

export default function TrashPage() {
  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">回收站</h1>
        <p className="mt-1 text-body app-muted">
          删除的内容会先进入回收站；恢复后回到原列表，清空后才会物理删除并移除磁盘文件。
        </p>
      </header>
      <TrashView initial={getTrash()} />
    </main>
  );
}
