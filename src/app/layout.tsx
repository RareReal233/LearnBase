import type { Metadata } from 'next';
import { ClickSparkles } from '@/components/click-sparkles';
import { PomodoroProvider } from '@/components/pomodoro-dock';
import { Sidebar } from '@/components/sidebar';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'LearnBase',
    template: '%s · LearnBase',
  },
  description: 'LearnBase：把零散学习资料转化为可溯源知识点、习题与复习计划的本地学习工作台。',
};

/** 首屏前读取主题，避免刷新时白屏闪烁（FOUC）。 */
const THEME_SCRIPT = `(function(){try{var t=window.localStorage.getItem('learnbase.theme');var ok=['blue','teal','violet','amber','graphite'];if(t&&ok.indexOf(t)>=0){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" data-theme="blue" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-canvas font-sans text-body text-ink antialiased">
        <div className="app-aurora" aria-hidden="true" />
        <PomodoroProvider>
          <a href="#main-content" className="app-skip-link">
            跳到主要内容
          </a>
          <Sidebar />
          <div
            id="main-content"
            tabIndex={-1}
            className="relative z-[1] pl-16 outline-none md:pl-60"
          >
            {children}
            <ClickSparkles />
          </div>
        </PomodoroProvider>
      </body>
    </html>
  );
}
