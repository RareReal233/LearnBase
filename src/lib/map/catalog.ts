/**
 * 从已解析的原文段落中识别目录/章节标题。
 * 只做轻量的行级匹配，用于约束建图不超出资料范围；识别不到时由用户填写学科信息。
 */

export type CatalogPassage = { ordinal: number; content: string; location: string };

export type CatalogInfo = {
  hasCatalog: boolean;
  chapters: string[];
  text: string;
};

const CHAPTER_LINE = /^(第\s*[一二三四五六七八九十百零〇\d]+\s*[章节篇部分])\s*(.+)?$/;
const CHAPTER_EN_LINE = /^Chapter\s+\d+\b.*$/i;
const TRAILING_PAGE = /[.…·\s]{2,}\d+\s*$/;

function cleanLine(raw: string): string {
  return raw
    .replace(/[\u3000\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TRAILING_PAGE, '')
    .trim();
}

function isChapterLine(line: string): boolean {
  return CHAPTER_LINE.test(line) || CHAPTER_EN_LINE.test(line);
}

/** 从正文前若干段中提取章节标题；出现至少一个短标题即视为有目录。 */
export function detectCatalog(passages: CatalogPassage[]): CatalogInfo {
  const found: string[] = [];

  for (const passage of passages.slice(0, 15)) {
    for (const raw of passage.content.split(/\r?\n/)) {
      const line = cleanLine(raw);
      if (!line || line.length > 60) continue;
      if (!isChapterLine(line)) continue;
      if (!found.includes(line)) found.push(line);
      if (found.length >= 20) break;
    }
    if (found.length >= 20) break;
  }

  return {
    hasCatalog: found.length > 0,
    chapters: found,
    text: found.join('\n').slice(0, 2000),
  };
}

const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/** 把「一 / 十二 / 二十一」等常见中文序号转为数字；无法解析返回 null。 */
function chineseToNumber(text: string): number | null {
  if (!text) return null;

  if (text.includes('十')) {
    const [before, after] = text.split('十');
    const tens = before ? CN_DIGITS[before.slice(-1)] : 1;
    const ones = after ? CN_DIGITS[after.slice(-1)] : 0;
    if (tens === undefined || ones === undefined) return null;
    return tens * 10 + ones;
  }

  let value = 0;
  for (const char of text) {
    const digit = CN_DIGITS[char];
    if (digit === undefined) return null;
    value = value * 10 + digit;
  }
  return value;
}

/** 提取章节序号（统一为阿拉伯数字字符串），用于约束 AI 只能规划资料中存在的章。 */
export function chapterNumber(title: string): string | null {
  const match = /第\s*([一二三四五六七八九十百零〇\d]+)\s*[章节篇部分]/.exec(title);
  if (match) {
    const raw = match[1];
    if (/^\d+$/.test(raw)) return String(Number(raw));
    const value = chineseToNumber(raw);
    return value === null ? raw : String(value);
  }

  const english = /^Chapter\s+(\d+)/i.exec(title.trim());
  if (english) return String(Number(english[1]));

  return null;
}

/** 去掉空白与常见分隔符，供标题/原文的模糊包含匹配。 */
export function normalizeText(text: string): string {
  return text.replace(/[\s.、,，:：·\-—_()（）【】[\]]+/g, '').toLowerCase();
}
