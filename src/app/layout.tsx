import type { Metadata } from 'next';
import { Sidebar } from '@/components/sidebar';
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
        <Sidebar />
        <div className="pl-16 md:pl-60">{children}</div>
      </body>
    </html>
  );
}
