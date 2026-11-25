/** location 与 URL focus token 之间的映射（纯函数，客户端/服务端共用）。 */

export function locationToFocusToken(location: string): string | null {
  const value = location.trim();

  const slide = /^slide\s+(\d+)$/i.exec(value);
  if (slide) return `slide-${slide[1]}`;

  const page = /^第\s*(\d+)\s*页$/.exec(value);
  if (page) return `page-${page[1]}`;

  const line = /^第\s*(\d+)(?:\s*-\s*\d+)?\s*行$/.exec(value);
  if (line) return `line-${line[1]}`;

  const paragraph = /^段落\s*(\d+)$/.exec(value);
  if (paragraph) return `para-${paragraph[1]}`;

  return null;
}

/** 把 focus 参数解析为 passage ordinal，找不到返回 null。 */
export function resolveFocusOrdinal(
  focus: string | null | undefined,
  passages: Array<{ ordinal: number; location: string }>,
): number | null {
  if (!focus) return null;

  if (focus.startsWith('passage-')) {
    const ordinal = Number(focus.slice('passage-'.length));
    return Number.isInteger(ordinal) && passages.some((passage) => passage.ordinal === ordinal)
      ? ordinal
      : null;
  }

  const target = passages.find((passage) => locationToFocusToken(passage.location) === focus);
  return target ? target.ordinal : null;
}
