'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/badge';
import {
  EXAM_STATUS_LABELS,
  formatExamDuration,
  formatExamScore,
  type ExamCandidate,
  type ExamSummary,
} from '@/lib/exam/types';
import { QUESTION_TYPE_LABELS } from '@/lib/questions/types';

type DocumentOption = {
  id: number;
  filename: string;
  groupAlias: string | null;
};

type Props = {
  exams: ExamSummary[];
  candidates: ExamCandidate[];
  documents: DocumentOption[];
};

const DURATION_OPTIONS = [
  { value: '0', label: '不限时' },
  { value: '60', label: '1 分钟' },
  { value: '300', label: '5 分钟' },
  { value: '600', label: '10 分钟' },
  { value: '900', label: '15 分钟' },
  { value: '1800', label: '30 分钟' },
  { value: '2700', label: '45 分钟' },
  { value: '3600', label: '60 分钟' },
  { value: '5400', label: '90 分钟' },
  { value: '7200', label: '120 分钟' },
];

const STATUS_TONE = {
  draft: 'neutral',
  ongoing: 'accent',
  finished: 'success',
} as const;

const STATUS_ACTION = {
  draft: '去考试',
  ongoing: '继续作答',
  finished: '回看整卷',
} as const;

const STATUS_STRIPE = {
  draft: 'border-l-line-strong',
  ongoing: 'border-l-accent/60',
  finished: 'border-l-success/60',
} as const;

function documentLabel(document: DocumentOption): string {
  return document.groupAlias?.trim() || document.filename;
}

export function ExamsView({ exams, candidates, documents }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(exams.length === 0);
  const [mode, setMode] = useState<'manual' | 'ai'>('manual');
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState('all');
  const [duration, setDuration] = useState('0');
  const [count, setCount] = useState('5');
  const [selected, setSelected] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scopeId = scope === 'all' ? null : Number(scope);

  const scopedCandidates = useMemo(
    () => (scopeId === null ? candidates : candidates.filter((item) => item.documentId === scopeId)),
    [candidates, scopeId],
  );

  const grouped = useMemo(() => {
    const map = new Map<number, { filename: string; items: ExamCandidate[] }>();
    for (const item of scopedCandidates) {
      const group = map.get(item.documentId);
      if (group) {
        group.items.push(item);
      } else {
        map.set(item.documentId, { filename: item.filename, items: [item] });
      }
    }
    return [...map.entries()].map(([documentId, value]) => ({ documentId, ...value }));
  }, [scopedCandidates]);

  const documentsWithCandidates = useMemo(() => {
    const ids = new Set(candidates.map((item) => item.documentId));
    return documents.filter((document) => ids.has(document.id));
  }, [candidates, documents]);

  function handleScopeChange(value: string) {
    setScope(value);
    setSelected([]);
    setError(null);
  }

  function toggleItem(id: number) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  async function handleCreate() {
    setError(null);

    const titleValue = title.trim();
    const durationSeconds = duration === '0' ? null : Number(duration);

    if (mode === 'manual') {
      if (selected.length === 0) {
        setError('请至少选择一道题。');
        return;
      }
    } else {
      const parsed = Number(count);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
        setError('AI 组卷题数需在 1–50 之间。');
        return;
      }
      if (candidates.length === 0) {
        setError('题库里还没有已发布题目，请先去题库发布习题。');
        return;
      }
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/exams', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          mode === 'manual'
            ? {
                mode: 'manual',
                title: titleValue || undefined,
                scopeDocumentId: scopeId,
                durationSeconds,
                questionIds: selected,
              }
            : {
                mode: 'ai',
                title: titleValue || undefined,
                scopeDocumentId: scopeId,
                durationSeconds,
                count: Number(count),
              },
        ),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; examId?: number; notice?: string | null; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.examId) {
        setError(data?.error ?? `创建失败（HTTP ${response.status}）。`);
        return;
      }

      const target = `/exams/${data.examId}${data.notice ? `?notice=${encodeURIComponent(data.notice)}` : ''}`;
      router.push(target);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-6 space-y-6">
      <section className="app-card app-card-pad" aria-labelledby="exam-create-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="exam-create-heading" className="app-subheading">
              新建考试
            </h2>
            <p className="mt-1 text-meta app-subtle">
              仅从已发布的习题组卷；考试作答不会计入错题本，也不影响复习调度。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="app-btn app-btn-secondary control-md"
            aria-expanded={open}
          >
            {open ? '收起' : '展开组卷'}
          </button>
        </div>

        {open ? (
          <div className="mt-4 space-y-4">
            {candidates.length === 0 ? (
              <div className="rounded-control border border-dashed border-line-strong bg-canvas px-4 py-6 text-center">
                <p className="text-body font-medium text-ink">还没有可用于组卷的已发布习题</p>
                <p className="mt-1 text-body app-subtle">先去题库生成并发布习题，再回来组卷。</p>
                <AppLink href="/questions" className="mt-3 inline-flex text-body">
                  前往题库
                </AppLink>
              </div>
            ) : (
              <>
                <div className="grid gap-3 md:grid-cols-3">
                  <label className="block">
                    <span className="text-meta app-subtle">考试标题（可选）</span>
                    <input
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      maxLength={80}
                      placeholder="留空自动命名"
                      className="control-md mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 text-body text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="text-meta app-subtle">题目范围</span>
                    <select
                      value={scope}
                      onChange={(event) => handleScopeChange(event.target.value)}
                      className="control-md mt-1 block w-full rounded-control border border-line-strong bg-surface px-2 text-body text-ink"
                    >
                      <option value="all">全部资料（{candidates.length} 题）</option>
                      {documentsWithCandidates.map((document) => (
                        <option key={document.id} value={String(document.id)}>
                          {documentLabel(document)}（
                          {candidates.filter((item) => item.documentId === document.id).length} 题）
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-meta app-subtle">考试计时</span>
                    <select
                      value={duration}
                      onChange={(event) => setDuration(event.target.value)}
                      className="control-md mt-1 block w-full rounded-control border border-line-strong bg-surface px-2 text-body text-ink"
                    >
                      {DURATION_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div role="tablist" aria-label="组卷方式" className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'manual'}
                    onClick={() => setMode('manual')}
                    className={`app-btn control-sm border ${
                      mode === 'manual' ? 'border-brand bg-brand text-brand-contrast' : 'app-btn-secondary'
                    }`}
                  >
                    手动挑选
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'ai'}
                    onClick={() => setMode('ai')}
                    className={`app-btn control-sm border ${
                      mode === 'ai' ? 'border-brand bg-brand text-brand-contrast' : 'app-btn-secondary'
                    }`}
                  >
                    AI 组卷
                  </button>
                </div>

                {mode === 'manual' ? (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-meta app-subtle">
                        已选 {selected.length} 题 / 范围内 {scopedCandidates.length} 题
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setSelected(scopedCandidates.map((item) => item.id))}
                          className="app-btn app-btn-secondary control-sm"
                        >
                          全选本范围
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelected([])}
                          className="app-btn app-btn-secondary control-sm"
                        >
                          清空
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 max-h-96 space-y-3 overflow-y-auto rounded-control border border-line bg-canvas p-3">
                      {grouped.length === 0 ? (
                        <p className="py-6 text-center text-body app-subtle">该范围内没有已发布题目。</p>
                      ) : (
                        grouped.map((group) => (
                          <div key={group.documentId}>
                            <p className="text-meta font-medium text-ink">{group.filename}</p>
                            <ul className="mt-1 space-y-1">
                              {group.items.map((item) => (
                                <li key={item.id}>
                                  <label className="flex cursor-pointer items-start gap-2 rounded-control px-2 py-1.5 text-body text-ink hover:bg-surface">
                                    <input
                                      type="checkbox"
                                      checked={selected.includes(item.id)}
                                      onChange={() => toggleItem(item.id)}
                                      className="mt-1"
                                    />
                                    <span className="min-w-0">
                                      <Badge tone="accent">{QUESTION_TYPE_LABELS[item.type]}</Badge>{' '}
                                      <span className="align-middle">{item.stem}</span>
                                      <span className="ml-2 text-meta app-subtle">{item.location}</span>
                                    </span>
                                  </label>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-control border border-line bg-canvas p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-body text-ink">
                        题数
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={count}
                          onChange={(event) => setCount(event.target.value)}
                          className="control-sm w-20 rounded-control border border-line-strong bg-surface px-2 text-body text-ink"
                        />
                      </label>
                      <span className="text-meta app-subtle">
                        范围内共 {scopedCandidates.length} 道已发布题目
                      </span>
                    </div>
                    <p className="mt-2 text-meta app-subtle">
                      由模型从范围内挑选题目（仅发送题干等派生文本）；数量不足或调用失败时自动改为随机抽题，并在下一页提示。
                    </p>
                  </div>
                )}

                <div aria-live="polite" className="space-y-2 empty:space-y-0">
                  {error ? (
                    <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
                      {error}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCreate()}
                    className="app-btn app-btn-primary control-lg"
                  >
                    {submitting
                      ? mode === 'ai'
                        ? '正在组卷…'
                        : '创建中…'
                      : mode === 'manual'
                        ? `创建考试（${selected.length} 题）`
                        : 'AI 组卷并创建'}
                  </button>
                  <span className="text-meta app-subtle">
                    计时 {formatExamDuration(duration === '0' ? null : Number(duration))}
                  </span>
                </div>
              </>
            )}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="exam-history-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="exam-history-heading" className="app-subheading">
            考试记录
          </h2>
          <span className="text-meta app-subtle">共 {exams.length} 场</span>
        </div>

        {exams.length === 0 ? (
          <div className="mt-3 rounded-card border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
            <p className="text-body font-medium text-ink">还没有考试记录</p>
            <p className="mt-1 text-body app-subtle">展开上方组卷表单，创建第一场考试。</p>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {exams.map((exam) => (
              <li
                key={exam.id}
                className={`app-card app-card-pad border-l-[3px] ${STATUS_STRIPE[exam.status]}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-body font-semibold text-ink">{exam.title}</h3>
                      <Badge tone={STATUS_TONE[exam.status]}>{EXAM_STATUS_LABELS[exam.status]}</Badge>
                      {exam.status === 'finished' && exam.pendingCount > 0 ? (
                        <Badge tone="warning">待评 {exam.pendingCount}</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-meta app-subtle">
                      {exam.scopeFilename ?? '全部资料'} · {exam.questionCount} 题 ·{' '}
                      {formatExamDuration(exam.durationSeconds)} ·{' '}
                      {new Date(exam.createdAt).toLocaleString('zh-CN', { hour12: false })}
                    </p>
                    {exam.status === 'finished' ? (
                      <p className="mt-1 text-meta app-subtle">
                        客观题自动判分 {formatExamScore(exam.autoScore)} 分
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {exam.status === 'finished' ? (
                      <div className="rounded-control border border-line bg-canvas px-3 py-1.5 text-center">
                        <p className="text-[10px] font-medium tracking-wide app-subtle uppercase">
                          得分
                        </p>
                        <p className="mt-0.5 text-title font-bold tabular-nums text-ink">
                          {formatExamScore(exam.finalScore)}
                          <span className="ml-0.5 text-meta font-normal app-subtle">
                            /{exam.questionCount}
                          </span>
                        </p>
                      </div>
                    ) : null}
                    <AppLink href={`/exams/${exam.id}`} className="app-btn app-btn-secondary control-md">
                      {STATUS_ACTION[exam.status]}
                    </AppLink>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
