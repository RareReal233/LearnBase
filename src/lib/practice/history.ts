export type PracticeHistoryEntry = {
  finishedAt: string;
  total: number;
  answered: number;
  correct: number;
  accuracy: number;
};

export const PRACTICE_HISTORY_LIMIT = 5;

export function buildPracticeHistoryEntry(input: {
  total: number;
  answered: number;
  correct: number;
  now?: Date;
}): PracticeHistoryEntry {
  return {
    finishedAt: (input.now ?? new Date()).toISOString(),
    total: input.total,
    answered: input.answered,
    correct: input.correct,
    accuracy: input.answered === 0 ? 0 : Math.round((input.correct / input.answered) * 100),
  };
}

/** 最近完成的记录置顶，最多保留 5 条。 */
export function prependPracticeHistory(
  history: PracticeHistoryEntry[],
  entry: PracticeHistoryEntry,
): PracticeHistoryEntry[] {
  return [entry, ...history].slice(0, PRACTICE_HISTORY_LIMIT);
}
