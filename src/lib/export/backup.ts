import { getDb } from '../db';

/**
 * 学习数据全量 JSON 备份。
 * 不包含 API Key、MinerU Token，也不包含原文件二进制（文件仍在 data/files/）。
 */
export function buildLearningBackup(now: Date = new Date()) {
  const db = getDb();

  const documents = db
    .prepare(
      `SELECT id, filename, mime, size, file_path AS filePath, status, group_alias AS groupAlias,
              created_at AS createdAt
         FROM documents ORDER BY id`,
    )
    .all();
  const rawPassages = db
    .prepare(
      `SELECT id, document_id AS documentId, ordinal, content, location
         FROM raw_passages ORDER BY id`,
    )
    .all();
  const knowledgePoints = db
    .prepare(
      `SELECT id, document_id AS documentId, ordinal, title, content, location, status,
              created_at AS createdAt
         FROM knowledge_points ORDER BY id`,
    )
    .all();
  const questions = db
    .prepare(
      `SELECT id, document_id AS documentId, knowledge_point_id AS knowledgePointId, type, stem,
              options, answer, explanation, location, status, favorited, created_at AS createdAt
         FROM questions ORDER BY id`,
    )
    .all();
  const flashcards = db
    .prepare(
      `SELECT id, type, source_kind AS sourceKind, source_id AS sourceId, front, back, note,
              created_at AS createdAt
         FROM flashcards ORDER BY id`,
    )
    .all();
  const attempts = db
    .prepare(
      `SELECT id, question_id AS questionId, document_id AS documentId, answer, is_correct AS isCorrect,
              graded_by AS gradedBy, created_at AS createdAt
         FROM attempts ORDER BY id`,
    )
    .all();
  const wrongAnswers = db
    .prepare(
      `SELECT id, question_id AS questionId, document_id AS documentId, wrong_count AS wrongCount,
              last_answer AS lastAnswer, first_wrong_at AS firstWrongAt, last_wrong_at AS lastWrongAt
         FROM wrong_answers ORDER BY id`,
    )
    .all();
  const reviewState = db
    .prepare(
      `SELECT id, item_type AS itemType, item_id AS itemId, ease, interval_days AS intervalDays,
              reps, lapses, due_at AS dueAt, last_reviewed_at AS lastReviewedAt
         FROM review_state ORDER BY id`,
    )
    .all();
  const reviewLogs = db
    .prepare(
      `SELECT id, item_type AS itemType, item_id AS itemId, grade, was_new AS wasNew,
              ease_before AS easeBefore, interval_before AS intervalBefore,
              reps_before AS repsBefore, lapses_before AS lapsesBefore,
              ease_after AS easeAfter, interval_after AS intervalAfter,
              reps_after AS repsAfter, lapses_after AS lapsesAfter,
              due_after AS dueAfter, reviewed_at AS reviewedAt
         FROM review_logs ORDER BY id`,
    )
    .all();
  const documentAssets = db
    .prepare(
      `SELECT id, document_id AS documentId, slide, name, file_path AS filePath, bbox,
              created_at AS createdAt
         FROM document_assets ORDER BY id`,
    )
    .all();
  const settings = db
    .prepare(
      `SELECT key, value FROM settings
        WHERE key IN ('provider', 'base_url', 'model', 'updated_at', 'mineru_enabled',
                      'review_daily_limit', 'review_due_limit', 'review_new_limit')
        ORDER BY key`,
    )
    .all();

  return {
    format: 'learnbase-backup',
    version: 3,
    exportedAt: now.toISOString(),
    notes: '不包含 API Key、MinerU Token；原文件二进制需单独保留在 data/files/。',
    documents,
    rawPassages,
    knowledgePoints,
    questions,
    flashcards,
    attempts,
    wrongAnswers,
    reviewState,
    reviewLogs,
    documentAssets,
    settings,
  };
}
