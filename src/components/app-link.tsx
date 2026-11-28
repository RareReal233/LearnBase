import Link from 'next/link';
import type { ComponentProps } from 'react';

type Props = ComponentProps<typeof Link>;

/** 站内链接：主题色文字，hover 时下划线淡入；传入按钮类时保持按钮样式。 */
export function AppLink({ className, children, ...rest }: Props) {
  const isButton = className?.includes('app-btn');
  return (
    <Link {...rest} className={isButton ? className : `app-link${className ? ` ${className}` : ''}`}>
      {children}
    </Link>
  );
}
