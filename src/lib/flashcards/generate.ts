import { getDb } from '@/lib/db';
import { formatAnswer, type QuestionAnswer, type QuestionType } from '@/lib/questions/types';
import { draftKnowledgeFlashcard } from './ai';
import {
  createFlashcard,
  findFlashcardBySource,
  getFlashcard,
  type FlashcardItem,
} from './repository';

export class FlashcardSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FlashcardSourceError';
  }
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/**
 * 知识点 → 知识闪卡。
 * 同一知识点已有闪卡时直接返回，保证单张与批量重复触发幂等。
 */
export async function generateKnowledgeFlashcard(
  knowledgePointId: number,
): Promise<{ card: FlashcardItem; skipped: boolean }> {
  const existing = findFlashcardBySource('knowledge_point', knowledgePointId);
  if (existing) return { card: existing, skipped: true };

  const point = getDb()
    .prepare(
      `SELECT k.id, k.title, k.content, k.location, d.filename
         FROM knowledge_points k
         JOIN documents d ON d.id = k.document_id
        WHERE k.id = ?`,
    )
    .get(knowledgePointId) as
    | { id: number; title: string; content: string; location: string; filename: string }
    | undefined;

  if (!point) throw new FlashcardSourceError('知识点不存在或已删除。');

  const draft = await draftKnowledgeFlashcard(point);
  const id = createFlashcard({
    type: 'knowledge',
    sourceKind: 'knowledge_point',
    sourceId: point.id,
    front: draft.front,
    back: draft.back,
    note: draft.note,
  });

  const card = getFlashcard(id);
  if (!card) throw new FlashcardSourceError('闪卡保存失败。');
  return { card, skipped: false };
}

/**
 * 错题 → 错题闪卡：正面题干、背面正确答案与解析，不调用 AI。
 */
export function generateWrongFlashcard(
  wrongAnswerId: number,
): { card: FlashcardItem; skipped: boolean } {
  const existing = findFlashcardBySource('wrong_answer', wrongAnswerId);
  if (existing) return { card: existing, skipped: true };

  const row = getDb()
    .prepare(
      `SELECT w.id,
              w.wrong_count AS wrongCount,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              d.filename
         FROM wrong_answers w
         JOIN questions q ON q.id = w.question_id
         JOIN documents d ON d.id = w.document_id
        WHERE w.id = ?`,
    )
    .get(wrongAnswerId) as
    | {
        id: number;
        wrongCount: number;
        type: string;
        stem: string;
        options: string | null;
        answer: string;
        explanation: string | null;
        filename: string;
      }
    | undefined;

  if (!row) throw new FlashcardSourceError('错题不存在或已移出错题本。');

  const options = parseJson<string[]>(row.options);
  const answer = parseJson<QuestionAnswer>(row.answer);
  if (answer === null) throw new FlashcardSourceError('题目答案格式异常，无法生成闪卡。');

  const answerText = formatAnswer({
    type: row.type as QuestionType,
    options,
    answer,
  });
  const back = [`正确答案：${answerText}`, row.explanation ? `解析：${row.explanation}` : '']
    .filter(Boolean)
    .join('\n\n');

  const id = createFlashcard({
    type: 'wrong',
    sourceKind: 'wrong_answer',
    sourceId: row.id,
    front: row.stem,
    back,
    note: `来自错题本 · ${row.filename} · 错 ${row.wrongCount} 次`,
  });

  const card = getFlashcard(id);
  if (!card) throw new FlashcardSourceError('闪卡保存失败。');
  return { card, skipped: false };
}

/** 批量生成知识闪卡（已生成自动跳过；单条失败不影响后续）。 */
export async function generateKnowledgeFlashcards(ids: number[]): Promise<{
  generated: number;
  skipped: number;
  errors: Array<{ id: number; error: string }>;
}> {
  let generated = 0;
  let skipped = 0;
  const errors: Array<{ id: number; error: string }> = [];

  for (const id of ids.slice(0, 100)) {
    try {
      const result = await generateKnowledgeFlashcard(id);
      if (result.skipped) skipped += 1;
      else generated += 1;
    } catch (error) {
      errors.push({ id, error: error instanceof Error ? error.message : '生成失败。' });
    }
  }

  return { generated, skipped, errors };
}
