import Link from 'next/link';
import { listQuizStats } from '@/lib/quiz-stats';

/** 「刷题」tab：原 /quiz 聚合内容。 */
export function QuizOverview() {
  const documents = listQuizStats();
  const totalPublished = documents.reduce((sum, item) => sum + item.publishedCount, 0);

  if (documents.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
        <p className="text-body font-medium text-ink">还没有任何资料</p>
        <p className="mt-1 text-body app-subtle">先导入资料、生成并发布习题，再来刷题。</p>
        <Link
          href="/documents"
          className="mt-4 inline-flex h-10 items-center rounded-control bg-brand px-5 text-body font-medium text-brand-contrast hover:bg-brand/85"
        >
          去导入资料
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body app-muted">
          全部文档的题目概况，点击进入对应文档开始刷题。当前共有 {totalPublished} 道已发布习题。
        </p>
        <Link
          href="/wrong-answers/practice"
          className="inline-flex h-9 items-center rounded-control border border-line-strong bg-surface px-4 text-body text-muted hover:bg-canvas hover:text-ink"
        >
          错题重练
        </Link>
      </div>

      <ul className="mt-4 space-y-3">
        {documents.map((item) => (
          <li key={item.id} className="app-card app-card-pad">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="max-w-full truncate text-title font-semibold text-ink" title={item.filename}>
                    {item.filename}
                  </h2>
                  {item.documentStatus === 'original_only' ? (
                    <span className="rounded border border-warning-line bg-warning-surface px-1.5 py-0.5 text-meta text-warning">
                      仅原文
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-body app-subtle">
                  题目 {item.questionCount} 道 · 已发布 {item.publishedCount} 道
                </p>
              </div>

              {item.publishedCount > 0 ? (
                <Link
                  href={`/documents/${item.id}/practice`}
                  className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-body font-medium text-brand-contrast hover:bg-brand/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  进入刷题
                </Link>
              ) : (
                <span className="text-meta app-subtle">暂无已发布习题</span>
              )}
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-control border border-line bg-canvas px-3 py-2">
                <dt className="text-meta app-subtle">已答 / 待刷</dt>
                <dd className="mt-1 text-body font-medium text-ink">
                  {item.publishedCount > 0 ? `${item.answeredPublished} / ${item.pending}` : '—'}
                </dd>
              </div>
              <div className="rounded-control border border-line bg-canvas px-3 py-2">
                <dt className="text-meta app-subtle">正确率</dt>
                <dd className="mt-1 text-body font-medium text-ink">
                  {item.accuracy === null ? '—' : `${item.accuracy}%（${item.correctAttempts}/${item.attemptCount}）`}
                </dd>
              </div>
              <div className="rounded-control border border-line bg-canvas px-3 py-2">
                <dt className="text-meta app-subtle">作答次数</dt>
                <dd className="mt-1 text-body font-medium text-ink">
                  {item.attemptCount > 0 ? item.attemptCount : '—'}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
