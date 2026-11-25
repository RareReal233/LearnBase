import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'LearnBase',
    template: '%s · LearnBase',
  },
  description: 'LearnBase：把零散学习资料转化为可溯源知识点、习题与复习计划的本地学习工作台。',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between px-6">
            <Link
              href="/documents"
              className="flex items-center gap-2 rounded-md text-sm font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-900"
            >
              <span className="grid h-7 w-7 place-items-center rounded-md bg-slate-900 text-[11px] font-bold text-white">
                LB
              </span>
              LearnBase
            </Link>
            <nav className="flex items-center gap-4 text-sm" aria-label="主导航">
              <Link
                href="/documents"
                className="rounded-md text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                资料库
              </Link>
              <Link
                href="/settings"
                className="rounded-md text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                设置
              </Link>
              <Link
                href="/wrong-answers"
                className="rounded-md text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                错题本
              </Link>
              <span className="hidden text-xs text-slate-400 sm:inline">Stage 3</span>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
