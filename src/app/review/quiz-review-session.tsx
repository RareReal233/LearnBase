'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AiExplanationButton } from '@/components/ai-explanation';
import { AskAiButton } from '@/components/ask-ai';
import { Badge, type BadgeTone } from '@/components/badge';
import { LatexText } from '@/components/latex-text';
import { QuestionHints } from '@/components/question-hints';
import { WRONG_AUTO_REMOVE_STREAK } from '@/lib/practice/constants';
import {
  formatAnswer,
  QUESTION_TYPE_LABELS,
  type QuestionAnswer,
} from '@/lib/questions/types';
import type { QuizReviewDocument, QuizReviewQuestion } from '@/lib/review/quiz';

type Props = {
  documents: QuizReviewDocument[];
  /** 从答疑记录「跳回原题」：带入该题直接进入作答阶段。 */
  initialQuestionId?: number;
};

type Phase = 'setup' | 'loading' | 'active' | 'finished';

type GradedBy = 'auto' | 'self' | 'ai';

type QuizResult = {
  correct: boolean;
  gradedBy: GradedBy;
  correctAnswer: QuestionAnswer;
  explanation: string | null;
  location: string;
  wrongAnswerRemoved: boolean;
  alreadyProcessed: boolean;
};

type WrongEntry = {
  question: QuizReviewQuestion;
  userAnswer: unknown;
};

type SubjectiveVerdict = 'mastered' | 'partial' | 'not_mastered';

type AiJudgement = {
  verdict: SubjectiveVerdict;
  verdictLabel: string;
  gaps: string;
  correction: string;
  mappingNote: string;
  initialGrade: 2 | 3 | 4 | 5;
  overriddenGrade?: 2 | 3 | 4 | 5;
  overriddenLabel?: string;
};

type SubmitResponse = {
  ok?: boolean;
  correct?: boolean;
  gradedBy?: GradedBy;
  correctAnswer?: QuestionAnswer;
  explanation?: string | null;
  location?: string;
  wrongAnswerRemoved?: boolean;
  alreadyProcessed?: boolean;
  attemptId?: number | null;
  grade?: 2 | 3 | 4 | 5;
  error?: string;
};

type OverrideResponse = {
  ok?: boolean;
  correct?: boolean;
  grade?: 2 | 3 | 4 | 5;
  gradedBy?: string;
  wrongAnswerRemoved?: boolean;
  alreadyProcessed?: boolean;
  error?: string;
};

type SubjectiveGradeResponse = {
  ok?: boolean;
  verdict?: SubjectiveVerdict;
  verdictLabel?: string;
  gaps?: unknown;
  correction?: unknown;
  cached?: boolean;
  mappedGrade?: number;
  mappedCorrect?: boolean;
  mappingNote?: string;
  error?: string;
};

type SessionResponse = {
  ok?: boolean;
  questions?: QuizReviewQuestion[];
  error?: string;
};

type SelfGrade = 2 | 3 | 4 | 5;

const SELF_GRADES: Array<{ value: SelfGrade; label: string; hint: string; className: string }> = [
  { value: 2, label: '忘了', hint: '计入错题', className: 'border-danger-line text-danger hover:bg-danger-surface' },
  { value: 3, label: '模糊', hint: '计入错题', className: 'border-warning-line text-warning hover:bg-warning-surface' },
  { value: 4, label: '记得', hint: '计入答对', className: 'border-success-line text-success hover:bg-success-surface' },
  { value: 5, label: '轻松', hint: '计入答对', className: 'border-success bg-success text-white hover:bg-success-hover' },
];

const SELF_GRADE_LABELS: Record<SelfGrade, string> = {
  2: '忘了',
  3: '模糊',
  4: '记得',
  5: '轻松',
};

const VERDICT_TONES: Record<SubjectiveVerdict, BadgeTone> = {
  mastered: 'success',
  partial: 'warning',
  not_mastered: 'danger',
};

const VERDICT_DEFAULT_LABELS: Record<SubjectiveVerdict, string> = {
  mastered: '掌握',
  partial: '部分掌握',
  not_mastered: '未掌握',
};

const VERDICT_DEFAULT_MAPPING: Record<SubjectiveVerdict, string> = {
  mastered: '掌握：按答对处理（对应四档「轻松」）',
  partial: '部分掌握：按答对处理（对应四档「记得」）',
  not_mastered: '未掌握：按没答对处理，进入错题本（对应四档「忘记」）',
};

function defaultMappedGrade(verdict: SubjectiveVerdict): SelfGrade {
  if (verdict === 'mastered') return 5;
  if (verdict === 'partial') return 4;
  return 2;
}

function isSelfGrade(value: unknown): value is SelfGrade {
  return value === 2 || value === 3 || value === 4 || value === 5;
}

function isSubjectiveVerdict(value: unknown): value is SubjectiveVerdict {
  return value === 'mastered' || value === 'partial' || value === 'not_mastered';
}

/** AI 返回的 gaps / correction 可能是字符串或字符串数组，统一转成可展示文本。 */
function toDisplayText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== null && item !== undefined && item !== '')
      .map((item) => (typeof item === 'string' ? `· ${item.trim()}` : `· ${JSON.stringify(item)}`))
      .join('\n');
  }
  if (value && typeof value === 'object') return JSON.stringify(value);
  return '';
}

function formatUserAnswer(question: QuizReviewQuestion, answer: unknown): string {
  if (answer === null || answer === undefined || answer === '') return '（未作答）';
  return formatAnswer({
    type: question.type,
    options: question.options,
    answer: answer as QuestionAnswer,
  });
}

export function QuizReviewSession({ documents, initialQuestionId }: Props) {
  const [scope, setScope] = useState('all');
  const [phase, setPhase] = useState<Phase>(initialQuestionId ? 'loading' : 'setup');
  const [questions, setQuestions] = useState<QuizReviewQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [single, setSingle] = useState<number | null>(null);
  const [multiple, setMultiple] = useState<number[]>([]);
  const [bool, setBool] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState<QuizResult | null>(null);
  const [submittedAnswer, setSubmittedAnswer] = useState<unknown>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answeredIds, setAnsweredIds] = useState<number[]>([]);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongEntries, setWrongEntries] = useState<WrongEntry[]>([]);
  const [wrongBusy, setWrongBusy] = useState(false);
  const [wrongMessage, setWrongMessage] = useState<string | null>(null);
  const [hintCount, setHintCount] = useState(0);
  const [attemptId, setAttemptId] = useState<number | null>(null);
  const [aiJudgement, setAiJudgement] = useState<AiJudgement | null>(null);
  const [aiFallback, setAiFallback] = useState<string | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const attemptRef = useRef<{ questionId: number; key: string } | null>(null);

  const question = questions[index];
  const isManual = question?.type === 'short_answer' || question?.type === 'calculation';
  const totalQuestions = questions.length;
  const totalDocQuestions = documents.reduce((sum, item) => sum + item.questionCount, 0);

  function resetQuestionState() {
    setSingle(null);
    setMultiple([]);
    setBool(null);
    setText('');
    setResult(null);
    setSubmittedAnswer(null);
    setStep(0);
    setError(null);
    setHintCount(0);
    setAttemptId(null);
    setAiJudgement(null);
    setAiFallback(null);
    setOverrideOpen(false);
    setBusyLabel(null);
    attemptRef.current = null;
  }

  // 从答疑记录跳回原题：带入该题直接进入作答阶段；失败则回退到范围选择。
  useEffect(() => {
    if (!initialQuestionId) return;
    let cancelled = false;

    async function loadInitial() {
      setPhase('loading');
      setError(null);
      try {
        const response = await fetch(`/api/review/quiz?questionId=${initialQuestionId}`);
        const data = (await response.json().catch(() => null)) as SessionResponse | null;
        if (cancelled) return;
        if (!response.ok || !data?.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
          setError(data?.error ?? '找不到这道题（可能已删除或未发布），请重新选择范围开始复习。');
          setPhase('setup');
          return;
        }
        // 只保留目标题：兼容后端返回单题或返回包含该题的列表两种情况。
        const target = data.questions.find((item) => item.id === initialQuestionId);
        if (!target) {
          setError('找不到这道题（可能已删除或未发布），请重新选择范围开始复习。');
          setPhase('setup');
          return;
        }
        setQuestions([target]);
        setIndex(0);
        setAnsweredIds([]);
        setCorrectCount(0);
        setWrongEntries([]);
        resetQuestionState();
        setPhase('active');
      } catch {
        if (cancelled) return;
        setError('请求失败，请确认本地服务仍在运行。');
        setPhase('setup');
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
    // 仅在初始带入题目变化时加载一次；resetQuestionState 为稳定 setter 组合，无需列为依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestionId]);

  async function startSession() {
    setPhase('loading');
    setError(null);
    setWrongMessage(null);
    try {
      const query = scope === 'all' ? '' : `?documentId=${encodeURIComponent(scope)}`;
      const response = await fetch(`/api/review/quiz${query}`);
      const data = (await response.json().catch(() => null)) as SessionResponse | null;
      if (!response.ok || !data?.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        setError(data?.error ?? '当前范围内还没有可用于提问式复习的已发布习题。');
        setPhase('setup');
        return;
      }
      setQuestions(data.questions);
      setIndex(0);
      setAnsweredIds([]);
      setCorrectCount(0);
      setWrongEntries([]);
      resetQuestionState();
      setPhase('active');
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
      setPhase('setup');
    }
  }

  async function postAnswer(payload: {
    answer?: unknown;
    selfGrade?: SelfGrade;
    gradedBy?: 'ai';
  }): Promise<boolean> {
    if (!question) return false;
    setBusy(true);
    setError(null);
    if (!attemptRef.current || attemptRef.current.questionId !== question.id) {
      attemptRef.current = { questionId: question.id, key: crypto.randomUUID() };
    }
    try {
      const response = await fetch('/api/review/quiz', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          questionId: question.id,
          idempotencyKey: attemptRef.current.key,
          hintCount,
          ...payload,
        }),
      });
      const data = (await response.json().catch(() => null)) as SubmitResponse | null;
      if (!response.ok || !data?.ok || typeof data.correct !== 'boolean') {
        setError(data?.error ?? `提交失败（HTTP ${response.status}）。`);
        return false;
      }
      attemptRef.current = null;
      setSubmittedAnswer(payload.answer ?? null);
      setAttemptId(typeof data.attemptId === 'number' ? data.attemptId : null);
      setResult({
        correct: data.correct,
        gradedBy: data.gradedBy === 'self' ? 'self' : data.gradedBy === 'ai' ? 'ai' : 'auto',
        correctAnswer: (data.correctAnswer ?? '') as QuestionAnswer,
        explanation: data.explanation ?? null,
        location: data.location ?? question.location,
        wrongAnswerRemoved: Boolean(data.wrongAnswerRemoved),
        alreadyProcessed: Boolean(data.alreadyProcessed),
      });
      setStep(0);
      if (!answeredIds.includes(question.id)) {
        setAnsweredIds((current) => [...current, question.id]);
        if (data.correct) {
          setCorrectCount((current) => current + 1);
        } else {
          setWrongEntries((current) =>
            current.some((entry) => entry.question.id === question.id)
              ? current
              : [...current, { question, userAnswer: payload.answer ?? null }],
          );
        }
      }
      return true;
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
      return false;
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  }

  function submitObjective() {
    if (!question) return;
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
    const answer =
      question.type === 'single_choice'
        ? single
        : question.type === 'multiple_choice'
          ? multiple
          : question.type === 'true_false'
            ? bool
            : text.trim();
    void postAnswer({ answer });
  }

  /**
   * 简答 / 计算题：先由 AI 判答（掌握 / 部分掌握 / 未掌握），再映射为四档分数写入复习记录；
   * AI 不可用时回退到四档自评（显示参考答案 + 解析 + 四个按钮）。
   */
  async function submitManual() {
    if (!question || busy) return;
    const answerText = text.trim();
    if (!answerText) {
      setError('请先写下你的答案，再提交给 AI 判答。');
      return;
    }
    setError(null);
    setAiFallback(null);
    setOverrideOpen(false);
    setBusy(true);
    setBusyLabel('AI 正在判答…');

    let judgement: AiJudgement | null = null;
    try {
      const response = await fetch(`/api/questions/${question.id}/subjective-grade`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ answer: answerText }),
      });
      const data = (await response.json().catch(() => null)) as SubjectiveGradeResponse | null;
      if (!response.ok || !data?.ok || !isSubjectiveVerdict(data.verdict)) {
        setAiFallback(data?.error ?? `AI 判答失败（HTTP ${response.status}）`);
        return;
      }
      const verdict = data.verdict;
      const mappedGrade = isSelfGrade(data.mappedGrade)
        ? data.mappedGrade
        : defaultMappedGrade(verdict);
      judgement = {
        verdict,
        verdictLabel:
          typeof data.verdictLabel === 'string' && data.verdictLabel.trim()
            ? data.verdictLabel.trim()
            : VERDICT_DEFAULT_LABELS[verdict],
        gaps: toDisplayText(data.gaps),
        correction: toDisplayText(data.correction),
        mappingNote:
          typeof data.mappingNote === 'string' && data.mappingNote.trim()
            ? data.mappingNote.trim()
            : VERDICT_DEFAULT_MAPPING[verdict],
        initialGrade: mappedGrade,
      };
    } catch {
      setAiFallback('请求失败，请确认本地服务仍在运行');
      return;
    } finally {
      if (!judgement) {
        setBusy(false);
        setBusyLabel(null);
      }
    }

    if (!judgement) return;
    setAiJudgement(judgement);
    setBusyLabel('正在记录判答结果…');
    const ok = await postAnswer({
      answer: answerText,
      selfGrade: judgement.initialGrade,
      gradedBy: 'ai',
    });
    if (!ok) {
      setAiJudgement(null);
    }
  }

  async function overrideGrade(grade: SelfGrade) {
    if (!question || !result || busy) return;
    if (attemptId === null) {
      setError('缺少作答记录编号，暂时无法改判，请刷新页面后重试。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/review/quiz/override', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ attemptId, questionId: question.id, grade }),
      });
      const data = (await response.json().catch(() => null)) as OverrideResponse | null;
      if (!response.ok || !data?.ok || typeof data.correct !== 'boolean') {
        setError(data?.error ?? `改判失败（HTTP ${response.status}）。`);
        return;
      }
      const previousCorrect = result.correct;
      const nextCorrect = data.correct;
      const nextGrade = isSelfGrade(data.grade) ? data.grade : grade;

      setResult({
        ...result,
        correct: nextCorrect,
        gradedBy: 'self',
        wrongAnswerRemoved: Boolean(data.wrongAnswerRemoved),
      });
      setAiJudgement((current) =>
        current
          ? {
              ...current,
              overriddenGrade: nextGrade,
              overriddenLabel: `${SELF_GRADE_LABELS[nextGrade]}（${
                nextCorrect ? '按答对处理' : '计入错题'
              }）`,
            }
          : current,
      );

      // 仅当对错发生变化时修正小结统计，避免重复改判导致计数错乱。
      if (previousCorrect !== nextCorrect) {
        setCorrectCount((current) => Math.max(0, current + (nextCorrect ? 1 : -1)));
        setWrongEntries((current) => {
          if (nextCorrect) {
            return current.filter((entry) => entry.question.id !== question.id);
          }
          if (current.some((entry) => entry.question.id === question.id)) return current;
          return [...current, { question, userAnswer: submittedAnswer }];
        });
      }
      setOverrideOpen(false);
    } catch {
      setError('请求失败，请确认本地服务仍在运行。');
    } finally {
      setBusy(false);
    }
  }

  function goNext() {
    if (index + 1 >= totalQuestions) {
      setPhase('finished');
      return;
    }
    setIndex((current) => current + 1);
    resetQuestionState();
  }

  async function addWrongToBook() {
    if (wrongEntries.length === 0) return;
    setWrongBusy(true);
    setWrongMessage(null);
    try {
      const response = await fetch('/api/review/quiz/wrong', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionIds: wrongEntries.map((entry) => entry.question.id) }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; added?: number; existing?: number; error?: string }
        | null;
      if (!response.ok || !data?.ok) {
        setWrongMessage(data?.error ?? `加入错题本失败（HTTP ${response.status}）。`);
        return;
      }
      setWrongMessage(
        `已确保 ${wrongEntries.length} 道错题在错题本中：新增 ${data.added ?? 0} 道，原已在错题本 ${data.existing ?? 0} 道。`,
      );
    } catch {
      setWrongMessage('请求失败，请确认本地服务仍在运行。');
    } finally {
      setWrongBusy(false);
    }
  }

  if (phase === 'setup' || phase === 'loading') {
    return (
      <section className="mt-4 app-card app-card-pad" aria-labelledby="quiz-review-setup-heading">
        <h2 id="quiz-review-setup-heading" className="app-subheading">
          提问式复习
        </h2>
        <p className="mt-2 text-body app-muted">
          逐题作答 → 立即判分 → 当场查看对错与解析。错题本中的错题优先（按最近答错排序），不足 10 题时从已发布题库随机补齐。
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <label className="block">
            <span className="text-body font-medium text-ink">复习范围</span>
            <select
              value={scope}
              onChange={(event) => setScope(event.target.value)}
              disabled={phase === 'loading'}
              className="control-lg mt-2 block w-full rounded-control border border-line-strong bg-surface px-3 text-ink"
            >
              <option value="all">全部资料（{totalDocQuestions} 道已发布习题）</option>
              {documents.map((document) => (
                <option key={document.id} value={String(document.id)}>
                  {document.name}（{document.questionCount} 题）
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void startSession()}
            disabled={phase === 'loading' || documents.length === 0}
            className="app-btn app-btn-primary control-lg"
          >
            {phase === 'loading' ? '正在准备题目…' : '开始提问式复习'}
          </button>
        </div>
        <p className="mt-3 text-meta app-subtle">
          本轮作答会写入复习记录（作答历史 + SM-2 复习调度与评分流水）；答错的题按现有规则进入错题本。简答 / 计算题由 AI 判答（掌握 / 部分掌握 / 未掌握 → 映射为答对或计入错题），未配置模型或判答失败时自动回退四档自评（忘了 / 模糊计入错题，记得 / 轻松计入答对）；客观题仍自动判分。
        </p>
        {documents.length === 0 ? (
          <p className="mt-3 rounded-control border border-dashed border-line-strong px-3 py-3 text-body app-subtle">
            还没有已发布的习题，请先到题库生成并发布习题。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
            {error}
          </p>
        ) : null}
      </section>
    );
  }

  if (phase === 'finished') {
    const generatedMessage = wrongMessage?.startsWith('已确保');
    return (
      <section className="mt-4 app-card app-card-pad" aria-labelledby="quiz-review-summary-heading">
        <h2 id="quiz-review-summary-heading" className="app-subheading">
          本轮小结
        </h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <p className="text-meta app-subtle">答对</p>
            <p className="mt-1 text-title font-semibold text-ink">
              {correctCount} / {totalQuestions}
            </p>
          </div>
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <p className="text-meta app-subtle">正确率</p>
            <p className="mt-1 text-title font-semibold text-ink">
              {totalQuestions === 0 ? 0 : Math.round((correctCount / totalQuestions) * 100)}%
            </p>
          </div>
          <div className="rounded-control border border-line bg-canvas px-3 py-2">
            <p className="text-meta app-subtle">错题</p>
            <p className="mt-1 text-title font-semibold text-danger">{wrongEntries.length} 题</p>
          </div>
        </div>

        {wrongEntries.length === 0 ? (
          <p className="mt-4 rounded-control border border-success-line bg-success-surface px-3 py-3 text-body text-success">
            全部答对，本轮没有错题。
          </p>
        ) : (
          <>
            <h3 className="mt-4 text-section font-semibold text-ink">错题清单</h3>
            <ul className="mt-2 space-y-2">
              {wrongEntries.map((entry) => (
                <li key={entry.question.id} className="rounded-control border border-line border-l-[3px] border-l-danger/50 bg-canvas px-3 py-2 text-body">
                  <p className="font-medium text-ink">
                    <LatexText text={entry.question.stem} />
                  </p>
                  <p className="mt-1 text-meta app-muted">
                    你的答案：{formatUserAnswer(entry.question, entry.userAnswer)}
                  </p>
                  <p className="mt-0.5 text-meta app-muted">
                    正确答案：
                    {formatAnswer({
                      type: entry.question.type,
                      options: entry.question.options,
                      answer: entry.question.answer,
                    })}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void addWrongToBook()}
                disabled={wrongBusy}
                className="app-btn app-btn-primary control-md"
              >
                {wrongBusy ? '正在加入错题本…' : `一键把错题加入错题本（${wrongEntries.length}）`}
              </button>
              <Link href="/wrong-answers" className="app-link text-body">
                查看错题本
              </Link>
            </div>
            {wrongMessage ? (
              <p
                role={generatedMessage ? 'status' : 'alert'}
                className={`mt-2 rounded-control border px-3 py-2 text-body ${
                  generatedMessage
                    ? 'border-success-line bg-success-surface text-success'
                    : 'border-danger-line bg-danger-surface text-danger'
                }`}
              >
                {wrongMessage}
              </p>
            ) : (
              <p className="mt-2 text-meta app-subtle">
                答错的题已按现有规则自动进入错题本；上面的按钮可再次确认补齐。
              </p>
            )}
          </>
        )}

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void startSession()}
            className="app-btn app-btn-primary control-lg"
          >
            再来一组
          </button>
          <button
            type="button"
            onClick={() => {
              setPhase('setup');
              setError(null);
            }}
            className="app-btn app-btn-secondary control-lg"
          >
            更换范围
          </button>
        </div>
      </section>
    );
  }

  if (!question) return null;

  return (
    <section className="mt-4 app-card app-card-pad" aria-labelledby="quiz-review-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">
            第 {index + 1} / {totalQuestions} 题
          </Badge>
          <Badge tone="neutral">{QUESTION_TYPE_LABELS[question.type]}</Badge>
          <Badge tone={question.source === 'wrong' ? 'danger' : 'neutral'}>
            {question.source === 'wrong' ? `错题 · 错 ${Math.max(1, question.wrongCount)} 次` : '题库'}
          </Badge>
        </div>
        <span className="text-meta app-subtle">
          {question.filename} · {question.location}
        </span>
      </div>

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

      {!result ? (
        <>
          <div className="mt-4 space-y-2">
            {question.type === 'single_choice' && question.options
              ? question.options.map((option, optionIndex) => (
                  <label
                    key={optionIndex}
                    className="flex min-h-11 cursor-pointer items-start gap-2 rounded-control border border-line px-3 py-2 text-body text-ink transition-colors hover:bg-canvas active:bg-surface"
                  >
                    <input
                      type="radio"
                      name={`quiz-review-${question.id}`}
                      checked={single === optionIndex}
                      onChange={() => setSingle(optionIndex)}
                      disabled={busy}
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
                      disabled={busy}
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
                      name={`quiz-review-${question.id}`}
                      checked={bool === item.value}
                      onChange={() => setBool(item.value)}
                      disabled={busy}
                    />
                    {item.label}
                  </label>
                ))
              : null}

            {question.type === 'fill_blank' ? (
              <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                disabled={busy}
                placeholder="填写答案，多个空用「；」分隔"
                className="block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
              />
            ) : null}

            {isManual ? (
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={4}
                disabled={busy}
                placeholder="写下你的答案，提交后由 AI 判答（不可用时回退四档自评）"
                className="block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink"
              />
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
              {error}
            </p>
          ) : null}

          {isManual ? (
            aiFallback ? (
              <>
                <p
                  role="alert"
                  className="mt-4 rounded-control border border-warning-line bg-warning-surface px-3 py-2 text-body text-warning"
                >
                  {`AI 判答不可用：${aiFallback}。已回退到四档自评，请对照参考答案自行选择。`}
                </p>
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
                <p className="mt-3 text-meta app-subtle">
                  请根据参考答案自评：忘了 / 模糊计入错题，记得 / 轻松计入答对。
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SELF_GRADES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      disabled={busy}
                      onClick={() => void postAnswer({ answer: text.trim(), selfGrade: option.value })}
                      className={`app-btn flex-col rounded-control border px-3 py-2 text-meta ${option.className}`}
                    >
                      <span className="font-medium">{option.label}</span>
                      <span className="mt-0.5 text-[11px] opacity-80">{option.hint}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void submitManual()}
                    className="app-btn app-btn-secondary control-sm"
                  >
                    {busy ? (busyLabel ?? 'AI 正在判答…') : '重试 AI 判答'}
                  </button>
                </div>
              </>
            ) : (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submitManual()}
                  className="app-btn app-btn-primary control-lg"
                >
                  {busy ? (busyLabel ?? 'AI 正在判答…') : '提交答案，由 AI 判答'}
                </button>
                <span className="text-meta app-subtle">
                  AI 会给出掌握 / 部分掌握 / 未掌握判定并自动计入对错，可事后改判
                </span>
              </div>
            )
          ) : (
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={submitObjective}
                className="app-btn app-btn-primary control-lg"
              >
                {busy ? '提交中…' : '提交答案'}
              </button>
            </div>
          )}
        </>
      ) : result && aiJudgement ? (
        <div
          className={`mt-4 rounded-control border px-4 py-3 text-body ${
            result.correct
              ? 'border-success-line bg-success-surface'
              : 'border-danger-line bg-danger-surface'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={VERDICT_TONES[aiJudgement.verdict]}>
              {`AI 判定：${aiJudgement.verdictLabel}`}
            </Badge>
            {aiJudgement.overriddenGrade !== undefined ? (
              <Badge tone={result.correct ? 'success' : 'warning'}>
                {`已改判为：${aiJudgement.overriddenLabel}`}
              </Badge>
            ) : null}
            <span className="text-meta app-subtle">
              {aiJudgement.overriddenGrade !== undefined ? '以手动改判为准' : '可手动改判'}
            </span>
          </div>
          <p className="mt-2 text-ink">
            <span className="font-medium">映射说明：</span>
            {aiJudgement.mappingNote}
          </p>
          {aiJudgement.overriddenGrade !== undefined ? (
            <p className="mt-1 text-meta app-subtle">
              {`AI 原始判定为「${aiJudgement.verdictLabel}」，最终结果以手动改判为准。`}
            </p>
          ) : null}
          {result.wrongAnswerRemoved && result.correct ? (
            <p className="mt-1 font-medium text-success">
              已连续答对 {WRONG_AUTO_REMOVE_STREAK} 次，本题已自动移出错题本。
            </p>
          ) : null}

          {aiJudgement.gaps ? (
            <div className="mt-3 rounded-control border border-line bg-surface px-3 py-2">
              <p className="text-meta font-semibold text-ink">漏了什么 / 错在哪</p>
              <p className="mt-1 whitespace-pre-wrap text-ink">
                <LatexText text={aiJudgement.gaps} />
              </p>
            </div>
          ) : null}
          {aiJudgement.correction ? (
            <div className="mt-2 rounded-control border border-accent-line bg-accent-surface px-3 py-2">
              <p className="text-meta font-semibold text-accent">纠正讲解</p>
              <p className="mt-1 whitespace-pre-wrap text-ink">
                <LatexText text={aiJudgement.correction} />
              </p>
            </div>
          ) : null}

          <p className="mt-3 text-ink">
            <span className="font-medium">你的答案：</span>
            <LatexText text={formatUserAnswer(question, submittedAnswer)} />
          </p>
          <p className="mt-1 text-ink">
            <span className="font-medium">正确答案：</span>
            <LatexText
              text={formatAnswer({
                type: question.type,
                options: question.options,
                answer: result.correctAnswer,
              })}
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
              userAnswer={submittedAnswer}
              source="quiz"
            />
            <AskAiButton questionId={question.id} userAnswer={submittedAnswer} source="quiz" />
          </div>

          {attemptId !== null ? (
            overrideOpen ? (
              <div className="mt-3 rounded-control border border-line bg-surface px-3 py-2">
                <p className="text-meta app-subtle">
                  选择你认为更准确的档位，改判后以手动改判为准：
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SELF_GRADES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      disabled={busy}
                      onClick={() => void overrideGrade(option.value)}
                      className={`app-btn flex-col rounded-control border px-3 py-2 text-meta ${option.className}`}
                    >
                      <span className="font-medium">{option.label}</span>
                      <span className="mt-0.5 text-[11px] opacity-80">{option.hint}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setOverrideOpen(false)}
                  disabled={busy}
                  className="app-btn app-btn-secondary control-sm mt-2"
                >
                  取消改判
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setOverrideOpen(true)}
                disabled={busy}
                className="app-btn app-btn-secondary control-sm mt-3"
              >
                {aiJudgement.overriddenGrade !== undefined ? '重新改判' : '改判'}
              </button>
            )
          ) : null}

          <div>
            <button type="button" onClick={goNext} className="app-btn app-btn-primary control-md mt-3">
              {index + 1 >= totalQuestions ? '查看小结' : '下一题'}
            </button>
          </div>
        </div>
      ) : result.correct ? (
        <div className="mt-4 rounded-control border border-success-line bg-success-surface px-4 py-3 text-body text-success">
          <p className="font-medium">
            回答正确{result.gradedBy === 'self' ? '（自评）' : ''}
          </p>
          {result.wrongAnswerRemoved ? (
            <p className="mt-1 font-medium">
              已连续答对 {WRONG_AUTO_REMOVE_STREAK} 次，本题已自动移出错题本。
            </p>
          ) : null}
          <p className="mt-1 text-ink">
            <span className="font-medium">正确答案：</span>
            <LatexText
              text={formatAnswer({
                type: question.type,
                options: question.options,
                answer: result.correctAnswer,
              })}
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
              userAnswer={submittedAnswer}
              source="quiz"
            />
            <AskAiButton questionId={question.id} userAnswer={submittedAnswer} source="quiz" />
          </div>
          <button type="button" onClick={goNext} className="app-btn app-btn-primary control-md mt-3">
            {index + 1 >= totalQuestions ? '查看小结' : '下一题'}
          </button>
        </div>
      ) : result.gradedBy === 'auto' ? (
        <div className="mt-4 space-y-2 rounded-control border border-danger-line bg-danger-surface px-4 py-3 text-body">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-danger">
              {step === 0 ? '答错了' : step === 1 ? '正确答案' : '解析'}
            </p>
            <span className="text-meta app-subtle">分步查看 · 第 {step + 1} / 3 步</span>
          </div>
          {step === 0 ? (
            <>
              <p className="text-danger">
                别急着看答案：先回到题干的关键条件，再想想相关概念或公式，看看自己的思路漏了哪一步。
              </p>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="app-btn app-btn-secondary control-sm"
              >
                查看正确答案
              </button>
            </>
          ) : null}
          {step >= 1 ? (
            <p className="text-ink">
              <span className="font-medium">正确答案：</span>
              <LatexText
                text={formatAnswer({
                  type: question.type,
                  options: question.options,
                  answer: result.correctAnswer,
                })}
              />
            </p>
          ) : null}
          {step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="app-btn app-btn-secondary control-sm"
            >
              查看解析
            </button>
          ) : null}
          {step >= 2 ? (
            <>
              <p className="text-ink">
                <span className="font-medium">解析：</span>
                {result.explanation ? <LatexText text={result.explanation} /> : '暂无解析。'}
              </p>
              <div className="flex flex-wrap items-start gap-2">
                <AiExplanationButton
                  questionId={question.id}
                  userAnswer={submittedAnswer}
                  source="quiz"
                />
                <AskAiButton questionId={question.id} userAnswer={submittedAnswer} source="quiz" />
              </div>
              <button type="button" onClick={goNext} className="app-btn app-btn-primary control-md">
                {index + 1 >= totalQuestions ? '查看小结' : '下一题'}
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
              text={formatAnswer({
                type: question.type,
                options: question.options,
                answer: result.correctAnswer,
              })}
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
              userAnswer={submittedAnswer}
              source="quiz"
            />
            <AskAiButton questionId={question.id} userAnswer={submittedAnswer} source="quiz" />
          </div>
          <button type="button" onClick={goNext} className="app-btn app-btn-primary control-md mt-3">
            {index + 1 >= totalQuestions ? '查看小结' : '下一题'}
          </button>
        </div>
      )}

      {result && error ? (
        <p role="alert" className="mt-3 rounded-control border border-danger-line bg-danger-surface px-3 py-2 text-body text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}
