'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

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
  { label: '学习', hrefs: ['/overview', '/todos'] },
  {
    label: '内容',
    hrefs: ['/documents', '/questions', '/wrong-answers', '/knowledge', '/flashcards', '/notes', '/map'],
  },
  { label: '练习', hrefs: ['/exams', '/review'] },
  { label: '工具', hrefs: ['/search', '/trash', '/settings'] },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside
      className="fixed inset-y-0 left-0 z-30 flex w-16 flex-col border-r border-line bg-surface md:w-60"
      aria-label="侧边导航"
    >
      <Link
        href="/documents"
        className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand md:px-5"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-control bg-brand text-meta font-bold text-brand-contrast">
          LB
        </span>
        <span className="hidden text-title font-semibold tracking-tight text-ink md:inline">LearnBase</span>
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
                      className={`flex items-center gap-3 rounded-control px-3 py-2.5 text-body transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                        active
                          ? 'bg-brand text-brand-contrast'
                          : 'text-muted hover:bg-canvas hover:text-ink'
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

      <p className="hidden px-4 py-4 text-meta app-subtle md:block">本地学习工作台</p>
    </aside>
  );
}
