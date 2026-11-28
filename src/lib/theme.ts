export const THEME_STORAGE_KEY = 'learnbase.theme';

export const THEME_IDS = ['blue', 'teal', 'violet', 'amber', 'graphite'] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = 'blue';

export type ThemeOption = {
  id: ThemeId;
  label: string;
  hint: string;
  swatch: readonly string[];
};

/** 主题清单：id 与 globals.css 中 [data-theme="…"] 一一对应。 */
export const THEMES: readonly ThemeOption[] = [
  {
    id: 'blue',
    label: '经典蓝',
    hint: '清晰、专注，适合长时间学习',
    swatch: ['#2563eb', '#1d4ed8', '#eff6ff', '#f4f7fc'],
  },
  {
    id: 'teal',
    label: '青绿',
    hint: 'Notion 青绿，柔和耐看',
    swatch: ['#0f766e', '#115e59', '#f0fdfa', '#f2f8f7'],
  },
  {
    id: 'violet',
    label: '紫罗兰',
    hint: '低饱和紫调，安静克制',
    swatch: ['#6d28d9', '#5b21b6', '#f5f3ff', '#f7f5fc'],
  },
  {
    id: 'amber',
    label: '暖橙',
    hint: '琥珀暖色，降低冷色刺激',
    swatch: ['#b45309', '#92400e', '#fffbeb', '#fbf7f0'],
  },
  {
    id: 'graphite',
    label: '石墨暗色',
    hint: '深色背景，适合低亮度环境',
    swatch: ['#2563eb', '#0b1120', '#0f1a2b', '#080f1c'],
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export function readStoredTheme(): ThemeId {
  if (typeof window === 'undefined') return DEFAULT_THEME;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeId(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
}

export function persistTheme(theme: ThemeId): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // localStorage 不可用时只影响持久化，不影响当前会话。
  }
}
