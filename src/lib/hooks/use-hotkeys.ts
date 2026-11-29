'use client';

import { useEffect, useRef } from 'react';

/** 当前焦点是否在文本输入类元素上（数字/字母键需要让位）。 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  if (tag !== 'input') return false;

  // 单选/复选/按钮等控件不需要文字输入，快捷键仍然可用。
  const type = (target as HTMLInputElement).type.toLowerCase();
  return ![
    'radio',
    'checkbox',
    'button',
    'submit',
    'reset',
    'range',
    'color',
    'file',
  ].includes(type);
}

type HotkeyHandler = (event: KeyboardEvent, context: { editable: boolean }) => void;

type Options = {
  enabled?: boolean;
  /** 焦点在输入框时仍要拦截的键（默认只放行 Enter）。 */
  allowInEditable?: string[];
};

/**
 * 场景级键盘快捷键：挂到 window，组件卸载时自动清理。
 * - 输入框焦点下只放行 allowInEditable 中的键（默认 Enter），避免劫持正常输入；
 * - 带 Ctrl / Meta / Alt 的组合键一律不拦截，保留浏览器快捷键。
 */
export function useHotkeys(handler: HotkeyHandler, options: Options = {}): void {
  const { enabled = true, allowInEditable = ['Enter'] } = options;
  const handlerRef = useRef(handler);
  const allowRef = useRef(allowInEditable);

  useEffect(() => {
    handlerRef.current = handler;
    allowRef.current = allowInEditable;
  });

  useEffect(() => {
    if (!enabled) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const editable = isEditableTarget(event.target);
      if (editable && !allowRef.current.includes(event.key)) return;
      handlerRef.current(event, { editable });
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
