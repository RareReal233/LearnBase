import { getDb } from '../db';
import { addLocalDays, startOfLocalDay } from '../review/time';
import { ITEM_TAGS, type ItemTag } from './constants';

export type TagStat = {
  tag: ItemTag;
  knowledgePoints: number;
  questions: number;
  flashcards: number;
  /** 已掌握：复习状态 reps ≥ 2 且间隔 ≥ 7 天。 */
  mastered: number;
  /** 今日到期（本日 24:00 前）。 */
  dueToday: number;
};

/** 闪卡有效性：本项未删且来源未删（记忆闪卡始终有效）。 */
const ACTIVE_FLASHCARD = `
  f.deleted_at IS NULL
  AND (
    f.source_kind = 'memory'
    OR (f.source_kind = 'knowledge_point' AND EXISTS (
      SELECT 1 FROM knowledge_points k
        JOIN documents d ON d.id = k.document_id
       WHERE k.id = f.source_id AND k.deleted_at IS NULL AND d.deleted_at IS NULL
    ))
    OR (f.source_kind = 'wrong_answer' AND EXISTS (
      SELECT 1 FROM wrong_answers w
        JOIN questions q ON q.id = w.question_id
        JOIN documents d ON d.id = q.document_id
       WHERE w.id = f.source_id AND q.deleted_at IS NULL AND d.deleted_at IS NULL
    ))
  )
`;

function toCountMap(rows: Array<{ tag: string; c: number }>): Map<string, number> {
  return new Map(rows.map((row) => [row.tag, row.c]));
}

/** 认知标签分布：各类条目数、已掌握与今日到期（题目+闪卡）。 */
export function getTagStats(now: Date = new Date()): TagStat[] {
  const db = getDb();
  const dueBefore = addLocalDays(startOfLocalDay(now), 1).toISOString();

  const knowledge = toCountMap(
    db
      .prepare(
        `SELECT t.tag, COUNT(1) AS c
           FROM item_tags t
           JOIN knowledge_points k ON t.item_type = 'knowledge_point' AND k.id = t.item_id
           JOIN documents d ON d.id = k.document_id
          WHERE k.deleted_at IS NULL AND d.deleted_at IS NULL
          GROUP BY t.tag`,
      )
      .all() as Array<{ tag: string; c: number }>,
  );

  const questions = toCountMap(
    db
      .prepare(
        `SELECT t.tag, COUNT(1) AS c
           FROM item_tags t
           JOIN questions q ON t.item_type = 'question' AND q.id = t.item_id
           JOIN documents d ON d.id = q.document_id
          WHERE q.deleted_at IS NULL AND d.deleted_at IS NULL
          GROUP BY t.tag`,
      )
      .all() as Array<{ tag: string; c: number }>,
  );

  const flashcards = toCountMap(
    db
      .prepare(
        `SELECT t.tag, COUNT(1) AS c
           FROM item_tags t
           JOIN flashcards f ON t.item_type = 'flashcard' AND f.id = t.item_id
          WHERE ${ACTIVE_FLASHCARD}
          GROUP BY t.tag`,
      )
      .all() as Array<{ tag: string; c: number }>,
  );

  const masteredQuestion = toCountMap(
    db
      .prepare(
        `SELECT t.tag, COUNT(1) AS c
           FROM item_tags t
           JOIN review_state r ON r.item_type = 'question' AND r.item_id = t.item_id
           JOIN questions q ON q.id = t.item_id
           JOIN documents d ON d.id = q.document_id
          WHERE t.item_type = 'question'
            AND q.deleted_at IS NULL AND d.deleted_at IS NULL
            AND r.reps >= 2 AND r.interval_days >= 7
          GROUP BY t.tag`,
      )
      .all() as Array<{ tag: string; c: number }>,
  );

  const masteredFlashcard = toCountMap(
    db
      .prepare(
        `SELECT t.tag, COUNT(1) AS c
           FROM item_tags t
           JOIN review_state r ON r.item_type = 'flashcard' AND r.item_id = t.item_id
           JOIN flashcards f ON f.id = t.item_id
          WHERE t.item_type = 'flashcard' AND ${ACTIVE_FLASHCARD}
            AND r.reps >= 2 AND r.interval_days >= 7
          GROUP BY t.tag`,
      )
      .all() as Array<{ tag: string; c: number }>,
  );

  const dueQuestion = toCountMap(
    db
      .prepare(
        `SELECT t.tag, COUNT(1) AS c
           FROM item_tags t
           JOIN review_state r ON r.item_type = 'question' AND r.item_id = t.item_id
           JOIN questions q ON q.id = t.item_id
           JOIN documents d ON d.id = q.document_id
          WHERE t.item_type = 'question'
            AND q.deleted_at IS NULL AND d.deleted_at IS NULL
            AND r.due_at < ?
          GROUP BY t.tag`,
      )
      .all(dueBefore) as Array<{ tag: string; c: number }>,
  );

  const dueFlashcard = toCountMap(
    db
      .prepare(
        `SELECT t.tag, COUNT(1) AS c
           FROM item_tags t
           JOIN review_state r ON r.item_type = 'flashcard' AND r.item_id = t.item_id
           JOIN flashcards f ON f.id = t.item_id
          WHERE t.item_type = 'flashcard' AND ${ACTIVE_FLASHCARD}
            AND r.due_at < ?
          GROUP BY t.tag`,
      )
      .all(dueBefore) as Array<{ tag: string; c: number }>,
  );

  return ITEM_TAGS.map((tag) => ({
    tag,
    knowledgePoints: knowledge.get(tag) ?? 0,
    questions: questions.get(tag) ?? 0,
    flashcards: flashcards.get(tag) ?? 0,
    mastered: (masteredQuestion.get(tag) ?? 0) + (masteredFlashcard.get(tag) ?? 0),
    dueToday: (dueQuestion.get(tag) ?? 0) + (dueFlashcard.get(tag) ?? 0),
  }));
}
