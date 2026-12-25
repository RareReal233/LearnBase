import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/badge';
import { getLearningMap, listMaps } from '@/lib/map/repository';
import { nextStepForMap } from '@/lib/map/next-step';
import { getOverview } from '@/lib/overview/repository';
import { getTodayFocusSummary } from '@/lib/pomodoro/repository';
import { getTagStats } from '@/lib/tags/stats';
import { describeTodoDue } from '@/lib/todos/due';
import { getTodoSummary } from '@/lib/todos/repository';
import { MapNextSteps, type MapNextStepItem } from './map-next-steps';
import { LearningHeatmap } from './learning-heatmap';
import { TrendChart } from './trend-chart';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '学习概览',
};

function StatCard({
  label,
  value,
  hint,
  tile = false,
  featured = false,
}: {
  label: string;
  value: number | string;
  hint: string;
  tile?: boolean;
  featured?: boolean;
}) {
  return (
    <div
      className={
        tile
          ? `app-stat-tile ${featured ? 'app-stat-tile-featured' : ''}`
          : 'app-card px-4 py-3'
      }
    >
      <p className="text-meta app-subtle">{label}</p>
      <p className="mt-1 text-stat font-bold tabular-nums text-ink">{value}</p>
      <p className="mt-1 text-meta app-muted">{hint}</p>
    </div>
  );
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const { range } = await searchParams;
  const rangeDays = range === '30' ? 30 : 7;
  const overview = getOverview(new Date(), rangeDays);
  const { content, review, forecast, streak, trend, reviewLogs, reviewLogDocuments } = overview;
  const todoSummary = getTodoSummary();
  const focusToday = getTodayFocusSummary(new Date(overview.generatedAt));
  const tagStats = getTagStats(new Date(overview.generatedAt));
  const taggedTotal = tagStats.reduce(
    (sum, stat) => sum + stat.knowledgePoints + stat.questions + stat.flashcards,
    0,
  );
  const maxForecast = Math.max(1, ...forecast.map((day) => day.total));
  const maxLog = Math.max(1, ...reviewLogs.days.map((day) => day.total));
  const today = new Date(overview.generatedAt);
  const dateLabel = `${today.getFullYear()} 年 ${today.getMonth() + 1} 月 ${today.getDate()} 日`;

  // 与 /map 共用同一套解锁与下一步口径；两种口径都算好，由前端预览切换。
  const mapSteps: MapNextStepItem[] = listMaps().flatMap((summary) => {
    const learningMap = getLearningMap(summary.id);
    if (!learningMap) return [];
    const locked = nextStepForMap(learningMap.nodes, false);
    const free = nextStepForMap(learningMap.nodes, true);
    return [
      {
        id: summary.id,
        filename: summary.filename,
        subject: summary.subject,
        nextLocked: locked ? { title: locked.node.title, level: locked.node.level } : null,
        nextFree: free ? { title: free.node.title, level: free.node.level } : null,
      },
    ];
  });

  return (
    <main className="app-page app-page-wide app-page-dashboard">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-meta font-semibold tracking-[0.16em] text-brand uppercase">
            今日学习台
          </p>
          <h1 className="app-heading mt-1">学习概览</h1>
          <p className="mt-1 text-body app-muted">
            {dateLabel} · 今日复习、内容资产与未来 7 天到期预测。
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-body text-muted">
            <span>
              今日专注 <span className="font-semibold text-ink">{focusToday.sessions}</span> 段共{' '}
              <span className="font-semibold text-ink">{focusToday.minutes}</span> 分钟
            </span>
            <AppLink href="/focus" className="text-meta">
              进入专注
            </AppLink>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppLink href="/questions?tab=quiz" className="app-btn app-btn-secondary control-md">
            去刷题
          </AppLink>
          <AppLink href="/review" className="app-btn app-btn-primary control-md">
            开始复习
          </AppLink>
        </div>
      </header>

      <section
        className="app-hero app-card app-card-pad mt-5"
        aria-labelledby="overview-today-heading"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="overview-today-heading" className="app-subheading">
              今日复习
            </h2>
            <p className="mt-1 text-meta app-subtle">
              按每日配额推进；已复习、剩余与明日预计一眼可见。
            </p>
          </div>
          <Badge tone="neutral">
            每日上限 到期 {review.dueLimit} · 新卡 {review.newLimit}
          </Badge>
        </div>

        <div className="app-stagger mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <StatCard
            tile
            featured
            label="今日已复习"
            value={review.reviewedTotal}
            hint={`闪卡 ${review.reviewedFlashcards} · 题 ${review.reviewedQuestions} · 到期 ${review.reviewedDue} · 新卡 ${review.reviewedNew}`}
          />
          <StatCard
            tile
            label="今日还剩"
            value={review.remainingTotal}
            hint={`闪卡 ${review.remainingFlashcards} · 题 ${review.remainingQuestions}`}
          />
          <StatCard
            tile
            label="明日预计"
            value={review.tomorrowTotal}
            hint={`闪卡 ${review.tomorrowFlashcards} · 题 ${review.tomorrowQuestions}`}
          />
          <StatCard
            tile
            label="连续学习"
            value={`${streak.current} 天`}
            hint={streak.activeToday ? '今天已学习' : '今天还没学习'}
          />
          <StatCard
            tile
            label="今日状态"
            value={review.limitReached ? '已达上限' : '可继续'}
            hint={review.limitReached ? '今日队列暂停出题' : '按计划继续复习'}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <AppLink href="/wrong-answers/practice" className="app-btn app-btn-primary control-md">
            错题重练
          </AppLink>
          <AppLink href="/documents" className="app-btn app-btn-secondary control-md">
            导入资料
          </AppLink>
          <span className="ml-auto text-meta app-subtle">
            连续学习 {streak.current} 天 · 明日预计 {review.tomorrowTotal} 项
          </span>
        </div>
      </section>

      <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section
          className="app-card app-card-pad app-reveal"
          aria-labelledby="overview-todos-heading"
        >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="overview-todos-heading" className="app-subheading-sm">
              待办
            </h2>
            <p className="mt-1 text-meta app-subtle">
              未完成 {todoSummary.openCount} 条 · 最近 3 条按截止日期升序
            </p>
          </div>
          <AppLink href="/todos" className="app-btn app-btn-secondary control-md">
            查看全部待办
          </AppLink>
        </div>

        {todoSummary.recent.length === 0 ? (
          <p className="mt-3 rounded-control border border-dashed border-line-strong px-3 py-2.5 text-center text-body app-subtle">
            暂无未完成待办，可在「待办」页添加学习安排。
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {todoSummary.recent.map((todo) => {
              const due = describeTodoDue(todo.dueDate, today);
              return (
                <li
                  key={todo.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-canvas px-3 py-2"
                >
                  <span className="min-w-0 flex-1 truncate text-body text-ink">{todo.title}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    {todo.dueDate ? (
                      <span className="text-meta app-subtle">截止 {todo.dueDate}</span>
                    ) : null}
                    <Badge tone={due.tone}>{due.label}</Badge>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        </section>

        <section className="app-card app-card-pad app-reveal" aria-labelledby="overview-map-heading">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="overview-map-heading" className="app-subheading-sm">
                学习地图下一步
              </h2>
              <p className="mt-1 text-meta app-subtle">
                与学习地图页共用同一解锁口径；默认跟随地图页保存的显示模式，也可在此切换预览。
              </p>
            </div>
            <AppLink href="/map" className="app-btn app-btn-secondary control-md">
              打开学习地图
            </AppLink>
          </div>

          <div className="mt-3">
            <MapNextSteps items={mapSteps} />
          </div>
        </section>
      </div>

      <section className="mt-6 app-reveal" aria-labelledby="overview-content-heading">
        <h2 id="overview-content-heading" className="app-subheading">
          内容资产
        </h2>
        <div className="app-stagger mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="资料与原文"
            value={content.documents}
            hint={`${content.passages} 段原文`}
          />
          <StatCard
            label="知识点"
            value={content.knowledge.total}
            hint={`已发布 ${content.knowledge.published} · 草稿 ${content.knowledge.draft}`}
          />
          <StatCard
            label="习题"
            value={content.questions.total}
            hint={`已发布 ${content.questions.published} · 草稿 ${content.questions.draft}`}
          />
          <StatCard
            label="闪卡"
            value={content.flashcards.total}
            hint={`知识 ${content.flashcards.knowledge} · 错题 ${content.flashcards.wrong} · 记忆 ${content.flashcards.memory}`}
          />
          <StatCard
            label="错题本"
            value={content.wrongAnswers}
            hint="当前收录的错题数"
          />
          <StatCard
            label="累计作答"
            value={content.attempts}
            hint={`答对 ${content.correctAttempts} 次`}
          />
          <StatCard
            label="正确率"
            value={content.accuracy === null ? '—' : `${content.accuracy}%`}
            hint="按全部作答次数统计"
          />
          <StatCard
            label="复习状态"
            value={review.limitReached ? '已满' : '进行中'}
            hint="SM-2 调度 · 每日上限"
          />
        </div>
      </section>

      <section className="mt-6 app-card app-card-pad app-reveal" aria-labelledby="overview-tags-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="overview-tags-heading" className="app-subheading-sm">
              认知标签分布
            </h2>
            <p className="mt-1 text-meta app-subtle">
              按「记忆 / 理解 / 应用」统计绑定条目；已掌握指复习次数 ≥ 2 且间隔 ≥ 7 天。点击数量可跳转到对应筛选列表。
            </p>
          </div>
          <Badge tone="neutral">已标记 {taggedTotal} 条</Badge>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-body">
            <thead className="border-b border-line bg-canvas text-meta tracking-wide app-subtle uppercase">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">标签</th>
                <th scope="col" className="px-3 py-2 font-medium">知识点</th>
                <th scope="col" className="px-3 py-2 font-medium">题目</th>
                <th scope="col" className="px-3 py-2 font-medium">闪卡</th>
                <th scope="col" className="px-3 py-2 font-medium">已掌握</th>
                <th scope="col" className="px-3 py-2 font-medium">今日到期</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tagStats.map((stat) => (
                <tr key={stat.tag}>
                  <td className="px-3 py-2">
                    <Badge tone="accent">{stat.tag}</Badge>
                  </td>
                  <td className="px-3 py-2 app-muted">
                    {stat.knowledgePoints > 0 ? (
                      <AppLink href={`/knowledge?tag=${encodeURIComponent(stat.tag)}`}>
                        {stat.knowledgePoints}
                      </AppLink>
                    ) : (
                      0
                    )}
                  </td>
                  <td className="px-3 py-2 app-muted">
                    {stat.questions > 0 ? (
                      <AppLink href={`/questions?tag=${encodeURIComponent(stat.tag)}`}>
                        {stat.questions}
                      </AppLink>
                    ) : (
                      0
                    )}
                  </td>
                  <td className="px-3 py-2 app-muted">
                    {stat.flashcards > 0 ? (
                      <AppLink href={`/flashcards?tag=${encodeURIComponent(stat.tag)}`}>
                        {stat.flashcards}
                      </AppLink>
                    ) : (
                      0
                    )}
                  </td>
                  <td className="px-3 py-2 app-muted">{stat.mastered}</td>
                  <td className="px-3 py-2 app-muted">{stat.dueToday}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="app-reveal mt-6 grid gap-4 lg:grid-cols-2">
        <section
          className="app-card app-card-pad app-card-hover"
          aria-labelledby="overview-trend-heading"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="overview-trend-heading" className="app-subheading-sm">
                最近 7 天趋势
              </h2>
              <p className="mt-1 text-meta app-subtle">按作答记录与复习项的最后复习时间统计。</p>
            </div>
            <div className="flex items-center gap-3 text-meta app-muted">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-3 rounded-sm bg-brand" aria-hidden />
                作答
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-3 rounded-sm bg-accent" aria-hidden />
                复习
              </span>
            </div>
          </div>

          <div className="mt-4">
            <TrendChart data={trend} />
          </div>
        </section>

        <section
          className="app-card app-card-pad app-card-hover"
          aria-labelledby="overview-forecast-heading"
        >
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="overview-forecast-heading" className="app-subheading-sm">
                未来 7 天到期预测
              </h2>
              <p className="mt-1 text-meta app-subtle">按到期日统计，已掌握的错题不计入。</p>
            </div>
            <div className="flex items-center gap-3 text-meta app-muted">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-3 rounded-sm bg-accent" aria-hidden />
                闪卡
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-3 rounded-sm bg-warning" aria-hidden />
                题
              </span>
            </div>
          </div>

          <ul className="mt-4 space-y-3">
            {forecast.map((day) => (
              <li key={day.date} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3">
                <span className="text-meta app-muted">{day.label}</span>
                <div className="h-2 overflow-hidden rounded-full bg-track">
                  <div className="flex h-full">
                    <div
                      className="bg-accent"
                      style={{ width: `${(day.flashcard / maxForecast) * 100}%` }}
                    />
                    <div
                      className="bg-warning"
                      style={{ width: `${(day.question / maxForecast) * 100}%` }}
                    />
                  </div>
                </div>
                <span className="text-meta app-subtle">
                  {day.total} 项（闪卡 {day.flashcard} · 题 {day.question}）
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section
        className="mt-6 app-card app-card-pad app-reveal"
        aria-labelledby="overview-review-log-heading"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="overview-review-log-heading" className="app-subheading-sm">
              复习评分（最近 {rangeDays} 天）
            </h2>
            <p className="mt-1 text-meta app-subtle">
              按每次评分流水统计；模糊/记得/简单视为记住。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[
              { value: '7', label: '7 天' },
              { value: '30', label: '30 天' },
            ].map((option) => (
              <AppLink
                key={option.value}
                href={`/overview?range=${option.value}`}
                className={`app-btn control-sm border ${
                  String(rangeDays) === option.value
                    ? 'border-brand bg-brand text-brand-contrast'
                    : 'app-btn-secondary'
                }`}
              >
                {option.label}
              </AppLink>
            ))}
            <form
              method="get"
              action="/api/export/review-logs"
              className="flex flex-wrap items-center gap-2"
            >
              <input type="hidden" name="days" value={String(rangeDays)} />
              <select
                name="documentId"
                defaultValue=""
                aria-label="按资料导出评分日志"
                className="control-sm rounded-control border border-line-strong bg-surface px-2 text-ink"
              >
                <option value="">全部资料</option>
                {reviewLogDocuments.map((document) => (
                  <option key={document.id} value={document.id}>
                    {document.filename}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="app-btn app-btn-secondary control-sm"
              >
                导出 CSV
              </button>
            </form>
            <span className="app-badge border-line bg-canvas text-muted">
              共 {reviewLogs.total} 次评分 · 保持率{' '}
              {reviewLogs.retention === null ? '—' : `${reviewLogs.retention}%`}
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: '忘记', value: reviewLogs.days.reduce((sum, day) => sum + day.distribution.forget, 0), className: 'text-danger' },
            { label: '模糊', value: reviewLogs.days.reduce((sum, day) => sum + day.distribution.fuzzy, 0), className: 'app-muted' },
            { label: '记得', value: reviewLogs.days.reduce((sum, day) => sum + day.distribution.remember, 0), className: 'text-success' },
            { label: '简单', value: reviewLogs.days.reduce((sum, day) => sum + day.distribution.easy, 0), className: 'text-accent' },
          ].map((item) => (
            <div key={item.label} className="rounded-control border border-line bg-canvas px-3 py-2">
              <p className="text-meta app-subtle">{item.label}</p>
              <p className={`mt-1 text-title font-semibold ${item.className}`}>{item.value}</p>
            </div>
          ))}
        </div>

        {reviewLogs.total === 0 ? (
          <p className="mt-4 rounded-control border border-dashed border-line-strong px-3 py-6 text-center text-body app-subtle">
            最近 7 天还没有评分记录；完成复习评分后这里会显示分布与保持率。
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {reviewLogs.days.map((day) => (
              <li key={day.date} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3">
                <span className="text-meta app-muted">{day.label}</span>
                <div className="h-2 overflow-hidden rounded-full bg-track">
                  <div className="flex h-full">
                    <div className="bg-danger" style={{ width: `${(day.distribution.forget / maxLog) * 100}%` }} />
                    <div className="bg-subtle" style={{ width: `${(day.distribution.fuzzy / maxLog) * 100}%` }} />
                    <div className="bg-success" style={{ width: `${(day.distribution.remember / maxLog) * 100}%` }} />
                    <div className="bg-accent" style={{ width: `${(day.distribution.easy / maxLog) * 100}%` }} />
                  </div>
                </div>
                <span className="text-meta app-subtle">
                  {day.total} 次{day.retention === null ? '' : ` · ${day.retention}%`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className="mt-6 app-card app-card-pad app-reveal"
        aria-labelledby="overview-heatmap-heading"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="overview-heatmap-heading" className="app-subheading-sm">
              学习热力图
            </h2>
            <p className="mt-1 text-meta app-subtle">
              近 12 个月按天聚合；1 次复习 / 1 题作答 / 1 场考试各计 1，颜色越深学习量越大。悬停格子查看当天明细。
            </p>
          </div>
        </div>
        <div className="mt-4">
          <LearningHeatmap data={overview.heatmap} />
        </div>
      </section>
    </main>
  );
}
