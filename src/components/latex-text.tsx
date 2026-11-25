import katex from 'katex';
import type { ReactNode } from 'react';

type Segment =
  | { type: 'text'; value: string }
  | { type: 'inline'; tex: string }
  | { type: 'block'; tex: string };

/** 找到与本行内联公式配对的 `$`；跨行视为不匹配，避免把整段吞掉。 */
function findInlineEnd(text: string, start: number): number {
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\n') return -1;
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '$') return index;
  }
  return -1;
}

/** 把正文切成普通文本、`$...$` 行内公式与 `$$...$$` 块级公式。 */
export function splitLatex(text: string): Segment[] {
  const segments: Segment[] = [];
  let buffer = '';
  let index = 0;

  const flushText = () => {
    if (buffer) {
      segments.push({ type: 'text', value: buffer });
      buffer = '';
    }
  };

  while (index < text.length) {
    const char = text[index];

    // 支持 `\$` 转义，按普通文本输出。
    if (char === '\\' && text[index + 1] === '$') {
      buffer += '$';
      index += 2;
      continue;
    }

    if (char === '$' && text[index + 1] === '$') {
      const end = text.indexOf('$$', index + 2);
      if (end > index + 2) {
        flushText();
        segments.push({ type: 'block', tex: text.slice(index + 2, end).trim() });
        index = end + 2;
        continue;
      }
    }

    if (char === '$') {
      const end = findInlineEnd(text, index + 1);
      if (end > index + 1) {
        flushText();
        segments.push({ type: 'inline', tex: text.slice(index + 1, end).trim() });
        index = end + 1;
        continue;
      }
    }

    buffer += char;
    index += 1;
  }

  flushText();
  return segments;
}

function highlightText(text: string, query: string): ReactNode {
  const keyword = query.trim();
  if (!keyword) return text;

  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.split(new RegExp(`(${escaped})`, 'gi')).map((part, index) =>
    part.toLowerCase() === keyword.toLowerCase() ? (
      <mark key={index} className="rounded bg-warning-surface px-0.5 text-ink">
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

function renderTex(tex: string, displayMode: boolean): { ok: true; html: string } | { ok: false } {
  try {
    return {
      ok: true,
      html: katex.renderToString(tex, {
        displayMode,
        throwOnError: true,
        strict: 'ignore',
        trust: false,
      }),
    };
  } catch {
    return { ok: false };
  }
}

type Props = {
  text: string;
  /** 搜索关键词：只对普通文本高亮，避免破坏公式结构。 */
  highlight?: string;
  className?: string;
};

/**
 * 正文公式渲染：`$$...$$` 块级居中，`$...$` 行内随文。
 * 非法 LaTeX 降级为原始定界符文本，不抛出异常、不影响整页渲染。
 */
export function LatexText({ text, highlight = '', className }: Props) {
  if (!text) return null;

  const segments = splitLatex(text);

  return (
    <span className={className}>
      {segments.map((segment, index) => {
        if (segment.type === 'text') {
          return <span key={index}>{highlightText(segment.value, highlight)}</span>;
        }

        const displayMode = segment.type === 'block';
        const rendered = renderTex(segment.tex, displayMode);

        if (!rendered.ok) {
          return (
            <span
              key={index}
              className={
                displayMode
                  ? 'my-2 block whitespace-pre-wrap font-mono text-meta text-danger'
                  : 'font-mono text-meta text-danger'
              }
              title="公式渲染失败，已按原文显示"
            >
              {displayMode ? `$$${segment.tex}$$` : `$${segment.tex}$`}
            </span>
          );
        }

        return (
          <span
            key={index}
            className={displayMode ? 'my-3 block overflow-x-auto py-1 text-center' : 'inline-block align-middle'}
            dangerouslySetInnerHTML={{ __html: rendered.html }}
          />
        );
      })}
    </span>
  );
}
