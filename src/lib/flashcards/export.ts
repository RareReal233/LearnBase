import type { FlashcardItem } from './repository';

export type FlashcardExportFormat = 'obsidian' | 'anki';

type NormalizedCard = {
  front: string;
  answer: string;
  note: string;
};

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 兼容两种历史数据：
 * - 新错题闪卡：back 只有答案，解析在 note；
 * - 旧错题闪卡：back 为「正确答案：…\n\n解析：…」，note 为来源信息。
 * 导出时统一拆成「答案 + 解析」，并去掉答案前缀与来源备注。
 */
function normalizeCard(card: FlashcardItem): NormalizedCard {
  let back = card.back.trim();
  let note = card.note?.trim() ?? '';

  const split = back.split(/\n{2,}解析[：:]\s*/);
  if (split.length > 1) {
    back = split[0].trim();
    const embedded = split.slice(1).join('\n\n').trim();
    if (embedded) note = embedded;
  }

  back = back.replace(/^(正确答案|答案)[：:]\s*/, '').trim();
  if (/^来自错题本/.test(note)) note = '';

  return { front: card.front.trim(), answer: back, note };
}

function prefixLines(lines: string[], text: string): void {
  for (const line of text.split(/\r?\n/)) {
    lines.push(line ? `> ${line}` : '>');
  }
}

/** Obsidian Spaced Repetition 插件兼容格式：#flashcards + callout 三段式。 */
export function buildObsidianMarkdown(cards: FlashcardItem[], now: Date = new Date()): string {
  const lines: string[] = [
    '---',
    `title: "LearnBase 闪卡 · ${localDateKey(now)}"`,
    '---',
    '#flashcards',
    '',
  ];

  cards.forEach((card, index) => {
    const { front, answer, note } = normalizeCard(card);
    const answerLines = answer.split(/\r?\n/);

    lines.push(`> [!tip] 闪卡 ${index + 1}`);
    prefixLines(lines, front);
    lines.push(`> ==答案：${answerLines[0] ?? ''}==`);
    for (const line of answerLines.slice(1)) {
      lines.push(line ? `> ${line}` : '>');
    }
    if (note) prefixLines(lines, note);
    lines.push('');
  });

  return `${lines.join('\n')}\n`;
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Anki「基础」笔记类型可直接导入：Front / Back / Tags。 */
export function buildAnkiCsv(cards: FlashcardItem[]): string {
  const rows: string[][] = [['Front', 'Back', 'Tags']];

  for (const card of cards) {
    const { front, answer, note } = normalizeCard(card);
    const back = note ? `${answer}\n\n${note}` : answer;
    rows.push([front, back, `learnbase ${card.type}`]);
  }

  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
