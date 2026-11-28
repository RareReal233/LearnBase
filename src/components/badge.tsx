import type { ReactNode } from 'react';

export type BadgeTone =
  | 'neutral'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'brand'
  | 'red'
  | 'blue'
  | 'orange'
  | 'emerald';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-line bg-canvas text-muted',
  accent: 'border-accent-line bg-accent-surface text-accent',
  success: 'border-success-line bg-success-surface text-success',
  warning: 'border-warning-line bg-warning-surface text-warning',
  danger: 'border-danger-line bg-danger-surface text-danger',
  brand: 'border-brand/25 bg-brand/10 text-brand',
  red: 'border-red-200 bg-red-50 text-red-700',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

/** 全站统一状态徽标：底色 + 边框 + 6px 圆角。 */
export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`app-badge ${TONE_CLASSES[tone]}${className ? ` ${className}` : ''}`}>
      {children}
    </span>
  );
}
