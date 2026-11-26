'use client';

import Link from 'next/link';
import { useState } from 'react';
import { LatexText } from '@/components/latex-text';
import { formatAnswer, QUESTION_TYPE_LABELS } from '@/lib/questions/types';
import type { QuestionAnswer, QuestionType } from '@/lib/questions/types';

type PracticeQuestion = {
  id: number;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  answer: QuestionAnswer;
  explanation: string | null;
  location: string;
  kpTitle: string;
};

type Props = {
  documentId: number;
  questions: PracticeQuestion[];
};

type AttemptResult = {
  correct: boolean;
  gradedBy: 'auto' | 'self';
  correctAnswer: QuestionAnswer;
  explanation: string | null;
  location: string;
};

type AttemptResponse = AttemptResult & { ok?: boolean; error?: string };

export function PracticeRunner({ documentId, questions }: Props) {
  const [index, setIndex] = useState(0);
  const [single, setSingle] = useState<number | null>(null);
  const [multiple, setMultiple] = useState<number[]>([]);
  const [bool, setBool] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState(false);

  if (questions.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-slate-300 bg-surface px-6 py-12 text-center">
        <p className="text-body font-medium text-slate-700">还没有已发布的习题</p>
        <p className="mt-1 text-body text-slate-500">回到文档页生成习题并发布后再来刷题。</p>
        <Link
          href={`/documents/${documentId}`}
          className="mt-4 inline-flex h-9 items-center rounded-lg border border-slate-300 px-4 text-body text-slate-700 hover:bg-slate-50"
        >
          返回文档
        </Link>
      </div>
    );
  }

  const question = questions[index];
  const isManual = question.type === 'short_answer' || question.type === 'calculation';

  function resetForNext() {
    setSingle(null);
    setMultiple([]);
    setBool(null);
    setText('');
    setResult(null);
    setRevealed(false);
    setError(null);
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

    try {
      const response = await fetch('/api/attempts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId: question.id, ...payload }),
      });
      const data = (await response.json().catch(() => null)) as AttemptResponse | null;

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? `提交失败（HTTP ${response.status}）。`);
        return;
      }

      setResult({
        correct: data.correct,
        gradedBy: data.gradedBy,
        correctAnswer: data.correctAnswer,
        explanation: data.explanation,
        location: data.location,
      });
      setAnswered((value) => value + 1);
      if (data.correct) setCorrectCount((value) => value + 1);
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
    if (index + 1 >= questions.length) {
      setFinished(true);
      return;
    }
    setIndex((value) => value + 1);
    resetForNext();
  }

  if (finished) {
    return (
      <div className="rounded-card border border-slate-200 bg-surface p-8 text-center shadow-card">
        <h2 className="text-lg font-semibold">本轮完成</h2>
        <p className="mt-2 text-body app-muted">
          共作答 {answered} 题，答对 {correctCount} 题，正确率{' '}
          {answered === 0 ? 0 : Math.round((correctCount / answered) * 100)}%。
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link
            href="/wrong-answers"
            className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-5 text-body font-medium text-white hover:bg-slate-700"
          >
            查看错题本
          </Link>
          <Link
            href={`/documents/${documentId}`}
            className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-5 text-body text-slate-700 hover:bg-slate-50"
          >
            返回文档
          </Link>
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-card border border-slate-200 bg-surface p-6 shadow-card" aria-labelledby="practice-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="practice-heading" className="text-body font-semibold text-ink">
          第 {index + 1}/{questions.length} 题
        </h2>
        <div className="flex items-center gap-2">
          <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-meta text-sky-800">
            {QUESTION_TYPE_LABELS[question.type]}
          </span>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-meta app-muted">
            {question.location}
          </span>
        </div>
      </div>

      <p className="mt-4 text-base leading-7 font-medium text-ink">
        <LatexText text={question.stem} />
      </p>

      <div className="mt-4 space-y-2">
        {question.type === 'single_choice' && question.options
          ? question.options.map((option, optionIndex) => (
              <label
                key={optionIndex}
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 px-3 py-2 text-body text-slate-800 hover:bg-slate-50"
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
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 px-3 py-2 text-body text-slate-800 hover:bg-slate-50"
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
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-body text-slate-800 hover:bg-slate-50"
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
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          />
        ) : null}

        {isManual ? (
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={4}
            disabled={Boolean(result)}
            placeholder="写下你的答案，提交后对照参考答案自评"
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          />
        ) : null}
      </div>

      <div aria-live="polite" className="mt-3 space-y-2 empty:mt-0">
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-body text-red-800">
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
                  className="inline-flex h-10 items-center rounded-lg bg-emerald-600 px-5 text-body font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  我答对了
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submit({ answer: text.trim(), selfCorrect: false })}
                  className="inline-flex h-10 items-center rounded-lg border border-red-300 px-5 text-body text-red-700 hover:bg-red-50 disabled:opacity-60"
                >
                  我答错了
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-5 text-body font-medium text-white hover:bg-slate-700"
              >
                查看参考答案
              </button>
            )
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleAutoSubmit}
              className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-5 text-body font-medium text-white hover:bg-slate-700 disabled:opacity-60"
            >
              {submitting ? '提交中…' : '提交答案'}
            </button>
          )}
        </div>
      ) : null}

      {isManual && revealed && !result ? (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-body text-slate-700">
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
        <div
          className={
            result.correct
              ? 'mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-body text-emerald-900'
              : 'mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-body text-red-900'
          }
        >
          <p className="font-medium">
            {result.correct ? '回答正确' : '回答错误'}
            {result.gradedBy === 'self' ? '（自评）' : ''}
          </p>
          <p className="mt-1">
            <span className="font-medium">正确答案：</span>
            <LatexText
              text={formatAnswer({ type: question.type, options: question.options, answer: result.correctAnswer })}
            />
          </p>
          {result.explanation ? (
            <p className="mt-1">
              解析：<LatexText text={result.explanation} />
            </p>
          ) : null}
          <button
            type="button"
            onClick={goNext}
            className="mt-3 inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-body font-medium text-white hover:bg-slate-700"
          >
            {index + 1 >= questions.length ? '完成本轮' : '下一题'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
