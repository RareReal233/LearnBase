'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
};

const ICON_PROPS = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

const NAV_ITEMS: NavItem[] = [
  {
    href: '/overview',
    label: '概览',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </svg>
    ),
  },
  {
    href: '/focus',
    label: '专注',
    icon: (
      <svg {...ICON_PROPS}>
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2.5 2.5" />
        <path d="M9 3h6" />
        <path d="M12 3v2" />
      </svg>
    ),
  },
  {
    href: '/documents',
    label: '资料库',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18" />
        <path d="M8 4v5" />
      </svg>
    ),
  },
  {
    href: '/questions',
    label: '题库',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
        <path d="M10 8h4" />
        <path d="M10 12h4" />
        <path d="M10 16h2" />
      </svg>
    ),
  },
  {
    href: '/wrong-answers',
    label: '错题本',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M12 3 2 21h20L12 3z" />
        <path d="M12 9v5" />
        <path d="M12 17h.01" />
      </svg>
    ),
  },
  {
    href: '/exams',
    label: '考试',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M9 3h6v3H9z" />
        <path d="m9 13 2 2 4-4" />
      </svg>
    ),
  },
  {
    href: '/review',
    label: '复习',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M3 12a9 9 0 1 0 3-6.7" />
        <path d="M3 4v5h5" />
        <path d="M12 8v4l3 2" />
      </svg>
    ),
  },
  {
    href: '/knowledge',
    label: '知识库',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
        <path d="M9 18h6" />
        <path d="M10 22h4" />
      </svg>
    ),
  },
  {
    href: '/flashcards',
    label: '闪卡',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3" y="6" width="13" height="15" rx="2" />
        <path d="M8 3h10a2 2 0 0 1 2 2v12" />
        <path d="M7 11h5" />
        <path d="M7 15h5" />
      </svg>
    ),
  },
  {
    href: '/notes',
    label: '笔记',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4 3h11l4 4v14H4z" />
        <path d="M15 3v4h4" />
        <path d="M8 12h8" />
        <path d="M8 16h5" />
      </svg>
    ),
  },
  {
    href: '/todos',
    label: '待办',
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 3h6v3H9z" />
        <path d="m8 12 2 2 4-4" />
      </svg>
    ),
  },
  {
    href: '/map',
    label: '学习地图',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M9 3 3 6v15l6-3 6 3 6-3V3l-6 3-6-3z" />
        <path d="M9 3v15" />
        <path d="M15 6v15" />
      </svg>
    ),
  },
  {
    href: '/qa-records',
    label: '答疑记录',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z" />
        <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8" />
        <path d="M12 15h.01" />
      </svg>
    ),
  },
  {
    href: '/search',
    label: '搜索',
    icon: (
      <svg {...ICON_PROPS}>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
    ),
  },
  {
    href: '/trash',
    label: '回收站',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4 7h16" />
        <path d="M10 11v6" />
        <path d="M14 11v6" />
        <path d="M6 7l1 13h10l1-13" />
        <path d="M9 7V4h6v3" />
      </svg>
    ),
  },
  {
    href: '/settings',
    label: '设置',
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4 6h16M4 12h16M4 18h16" />
        <circle cx="9" cy="6" r="2" />
        <circle cx="15" cy="12" r="2" />
        <circle cx="7" cy="18" r="2" />
      </svg>
    ),
  },
];

/** 导航分组：只调整展示层级，路由与顺序内条目保持不变。 */
const NAV_GROUPS: Array<{ label: string; hrefs: string[] }> = [
  { label: '学习', hrefs: ['/overview', '/focus', '/todos'] },
  {
    label: '内容',
    hrefs: ['/documents', '/questions', '/wrong-answers', '/knowledge', '/flashcards', '/notes', '/map'],
  },
  { label: '练习', hrefs: ['/exams', '/review'] },
  { label: '工具', hrefs: ['/search', '/qa-records', '/trash', '/settings'] },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();

  // 导航完成后清除离开态（淡出），由 template 接管进入淡入
  useEffect(() => {
    document.getElementById('main-content')?.classList.remove('app-route-leaving');
  }, [pathname]);

  /** 站内导航先让主内容淡出 130ms，再跳转，形成淡出 → 淡入的衔接。 */
  function handleNavClick(event: ReactMouseEvent<HTMLAnchorElement>, href: string) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    if (window.location.pathname === href) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const main = document.getElementById('main-content');
    if (!main) return;

    event.preventDefault();
    main.classList.add('app-route-leaving');
    window.setTimeout(() => {
      router.push(href);
      // 兜底：导航异常时也把页面恢复出来
      window.setTimeout(() => main.classList.remove('app-route-leaving'), 1400);
    }, 130);
  }

  return (
    <aside
      className="fixed inset-y-0 left-0 z-30 flex w-16 flex-col border-r border-line bg-surface/85 backdrop-blur-xl md:w-60"
      aria-label="侧边导航"
    >
      <Link
        href="/documents"
        className="flex h-16 shrink-0 items-center gap-2.5 border-b border-line px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand md:px-5"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-gradient-to-br from-brand to-accent text-meta font-bold text-brand-contrast shadow-[0_8px_18px_-8px_var(--color-brand)]">
          LB
        </span>
        <span className="hidden flex-col leading-tight md:flex">
          <span className="text-title font-semibold tracking-tight text-ink">LearnBase</span>
          <span className="text-[10px] tracking-[0.12em] text-subtle uppercase">本地学习工作台</span>
        </span>
      </Link>

      <nav
        className="app-sidebar-scroll flex flex-1 flex-col gap-2 overflow-y-auto p-2 md:p-3"
        aria-label="主导航"
      >
        {NAV_GROUPS.map((group, groupIndex) => {
          const items = group.hrefs
            .map((href) => NAV_ITEMS.find((item) => item.href === href))
            .filter((item): item is NavItem => Boolean(item));
          if (items.length === 0) return null;

          return (
            <div
              key={group.label}
              className={groupIndex > 0 ? 'border-t border-line pt-2' : undefined}
            >
              <p className="hidden px-3 pb-1 text-[10px] font-semibold tracking-[0.14em] text-subtle uppercase md:block">
                {group.label}
              </p>
              <div className="flex flex-col gap-1">
                {items.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.label}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      onClick={(event) => handleNavClick(event, item.href)}
                      className={`app-nav-item flex items-center gap-3 rounded-control px-3 py-2.5 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                        active ? '' : 'text-muted hover:bg-canvas hover:text-ink'
                      }`}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      <span className="hidden md:inline">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="mx-3 mb-3 hidden items-center gap-2 rounded-control border border-line bg-canvas px-3 py-2.5 md:flex">
        <span className="relative flex h-2 w-2" aria-hidden>
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
        </span>
        <span className="text-meta app-subtle">本地运行中</span>
      </div>
    </aside>
  );
}
