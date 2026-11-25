import type { Metadata } from 'next';
import Link from 'next/link';
import { listWrongAnswers } from '@/lib/practice/repository';
import { WrongAnswerList } from './wrong-answer-list';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '错题本',
};

export default function WrongAnswersPage() {
  const items = listWrongAnswers();

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">错题本</h1>
        <p className="mt-1 text-sm text-slate-600">
          刷题答错的题目会自动收录；再次答错会累加次数。共 {items.length} 题。
        </p>
      </header>

      {items.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-700">错题本是空的</p>
          <p className="mt-1 text-sm text-slate-500">去文档详情页发布习题并开始刷题吧。</p>
          <Link
            href="/documents"
            className="mt-4 inline-flex h-9 items-center rounded-lg border border-slate-300 px-4 text-sm text-slate-700 hover:bg-slate-50"
          >
            返回资料库
          </Link>
        </div>
      ) : (
        <WrongAnswerList items={items} />
      )}
    </main>
  );
}
