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
      <body className="min-h-screen bg-canvas text-body text-ink antialiased">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between px-6">
            <Link
              href="/documents"
              className="flex items-center gap-2 rounded-control text-body font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
            >
              <span className="grid h-7 w-7 place-items-center rounded-control bg-brand text-meta font-bold text-brand-contrast">
                LB
              </span>
              LearnBase
            </Link>
            <nav className="flex items-center gap-4 text-body" aria-label="主导航">
              <Link
                href="/documents"
                className="rounded-control text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                资料库
              </Link>
              <Link
                href="/settings"
                className="rounded-control text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                设置
              </Link>
              <Link
                href="/wrong-answers"
                className="rounded-control text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                错题本
              </Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
