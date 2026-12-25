'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AiExplanationButton } from '@/components/ai-explanation';
import { AskAiButton } from '@/components/ask-ai';
import { Badge } from '@/components/badge';
import { HotkeyHint } from '@/components/hotkey-hint';
import { LatexText } from '@/components/latex-text';
import { QuestionHints } from '@/components/question-hints';
import { useHotkeys } from '@/lib/hooks/use-hotkeys';
import { WRONG_AUTO_REMOVE_STREAK } from '@/lib/practice/constants';
import {
  buildPracticeHistoryEntry,
  prependPracticeHistory,
  type PracticeHistoryEntry,
} from '@/lib/practice/history';
import { formatAnswer, QUESTION_TYPE_LABELS } from '@/lib/questions/types';
import type { QuestionAnswer, QuestionType } from '@/lib/questions/types';

type PracticeQuestion = {
  id: number;
  documentId?: number;
  filename?: string;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  kpTitle: string;
};

type PracticeOrder = 'random' | 'original';

type Props = {
  documentId?: number;
  questions: PracticeQuestion[];
  /** 传入后启用练习会话：顺序选择、localStorage 断点续练、跳过已作答题。 */
  sessionKey?: string;
  enableShuffle?: boolean;
  /** 进入页面即自动开始（用于文档刷题），刷新后直接恢复到断点。 */
  autoStart?: boolean;
  defaultOrder?: PracticeOrder;
  backHref?: string;
  backLabel?: string;
  sessionTitle?: string;
  sessionDescription?: string;
  originalOrderLabel?: string;
  completedPrimaryHref?: string;
  completedPrimaryLabel?: string;
  /** 从答疑记录「跳回原题」：进入时直接定位到该题开始练习（仅初始挂载生效一次）。 */
  focusQuestionId?: number;
};

type AttemptResult = {
  correct: boolean;
  gradedBy: 'auto' | 'self';
  correctAnswer: QuestionAnswer;
  explanation: string | null;
  location: string;
  wrongAnswerRemoved: boolean;
};

type AttemptResponse = AttemptResult & {
  ok?: boolean;
  error?: string;
  alreadyProcessed?: boolean;
};

type SessionSnapshot = {
  ids: number[];
  index: number;
  answered: number;
  correct: number;
  finished: boolean;
  order: PracticeOrder;
  answeredIds?: number[];
  updatedAt: string;
};

function shuffleQuestions(items: PracticeQuestion[]): PracticeQuestion[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

export function PracticeRunner({
  documentId,
  questions,
  sessionKey,
  enableShuffle = true,
  autoStart = false,
  defaultOrder = 'random',
  backHref,
  backLabel,
  sessionTitle = '错题重练',
  sessionDescription,
  originalOrderLabel = '按错题顺序',
  completedPrimaryHref = '/wrong-answers',
  completedPrimaryLabel = '查看错题本',
  focusQuestionId,
}: Props) {
  const [index, setIndex] = useState(0);
  const [single, setSingle] = useState<number | null>(null);
  const [multiple, setMultiple] = useState<number[]>([]);
  const [bool, setBool] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [lastAnswer, setLastAnswer] = useState<unknown>(null);
  const [revealStep, setRevealStep] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [orderedQuestions, setOrderedQuestions] = useState(questions);
  const [sessionReady, setSessionReady] = useState(!sessionKey);
  const [stage, setStage] = useState<'idle' | 'resumable' | 'active' | 'finished'>('idle');
  const [order, setOrder] = useState<PracticeOrder>('random');
  const [history, setHistory] = useState<PracticeHistoryEntry[]>([]);
  const [answeredIds, setAnsweredIds] = useState<number[]>([]);
  const [hintCount, setHintCount] = useState(0);
  const focusAppliedRef = useRef(false);
  const attemptRef = useRef<{ questionId: number; key: string } | null>(null);
  const hotkeyRef = useRef<((event: KeyboardEvent, context: { editable: boolean }) => void) | null>(
    null,
  );

  useHotkeys(
    (event, context) => hotkeyRef.current?.(event, context),
    { enabled: !finished && (sessionKey ? stage === 'active' : true) },
  );

  useEffect(() => {
    if (!sessionKey) return;

    try {
      const rawHistory = window.localStorage.getItem(`${sessionKey}:history`);
      if (rawHistory) {
        try {
          const parsedHistory = JSON.parse(rawHistory) as PracticeHistoryEntry[];
          if (Array.isArray(parsedHistory)) setHistory(parsedHistory.slice(0, 5));
        } catch {
          // 历史记录损坏时忽略。
        }
      }

      const raw = window.localStorage.getItem(sessionKey);

      // 从答疑记录「跳回原题」：仅初始挂载生效一次，优先于断点续练，直接定位到该题开始练习。
      if (!focusAppliedRef.current && typeof focusQuestionId === 'number') {
        focusAppliedRef.current = true;
        const focusIndex = questions.findIndex((item) => item.id === focusQuestionId);
        if (focusIndex >= 0) {
          const base = [...questions];
          setOrderedQuestions(base);
          setOrder('original');
          setIndex(focusIndex);
          setAnswered(0);
          setCorrectCount(0);
          setAnsweredIds([]);
          setFinished(false);
          setStage('active');
          resetForNext();
          try {
            window.localStorage.setItem(
              sessionKey,
              JSON.stringify({
                ids: base.map((item) => item.id),
                index: focusIndex,
                answered: 0,
                correct: 0,
                finished: false,
                order: 'original',
                answeredIds: [],
                updatedAt: new Date().toISOString(),
              } satisfies SessionSnapshot),
            );
          } catch {
            // 忽略写入失败，本次练习仍可继续。
          }
          return;
        }
      }

      if (!raw) {
        // 文档刷题进入即开始：写入初始快照，刷新后从断点恢复。
        if (autoStart) {
          const base =
            defaultOrder === 'random' && enableShuffle
              ? shuffleQuestions(questions)
              : [...questions];
          setOrderedQuestions(base);
          setOrder(defaultOrder);
          setIndex(0);
          setAnswered(0);
          setCorrectCount(0);
          setAnsweredIds([]);
          setFinished(false);
          setStage('active');
          try {
            window.localStorage.setItem(
              sessionKey,
              JSON.stringify({
                ids: base.map((item) => item.id),
                index: 0,
                answered: 0,
                correct: 0,
                finished: false,
                order: defaultOrder,
                answeredIds: [],
                updatedAt: new Date().toISOString(),
              } satisfies SessionSnapshot),
            );
          } catch {
            // 忽略写入失败，本次练习仍可继续。
          }
        }
        return;
      }

      const snapshot = JSON.parse(raw) as SessionSnapshot;
      if (!snapshot || !Array.isArray(snapshot.ids)) return;

      const byId = new Map(questions.map((item) => [item.id, item]));
      const ordered = snapshot.ids
        .map((id) => byId.get(id))
        .filter((item): item is PracticeQuestion => Boolean(item));

      if (ordered.length === 0) {
        window.localStorage.removeItem(sessionKey);
        return;
      }

      const savedIndex = Number.isInteger(snapshot.index) ? snapshot.index : 0;
      const loadedAnsweredIds = Array.isArray(snapshot.answeredIds)
        ? snapshot.answeredIds.filter((id): id is number => Number.isInteger(id))
        : [];

      // 跳过已落库作答的题，避免刷新后重复计作答。
      let resumeIndex = Math.min(Math.max(savedIndex, 0), ordered.length - 1);
      while (resumeIndex < ordered.length && loadedAnsweredIds.includes(ordered[resumeIndex].id)) {
        resumeIndex += 1;
      }
      const isFinished = Boolean(snapshot.finished) || resumeIndex >= ordered.length;

      setOrderedQuestions(ordered);
      setOrder(snapshot.order === 'original' ? 'original' : 'random');
      setIndex(isFinished ? Math.max(0, ordered.length - 1) : resumeIndex);
      setAnswered(Number.isFinite(snapshot.answered) ? snapshot.answered : 0);
      setCorrectCount(Number.isFinite(snapshot.correct) ? snapshot.correct : 0);
      setAnsweredIds(loadedAnsweredIds);
      setFinished(isFinished);
      setStage(isFinished ? 'finished' : autoStart ? 'active' : 'resumable');
    } catch {
      // 快照损坏时按无会话处理。
    } finally {
      setSessionReady(true);
    }
  }, [sessionKey, questions, autoStart, defaultOrder, enableShuffle, focusQuestionId]);

  function persistSession(next: {
    ids: number[];
    index: number;
    answered: number;
    correct: number;
    finished: boolean;
    order: PracticeOrder;
    answeredIds: number[];
  }) {
    if (!sessionKey) return;
    try {
      window.localStorage.setItem(
        sessionKey,
        JSON.stringify({ ...next, updatedAt: new Date().toISOString() } satisfies SessionSnapshot),
      );
    } catch {
      // 忽略写入失败，本次练习仍可继续。
    }
  }

  function startSession(selectedOrder: PracticeOrder) {
    const base =
      selectedOrder === 'random' && enableShuffle ? shuffleQuestions(questions) : [...questions];

    setOrderedQuestions(base);
    setOrder(selectedOrder);
    setIndex(0);
    setAnswered(0);
    setCorrectCount(0);
    setAnsweredIds([]);
    setFinished(false);
    setStage('active');
    resetForNext();
    persistSession({
      ids: base.map((item) => item.id),
      index: 0,
      answered: 0,
      correct: 0,
      finished: false,
      order: selectedOrder,
      answeredIds: [],
    });
  }

  function restartSession() {
    if (sessionKey) {
      try {
        window.localStorage.removeItem(sessionKey);
      } catch {
        // 忽略删除失败
      }
    }
    startSession(order);
  }

  const resolvedBackHref = backHref ?? (documentId ? `/documents/${documentId}` : '/wrong-answers');
  const resolvedBackLabel = backLabel ?? (documentId ? '返回文档' : '返回错题本');

  if (questions.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
        <p className="text-body font-medium text-ink">
          {sessionKey ? '错题本里还没有可重练的题' : '还没有已发布的习题'}
        </p>
        <p className="mt-1 text-body app-subtle">
          {sessionKey ? '先去刷题，答错的题会自动进入错题本。' : '回到文档页生成习题并发布后再来刷题。'}
        </p>
        <Link
          href={resolvedBackHref}
          className="app-btn app-btn-secondary control-md mt-4"
        >
          {resolvedBackLabel}
        </Link>
      </div>
    );
  }

  const question = orderedQuestions[index];
  const isManual = question.type === 'short_answer' || question.type === 'calculation';

  function resetForNext() {
    setSingle(null);
    setMultiple([]);
    setBool(null);
    setText('');
    setResult(null);
    setLastAnswer(null);
    setRevealStep(0);
    setRevealed(false);
    setError(null);
    setHintCount(0);
    attemptRef.current = null;
  }

  function buildAnswer(): unknown {
    if (question.type === 'single_choice') return single;
    if (question.type === 'multiple_choice') return multiple;
    if (question.type === 'true_false') return bool;
    return text.trim();
  }

  async function submit(payload: { answer?: unknown; selfCorrect?: boolean }) {
    setSubmitting(true);
    setError(null);

    if (!attemptRef.current || attemptRef.current.questionId !== question.id) {
      attemptRef.current = { questionId: question.id, key: crypto.randomUUID() };
    }
    const idempotencyKey = attemptRef.current.key;

    try {
      const response = await fetch('/api/attempts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId: question.id, idempotencyKey, hintCount, ...payload }),
      });
      const data = (await response.json().catch(() => null)) as AttemptResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `提交失败（HTTP ${response.status}）。`);
        return;
      }

      attemptRef.current = null;
      setLastAnswer(payload.answer ?? null);
      setRevealStep(0);
      setResult({
        correct: data.correct,
        gradedBy: data.gradedBy,
        correctAnswer: data.correctAnswer,
        explanation: data.explanation,
        location: data.location,
        wrongAnswerRemoved: Boolean(data.wrongAnswerRemoved),
      });

      // 同一题只计一次；重放同一幂等键时不会重复累加。
      const alreadyCounted = answeredIds.includes(question.id);
      const nextAnswered = alreadyCounted ? answered : answered + 1;
      const nextCorrect = alreadyCounted
        ? correctCount
        : correctCount + (data.correct ? 1 : 0);
      const nextAnsweredIds = alreadyCounted ? answeredIds : [...answeredIds, question.id];

      setAnswered(nextAnswered);
      setCorrectCount(nextCorrect);
      setAnsweredIds(nextAnsweredIds);
      persistSession({
        ids: orderedQuestions.map((item) => item.id),
        index,
        answered: nextAnswered,
        correct: nextCorrect,
        finished: false,
        order,
        answeredIds: nextAnsweredIds,
      });
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setSubmitting(false);
    }
  }

  function handleAutoSubmit() {
    if (question.type === 'single_choice' && single === null) {
      setError('请先选择一个选项。');
      return;
    }
    if (question.type === 'multiple_choice' && multiple.length === 0) {
      setError('请至少选择一个选项。');
      return;
    }
    if (question.type === 'true_false' && bool === null) {
      setError('请选择“正确”或“错误”。');
      return;
    }
    if (question.type === 'fill_blank' && !text.trim()) {
      setError('请填写答案。');
      return;
    }
    void submit({ answer: buildAnswer() });
  }

  function goNext() {
    const ids = orderedQuestions.map((item) => item.id);

    if (index + 1 >= orderedQuestions.length) {
      setFinished(true);
      setStage('finished');
      persistSession({
        ids,
        index: orderedQuestions.length,
        answered,
        correct: correctCount,
        finished: true,
        order,
        answeredIds,
      });

      if (sessionKey) {
        const entry = buildPracticeHistoryEntry({
          total: orderedQuestions.length,
          answered,
          correct: correctCount,
        });
        const nextHistory = prependPracticeHistory(history, entry);
        setHistory(nextHistory);
        try {
          window.localStorage.setItem(`${sessionKey}:history`, JSON.stringify(nextHistory));
        } catch {
          // 忽略写入失败
        }
      }
      return;
    }

    const nextIndex = index + 1;
    setIndex(nextIndex);
    persistSession({
      ids,
      index: nextIndex,
      answered,
      correct: correctCount,
      finished: false,
      order,
      answeredIds,
    });
    resetForNext();
  }

  if (sessionKey) {
    if (!sessionReady) {
      return (
        <div
          className="app-card app-card-pad"
          role="status"
          aria-live="polite"
          aria-label="正在读取练习进度"
        >
          <div className="h-4 w-40 animate-pulse rounded bg-track" />
          <div className="mt-4 space-y-2">
            <div className="h-10 animate-pulse rounded-control bg-track" />
            <div className="h-10 animate-pulse rounded-control bg-track" />
            <div className="h-10 animate-pulse rounded-control bg-track" />
          </div>
          <span className="sr-only">正在读取练习进度…</span>
        </div>
      );
    }

    if (stage === 'idle' || stage === 'resumable') {
      return (
        <section className="app-card app-card-pad" aria-labelledby="wrong-practice-heading">
          <h2 id="wrong-practice-heading" className="app-subheading">
            {sessionTitle}
          </h2>
          <p className="mt-2 text-body app-muted">
            {sessionDescription ??
              `共 ${questions.length} 道错题；练习进度会自动保存，可随时中断后继续。`}
          </p>

          {stage === 'resumable' ? (
            <>
              <p className="mt-3 rounded-control border border-accent-line bg-accent-surface px-3 py-2 text-body text-accent">
                上次练到第 {Math.min(index + 1, orderedQuestions.length)} / {orderedQuestions.length}{' '}
                题，继续练习不会重复已作答题。
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setStage('active');
                    resetForNext();
                  }}
                  className="app-btn app-btn-primary control-lg"
                >
                  继续练习
                </button>
                <button
                  type="button"
                  onClick={restartSession}
                  className="app-btn app-btn-secondary control-lg"
                >
                  重新开始
                </button>
              </div>
            </>
          ) : (
            <>
              {enableShuffle ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-meta app-subtle">顺序</span>
                  <button
                    type="button"
                    aria-pressed={order === 'random'}
                    onClick={() => setOrder('random')}
                    className={`app-btn control-sm border ${
                      order === 'random'
                        ? 'border-brand bg-brand text-brand-contrast'
                        : 'app-btn-secondary'
                    }`}
                  >
                    随机顺序
                  </button>
                  <button
                    type="button"
                    aria-pressed={order === 'original'}
                    onClick={() => setOrder('original')}
                    className={`app-btn control-sm border ${
                      order === 'original'
                        ? 'border-brand bg-brand text-brand-contrast'
                        : 'app-btn-secondary'
                    }`}
                  >
                    {originalOrderLabel}
                  </button>
                </div>
              ) : null}
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => startSession(order)}
                  className="app-btn app-btn-primary control-lg"
                >
                  开始练习
                </button>
              </div>
            </>
          )}

          {history.length > 0 ? (
            <div className="mt-4 rounded-control border border-line bg-canvas px-3 py-2">
              <p className="text-meta font-medium text-ink">最近完成</p>
              <ul className="mt-1 space-y-1 text-meta app-muted">
                {history.slice(0, 3).map((entry) => (
                  <li key={entry.finishedAt}>
                    {new Date(entry.finishedAt).toLocaleString('zh-CN')} · {entry.total} 题 · 答对{' '}
                    {entry.correct} · {entry.accuracy}%
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      );
    }
  }

  if (finished) {
    return (
      <div className="app-card app-card-pad text-center">
        <h2 className="app-subheading">本轮完成</h2>
        <p className="mt-2 text-body app-muted">
          共作答 {answered} 题，答对 {correctCount} 题，正确率{' '}
          {answered === 0 ? 0 : Math.round((correctCount / answered) * 100)}%。
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link
            href={completedPrimaryHref}
            className="app-btn app-btn-primary control-lg"
          >
            {completedPrimaryLabel}
          </Link>
          {sessionKey ? (
            <button
              type="button"
              onClick={restartSession}
              className="app-btn app-btn-secondary control-lg"
            >
              再练一轮
            </button>
          ) : (
            <Link
              href={resolvedBackHref}
              className="app-btn app-btn-secondary control-lg"
            >
              {resolvedBackLabel}
            </Link>
          )}
        </div>
      </div>
    );
  }

  hotkeyRef.current = (event, { editable }) => {
    if (event.repeat) return;

    if (result) {
      if (event.key === 'Enter') {
        event.preventDefault();
        const needsStepwise = !result.correct && result.gradedBy === 'auto';
        if (needsStepwise && revealStep < 2) {
          setRevealStep((step) => step + 1);
          return;
        }
        goNext();
      }
      return;
    }

    const key = event.key.toLowerCase();
    let optionIndex = -1;
    if (/^[1-4]$/.test(key)) optionIndex = Number(key) - 1;
    else if ('qwer'.includes(key) && key.length === 1) optionIndex = 'qwer'.indexOf(key);

    if (optionIndex >= 0 && !editable) {
      const count = question.type === 'true_false' ? 2 : question.options?.length ?? 0;
      if (optionIndex < count) {
        event.preventDefault();
        if (question.type === 'single_choice') {
          setSingle(optionIndex);
        } else if (question.type === 'multiple_choice') {
          setMultiple((current) =>
            current.includes(optionIndex)
              ? current.filter((value) => value !== optionIndex)
              : [...current, optionIndex].sort((left, right) => left - right),
          );
        } else if (question.type === 'true_false') {
          setBool(optionIndex === 0);
        }
        return;
      }
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (isManual) {
        if (!revealed) setRevealed(true);
        return;
      }
      handleAutoSubmit();
    }
  };

  return (
    <section className="app-card app-card-pad" aria-labelledby="practice-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="practice-heading" className="text-body font-semibold text-ink">
          第 {index + 1}/{orderedQuestions.length} 题
        </h2>
        <div className="flex items-center gap-2">
          <Badge tone="accent">{QUESTION_TYPE_LABELS[question.type]}</Badge>
          <Badge tone="neutral">
            {question.filename ? `${question.filename} · ${question.location}` : question.location}
          </Badge>
        </div>
      </div>

      <HotkeyHint
        className="mt-3"
        summary="1-4 / QWER 选择 · Enter 提交或下一题 · ? 查看全部"
        items={[
          { keys: ['1', '2', '3', '4'], label: '选择选项（多选题为切换）' },
          { keys: ['Q', 'W', 'E', 'R'], label: '同上，字母键选择' },
          { keys: ['Enter'], label: '提交答案 / 进入下一题' },
          { keys: ['?'], label: '展开或收起快捷键表' },
        ]}
      />

      <p className="mt-4 text-base leading-7 font-medium text-ink">
        <LatexText text={question.stem} />
      </p>

      {!result ? (
        <div className="mt-3">
          <QuestionHints
            key={question.id}
            questionId={question.id}
            onHintCountChange={setHintCount}
          />
        </div>
      ) : null}

      <div className="mt-4 space-y-2">
        {question.type === 'single_choice' && question.options
          ? question.options.map((option, optionIndex) => (
              <label
                key={optionIndex}
                className="flex min-h-11 cursor-pointer items-start gap-2 rounded-control border border-line px-3 py-2 text-body text-ink transition-colors hover:bg-canvas active:bg-surface"
              >
                <input
                  type="radio"
                  name={`question-${question.id}`}
                  checked={single === optionIndex}
                  onChange={() => setSingle(optionIndex)}
                  disabled={Boolean(result)}
                  className="mt-1"
                />
                <span>
                  {String.fromCharCode(65 + optionIndex)}. <LatexText text={option} />
                </span>
              </label>
            ))
          : null}

        {question.type === 'multiple_choice' && question.options
          ? question.options.map((option, optionIndex) => (
              <label
                key={optionIndex}
                className="flex min-h-11 cursor-pointer items-start gap-2 rounded-control border border-line px-3 py-2 text-body text-ink transition-colors hover:bg-canvas active:bg-surface"
              >
                <input
                  type="checkbox"
                  checked={multiple.includes(optionIndex)}
                  onChange={(event) =>
                    setMultiple((current) =>
                      event.target.checked
                        ? [...current, optionIndex].sort((a, b) => a - b)
                        : current.filter((value) => value !== optionIndex),
                    )
                  }
                  disabled={Boolean(result)}
                  className="mt-1"
                />
                <span>
                  {String.fromCharCode(65 + optionIndex)}. <LatexText text={option} />
                </span>
              </label>
            ))
          : null}

        {question.type === 'true_false'
          ? [
              { value: true, label: '正确' },
              { value: false, label: '错误' },
            ].map((item) => (
              <label
                key={String(item.value)}
                className="flex cursor-pointer items-center gap-2 rounded-control border border-line px-3 py-2 text-body text-ink hover:bg-canvas"
              >
                <input
                  type="radio"
                  name={`question-${question.id}`}
                  checked={bool === item.value}
                  onChange={() => setBool(item.value)}
                  disabled={Boolean(result)}
                />
                {item.label}
              </label>
            ))
          : null}

        {question.type === 'fill_blank' ? (
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={Boolean(result)}
            placeholder="填写答案，多个空用「；」分隔"
            className="block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
          />
        ) : null}

        {isManual ? (
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={4}
            disabled={Boolean(result)}
            placeholder="写下你的答案，提交后对照参考答案自评"
            className="block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
          />
        ) : null}
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {!result ? (
        <div className="mt-4 flex flex-wrap gap-3">
          {isManual ? (
            revealed ? (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submit({ answer: text.trim(), selfCorrect: true })}
                  className="app-btn app-btn-success control-lg"
                >
                  我答对了
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submit({ answer: text.trim(), selfCorrect: false })}
                  className="app-btn app-btn-danger control-lg"
                >
                  我答错了
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="app-btn app-btn-primary control-lg"
              >
                查看参考答案
              </button>
            )
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleAutoSubmit}
              className="app-btn app-btn-primary control-lg"
            >
              {submitting ? '提交中…' : '提交答案'}
            </button>
          )}
        </div>
      ) : null}

      {isManual && revealed && !result ? (
        <div className="mt-4 rounded-control border border-line bg-canvas px-4 py-3 text-body app-muted">
          <p>
            <span className="font-medium text-ink">参考答案：</span>
            <LatexText text={formatAnswer(question)} />
          </p>
          {question.explanation ? (
            <p className="mt-1">
              解析：<LatexText text={question.explanation} />
            </p>
          ) : null}
        </div>
      ) : null}

      {result ? (
        result.correct ? (
          <div className="mt-4 rounded-control border border-success-line bg-success-surface px-4 py-3 text-body text-success">
            <p className="font-medium">
              回答正确{result.gradedBy === 'self' ? '（自评）' : ''}
            </p>
            {result.wrongAnswerRemoved ? (
              <p className="mt-1 font-medium">
                已连续答对 {WRONG_AUTO_REMOVE_STREAK} 次，本题已自动移出错题本。
              </p>
            ) : null}
            <AskAiButton
              className="mt-2 text-ink"
              questionId={question.id}
              userAnswer={lastAnswer}
              source="practice"
            />
            <button
              type="button"
              onClick={goNext}
              className="app-btn app-btn-primary control-md mt-3"
            >
              {index + 1 >= orderedQuestions.length ? '完成本轮' : '下一题'}
            </button>
          </div>
        ) : result.gradedBy === 'auto' ? (
          <div className="mt-4 space-y-2 rounded-control border border-danger-line bg-danger-surface px-4 py-3 text-body">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-danger">
                {revealStep === 0 ? '答错了' : revealStep === 1 ? '正确答案' : '解析'}
              </p>
              <span className="text-meta app-subtle">分步查看 · 第 {revealStep + 1} / 3 步</span>
            </div>
            {revealStep === 0 ? (
              <>
                <p className="text-danger">
                  别急着看答案：先回到题干的关键条件，再想想相关概念或公式，看看自己的思路漏了哪一步。
                </p>
                <button
                  type="button"
                  onClick={() => setRevealStep(1)}
                  className="app-btn app-btn-secondary control-sm"
                >
                  查看正确答案
                </button>
              </>
            ) : null}
            {revealStep >= 1 ? (
              <p className="text-ink">
                <span className="font-medium">正确答案：</span>
                <LatexText
                  text={formatAnswer({ type: question.type, options: question.options, answer: result.correctAnswer })}
                />
              </p>
            ) : null}
            {revealStep === 1 ? (
              <button
                type="button"
                onClick={() => setRevealStep(2)}
                className="app-btn app-btn-secondary control-sm"
              >
                查看解析
              </button>
            ) : null}
            {revealStep >= 2 ? (
              <>
                <p className="text-ink">
                  <span className="font-medium">解析：</span>
                  {result.explanation ? <LatexText text={result.explanation} /> : '暂无解析。'}
                </p>
                <div className="flex flex-wrap items-start gap-2">
                  <AiExplanationButton
                    questionId={question.id}
                    userAnswer={lastAnswer}
                    source="practice"
                  />
                  <AskAiButton
                    questionId={question.id}
                    userAnswer={lastAnswer}
                    source="practice"
                  />
                </div>
                <button
                  type="button"
                  onClick={goNext}
                  className="app-btn app-btn-primary control-md"
                >
                  {index + 1 >= orderedQuestions.length ? '完成本轮' : '下一题'}
                </button>
              </>
            ) : null}
          </div>
        ) : (
          <div className="mt-4 rounded-control border border-danger-line bg-danger-surface px-4 py-3 text-body">
            <p className="font-medium text-danger">回答错误（自评）</p>
            <p className="mt-1 text-ink">
              <span className="font-medium">正确答案：</span>
              <LatexText
                text={formatAnswer({ type: question.type, options: question.options, answer: result.correctAnswer })}
              />
            </p>
            {result.explanation ? (
              <p className="mt-1 text-ink">
                <span className="font-medium">解析：</span>
                <LatexText text={result.explanation} />
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-start gap-2">
              <AiExplanationButton
                questionId={question.id}
                userAnswer={lastAnswer}
                source="practice"
              />
              <AskAiButton questionId={question.id} userAnswer={lastAnswer} source="practice" />
            </div>
            <button
              type="button"
              onClick={goNext}
              className="app-btn app-btn-primary control-md mt-3"
            >
              {index + 1 >= orderedQuestions.length ? '完成本轮' : '下一题'}
            </button>
          </div>
        )
      ) : null}
    </section>
  );
}
