import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db';
import {
  LEGACY_REVIEW_LIMIT_KEY,
  REVIEW_DUE_LIMIT_KEY,
  REVIEW_NEW_LIMIT_KEY,
} from '../review/settings';
import { buildLearningBackup } from './backup';
import type { BackupCounts } from './types';

export type BackupPreview = {
  format: string;
  version: number;
  exportedAt: string;
  mode: 'replace' | 'merge';
  counts: BackupCounts;
  existing: BackupCounts;
  hasExisting: boolean;
  warnings: string[];
  /** 合并模式下的追加计划；覆盖模式为空。 */
  merge?: MergeSummary;
};

export type MergeSummary = {
  documentsAdded: number;
  documentsSkipped: number;
  knowledgePointsAdded: number;
  questionsAdded: number;
  flashcardsAdded: number;
  memoryFlashcardsSkipped: number;
  attemptsAdded: number;
  wrongAnswersAdded: number;
  reviewStatesAdded: number;
  reviewLogsAdded: number;
};

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

type DocumentRow = {
  id: number;
  filename: string;
  mime: string;
  size: number;
  filePath: string | null;
  status: string;
  groupAlias: string | null;
  createdAt: string;
};

type PassageRow = {
  id: number;
  documentId: number;
  ordinal: number;
  content: string;
  location: string;
};

type KnowledgeRow = {
  id: number;
  documentId: number;
  ordinal: number;
  title: string;
  content: string;
  location: string;
  status: string;
  createdAt: string;
};

type QuestionRow = {
  id: number;
  documentId: number;
  knowledgePointId: number | null;
  type: string;
  stem: string;
  options: string | null;
  answer: string;
  explanation: string | null;
  location: string;
  status: string;
  favorited: number;
  createdAt: string;
};

type FlashcardRow = {
  id: number;
  type: string;
  sourceKind: string;
  sourceId: number | null;
  front: string;
  back: string;
  note: string | null;
  createdAt: string;
};

type AttemptRow = {
  id: number;
  questionId: number;
  documentId: number;
  answer: string;
  isCorrect: number;
  gradedBy: string;
  createdAt: string;
};

type WrongAnswerRow = {
  id: number;
  questionId: number;
  documentId: number;
  wrongCount: number;
  lastAnswer: string;
  firstWrongAt: string;
  lastWrongAt: string;
};

type ReviewStateRow = {
  id: number;
  itemType: string;
  itemId: number;
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewedAt: string | null;
};

type ReviewLogRow = {
  id: number;
  itemType: string;
  itemId: number;
  grade: number;
  wasNew: number;
  easeBefore: number;
  intervalBefore: number;
  repsBefore: number;
  lapsesBefore: number;
  easeAfter: number;
  intervalAfter: number;
  repsAfter: number;
  lapsesAfter: number;
  dueAfter: string;
  reviewedAt: string;
};

type AssetRow = {
  id: number;
  documentId: number;
  slide: number;
  name: string;
  filePath: string | null;
  bbox: string | null;
  createdAt: string;
};

type SettingRow = { key: string; value: string };

type ValidatedBackup = {
  version: number;
  exportedAt: string;
  documents: DocumentRow[];
  rawPassages: PassageRow[];
  knowledgePoints: KnowledgeRow[];
  questions: QuestionRow[];
  flashcards: FlashcardRow[];
  attempts: AttemptRow[];
  wrongAnswers: WrongAnswerRow[];
  reviewState: ReviewStateRow[];
  reviewLogs: ReviewLogRow[];
  documentAssets: AssetRow[];
  settings: SettingRow[];
};

function fail(message: string): never {
  throw new BackupValidationError(message);
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} 必须是对象。`);
  return value as Record<string, unknown>;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) fail(`${label} 必须是数组。`);
  return value;
}

function asInt(value: unknown, label: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) fail(`${label} 必须是非负整数。`);
  return number;
}

function asNumber(value: unknown, label: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) fail(`${label} 必须是数字。`);
  return number;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) fail(`${label} 必须是非空字符串。`);
  return value;
}

function asOptionalString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') fail(`${label} 必须是字符串或 null。`);
  return value;
}

function asOptionalInt(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  return asInt(value, label);
}

function uniqueIds(rows: Array<{ id: number }>, label: string): Set<number> {
  const set = new Set<number>();
  for (const row of rows) {
    if (set.has(row.id)) fail(`${label} 中存在重复 id：${row.id}。`);
    set.add(row.id);
  }
  return set;
}

function tableCounts(): BackupCounts {
  const db = getDb();
  const count = (table: string): number =>
    (db.prepare(`SELECT COUNT(1) AS c FROM ${table}`).get() as { c: number }).c;

  return {
    documents: count('documents'),
    rawPassages: count('raw_passages'),
    knowledgePoints: count('knowledge_points'),
    questions: count('questions'),
    flashcards: count('flashcards'),
    attempts: count('attempts'),
    wrongAnswers: count('wrong_answers'),
    reviewState: count('review_state'),
    reviewLogs: count('review_logs'),
    documentAssets: count('document_assets'),
  };
}

function totalCount(counts: BackupCounts): number {
  return Object.values(counts).reduce((sum, value) => sum + value, 0);
}

function parseBackup(raw: unknown): ValidatedBackup {
  const root = asObject(raw, '备份文件');
  if (root.format !== 'learnbase-backup') fail('不是 LearnBase 备份文件。');

  const version = asInt(root.version, 'version');
  if (version !== 1 && version !== 2 && version !== 3) {
    fail(`不支持的备份版本：${version}。`);
  }
  const exportedAt = asString(root.exportedAt, 'exportedAt');

  const documents = asArray(root.documents, 'documents').map((item, index): DocumentRow => {
    const row = asObject(item, `documents[${index}]`);
    return {
      id: asInt(row.id, `documents[${index}].id`),
      filename: asString(row.filename, `documents[${index}].filename`),
      mime: asString(row.mime, `documents[${index}].mime`),
      size: asInt(row.size, `documents[${index}].size`),
      filePath: asOptionalString(row.filePath, `documents[${index}].filePath`),
      status: asString(row.status, `documents[${index}].status`),
      groupAlias: asOptionalString(row.groupAlias, `documents[${index}].groupAlias`),
      createdAt: asString(row.createdAt, `documents[${index}].createdAt`),
    };
  });

  const rawPassages = asArray(root.rawPassages, 'rawPassages').map((item, index): PassageRow => {
    const row = asObject(item, `rawPassages[${index}]`);
    return {
      id: asInt(row.id, `rawPassages[${index}].id`),
      documentId: asInt(row.documentId, `rawPassages[${index}].documentId`),
      ordinal: asInt(row.ordinal, `rawPassages[${index}].ordinal`),
      content: asString(row.content, `rawPassages[${index}].content`),
      location: asString(row.location, `rawPassages[${index}].location`),
    };
  });

  const knowledgePoints = asArray(root.knowledgePoints, 'knowledgePoints').map(
    (item, index): KnowledgeRow => {
      const row = asObject(item, `knowledgePoints[${index}]`);
      return {
        id: asInt(row.id, `knowledgePoints[${index}].id`),
        documentId: asInt(row.documentId, `knowledgePoints[${index}].documentId`),
        ordinal: asInt(row.ordinal, `knowledgePoints[${index}].ordinal`),
        title: asString(row.title, `knowledgePoints[${index}].title`),
        content: asString(row.content, `knowledgePoints[${index}].content`),
        location: asString(row.location, `knowledgePoints[${index}].location`),
        status: asString(row.status, `knowledgePoints[${index}].status`),
        createdAt: asString(row.createdAt, `knowledgePoints[${index}].createdAt`),
      };
    },
  );

  const questions = asArray(root.questions, 'questions').map((item, index): QuestionRow => {
    const row = asObject(item, `questions[${index}]`);
    return {
      id: asInt(row.id, `questions[${index}].id`),
      documentId: asInt(row.documentId, `questions[${index}].documentId`),
      knowledgePointId: asOptionalInt(row.knowledgePointId, `questions[${index}].knowledgePointId`),
      type: asString(row.type, `questions[${index}].type`),
      stem: asString(row.stem, `questions[${index}].stem`),
      options: asOptionalString(row.options, `questions[${index}].options`),
      answer: asString(row.answer, `questions[${index}].answer`),
      explanation: asOptionalString(row.explanation, `questions[${index}].explanation`),
      location: asString(row.location, `questions[${index}].location`),
      status: asString(row.status, `questions[${index}].status`),
      favorited: asInt(row.favorited ?? 0, `questions[${index}].favorited`),
      createdAt: asString(row.createdAt, `questions[${index}].createdAt`),
    };
  });

  const flashcards = asArray(root.flashcards, 'flashcards').map((item, index): FlashcardRow => {
    const row = asObject(item, `flashcards[${index}]`);
    return {
      id: asInt(row.id, `flashcards[${index}].id`),
      type: asString(row.type, `flashcards[${index}].type`),
      sourceKind: asString(row.sourceKind, `flashcards[${index}].sourceKind`),
      sourceId: asOptionalInt(row.sourceId, `flashcards[${index}].sourceId`),
      front: asString(row.front, `flashcards[${index}].front`),
      back: asString(row.back, `flashcards[${index}].back`),
      note: asOptionalString(row.note, `flashcards[${index}].note`),
      createdAt: asString(row.createdAt, `flashcards[${index}].createdAt`),
    };
  });

  const attempts = asArray(root.attempts, 'attempts').map((item, index): AttemptRow => {
    const row = asObject(item, `attempts[${index}]`);
    return {
      id: asInt(row.id, `attempts[${index}].id`),
      questionId: asInt(row.questionId, `attempts[${index}].questionId`),
      documentId: asInt(row.documentId, `attempts[${index}].documentId`),
      answer: asString(row.answer, `attempts[${index}].answer`),
      isCorrect: asInt(row.isCorrect, `attempts[${index}].isCorrect`),
      gradedBy: asString(row.gradedBy, `attempts[${index}].gradedBy`),
      createdAt: asString(row.createdAt, `attempts[${index}].createdAt`),
    };
  });

  const wrongAnswers = asArray(root.wrongAnswers, 'wrongAnswers').map(
    (item, index): WrongAnswerRow => {
      const row = asObject(item, `wrongAnswers[${index}]`);
      return {
        id: asInt(row.id, `wrongAnswers[${index}].id`),
        questionId: asInt(row.questionId, `wrongAnswers[${index}].questionId`),
        documentId: asInt(row.documentId, `wrongAnswers[${index}].documentId`),
        wrongCount: asInt(row.wrongCount, `wrongAnswers[${index}].wrongCount`),
        lastAnswer: asString(row.lastAnswer, `wrongAnswers[${index}].lastAnswer`),
        firstWrongAt: asString(row.firstWrongAt, `wrongAnswers[${index}].firstWrongAt`),
        lastWrongAt: asString(row.lastWrongAt, `wrongAnswers[${index}].lastWrongAt`),
      };
    },
  );

  const reviewState = asArray(root.reviewState, 'reviewState').map(
    (item, index): ReviewStateRow => {
      const row = asObject(item, `reviewState[${index}]`);
      return {
        id: asInt(row.id, `reviewState[${index}].id`),
        itemType: asString(row.itemType, `reviewState[${index}].itemType`),
        itemId: asInt(row.itemId, `reviewState[${index}].itemId`),
        ease: asNumber(row.ease, `reviewState[${index}].ease`),
        intervalDays: asNumber(row.intervalDays, `reviewState[${index}].intervalDays`),
        reps: asInt(row.reps, `reviewState[${index}].reps`),
        lapses: asInt(row.lapses, `reviewState[${index}].lapses`),
        dueAt: asString(row.dueAt, `reviewState[${index}].dueAt`),
        lastReviewedAt: asOptionalString(row.lastReviewedAt, `reviewState[${index}].lastReviewedAt`),
      };
    },
  );

  const reviewLogs = Array.isArray(root.reviewLogs)
    ? root.reviewLogs.map((item, index): ReviewLogRow => {
        const row = asObject(item, `reviewLogs[${index}]`);
        const grade = asInt(row.grade, `reviewLogs[${index}].grade`);
        if (grade < 2 || grade > 5) fail(`reviewLogs[${index}].grade 必须是 2–5。`);
        const wasNew = asInt(row.wasNew, `reviewLogs[${index}].wasNew`);
        if (wasNew !== 0 && wasNew !== 1) fail(`reviewLogs[${index}].wasNew 必须是 0 或 1。`);
        return {
          id: asInt(row.id, `reviewLogs[${index}].id`),
          itemType: asString(row.itemType, `reviewLogs[${index}].itemType`),
          itemId: asInt(row.itemId, `reviewLogs[${index}].itemId`),
          grade,
          wasNew,
          easeBefore: asNumber(row.easeBefore, `reviewLogs[${index}].easeBefore`),
          intervalBefore: asNumber(row.intervalBefore, `reviewLogs[${index}].intervalBefore`),
          repsBefore: asInt(row.repsBefore, `reviewLogs[${index}].repsBefore`),
          lapsesBefore: asInt(row.lapsesBefore, `reviewLogs[${index}].lapsesBefore`),
          easeAfter: asNumber(row.easeAfter, `reviewLogs[${index}].easeAfter`),
          intervalAfter: asNumber(row.intervalAfter, `reviewLogs[${index}].intervalAfter`),
          repsAfter: asInt(row.repsAfter, `reviewLogs[${index}].repsAfter`),
          lapsesAfter: asInt(row.lapsesAfter, `reviewLogs[${index}].lapsesAfter`),
          dueAfter: asString(row.dueAfter, `reviewLogs[${index}].dueAfter`),
          reviewedAt: asString(row.reviewedAt, `reviewLogs[${index}].reviewedAt`),
        };
      })
    : [];

  const documentAssets = asArray(root.documentAssets, 'documentAssets').map(
    (item, index): AssetRow => {
      const row = asObject(item, `documentAssets[${index}]`);
      return {
        id: asInt(row.id, `documentAssets[${index}].id`),
        documentId: asInt(row.documentId, `documentAssets[${index}].documentId`),
        slide: asInt(row.slide, `documentAssets[${index}].slide`),
        name: asString(row.name, `documentAssets[${index}].name`),
        filePath: asOptionalString(row.filePath, `documentAssets[${index}].filePath`),
        bbox: asOptionalString(row.bbox, `documentAssets[${index}].bbox`),
        createdAt: asString(row.createdAt, `documentAssets[${index}].createdAt`),
      };
    },
  );

  const settings = Array.isArray(root.settings)
    ? root.settings.map((item, index): SettingRow => {
        const row = asObject(item, `settings[${index}]`);
        return {
          key: asString(row.key, `settings[${index}].key`),
          value: typeof row.value === 'string' ? row.value : fail(`settings[${index}].value 必须是字符串。`),
        };
      })
    : [];

  const documentIds = uniqueIds(documents, 'documents');
  uniqueIds(rawPassages, 'rawPassages');
  const knowledgeIds = uniqueIds(knowledgePoints, 'knowledgePoints');
  const questionIds = uniqueIds(questions, 'questions');
  const flashcardIds = uniqueIds(flashcards, 'flashcards');
  uniqueIds(attempts, 'attempts');
  const wrongIds = uniqueIds(wrongAnswers, 'wrongAnswers');
  uniqueIds(reviewState, 'reviewState');
  uniqueIds(reviewLogs, 'reviewLogs');
  uniqueIds(documentAssets, 'documentAssets');

  for (const row of rawPassages) {
    if (!documentIds.has(row.documentId)) fail(`rawPassages 引用了不存在的文档 ${row.documentId}。`);
  }
  for (const row of knowledgePoints) {
    if (!documentIds.has(row.documentId)) fail(`knowledgePoints 引用了不存在的文档 ${row.documentId}。`);
  }
  for (const row of questions) {
    if (!documentIds.has(row.documentId)) fail(`questions 引用了不存在的文档 ${row.documentId}。`);
    if (row.knowledgePointId !== null && !knowledgeIds.has(row.knowledgePointId)) {
      fail(`questions 引用了不存在的知识点 ${row.knowledgePointId}。`);
    }
  }
  for (const row of attempts) {
    if (!questionIds.has(row.questionId)) fail(`attempts 引用了不存在的习题 ${row.questionId}。`);
    if (!documentIds.has(row.documentId)) fail(`attempts 引用了不存在的文档 ${row.documentId}。`);
  }
  for (const row of wrongAnswers) {
    if (!questionIds.has(row.questionId)) fail(`wrongAnswers 引用了不存在的习题 ${row.questionId}。`);
    if (!documentIds.has(row.documentId)) fail(`wrongAnswers 引用了不存在的文档 ${row.documentId}。`);
  }
  for (const row of documentAssets) {
    if (!documentIds.has(row.documentId)) fail(`documentAssets 引用了不存在的文档 ${row.documentId}。`);
  }

  const reviewKeys = new Set<string>();
  const wrongToQuestion = new Map(wrongAnswers.map((row) => [row.id, row.questionId]));
  for (const row of reviewState) {
    if (
      row.itemType !== 'flashcard' &&
      row.itemType !== 'question' &&
      row.itemType !== 'wrong_question'
    ) {
      fail(`reviewState 包含未知类型：${row.itemType}。`);
    }
    if (row.itemType === 'flashcard' && !flashcardIds.has(row.itemId)) {
      fail(`reviewState 引用了不存在的闪卡 ${row.itemId}。`);
    }
    if (row.itemType === 'question' && !questionIds.has(row.itemId)) {
      fail(`reviewState 引用了不存在的题目 ${row.itemId}。`);
    }
    if (row.itemType === 'wrong_question') {
      if (!wrongIds.has(row.itemId)) {
        fail(`reviewState 引用了不存在的错题 ${row.itemId}。`);
      }
      if (!wrongToQuestion.has(row.itemId)) {
        fail(`旧版错题复习状态无法映射到题目 ${row.itemId}。`);
      }
    }

    // 旧版 wrong_question 在恢复时统一转换为 question（question_id）。
    const normalizedType = row.itemType === 'wrong_question' ? 'question' : row.itemType;
    const normalizedId =
      row.itemType === 'wrong_question' ? wrongToQuestion.get(row.itemId)! : row.itemId;
    const key = `${normalizedType}:${normalizedId}`;
    if (reviewKeys.has(key)) fail(`reviewState 存在重复项：${key}。`);
    reviewKeys.add(key);
  }

  // 评分流水只引用闪卡/题目；旧版备份没有该字段时按空数组处理。
  for (const row of reviewLogs) {
    if (row.itemType !== 'flashcard' && row.itemType !== 'question') {
      fail(`reviewLogs 包含未知类型：${row.itemType}。`);
    }
    if (row.itemType === 'flashcard' && !flashcardIds.has(row.itemId)) {
      fail(`reviewLogs 引用了不存在的闪卡 ${row.itemId}。`);
    }
    if (row.itemType === 'question' && !questionIds.has(row.itemId)) {
      fail(`reviewLogs 引用了不存在的题目 ${row.itemId}。`);
    }
  }

  const sourceKeys = new Set<string>();
  for (const row of flashcards) {
    if (row.type !== 'knowledge' && row.type !== 'wrong' && row.type !== 'memory') {
      fail(`flashcards 包含未知类型：${row.type}。`);
    }
    if (row.sourceKind !== 'knowledge_point' && row.sourceKind !== 'wrong_answer' && row.sourceKind !== 'memory') {
      fail(`flashcards 包含未知来源：${row.sourceKind}。`);
    }
    if (row.sourceId !== null) {
      if (row.sourceKind === 'knowledge_point' && !knowledgeIds.has(row.sourceId)) {
        fail(`flashcards 引用了不存在的知识点 ${row.sourceId}。`);
      }
      if (row.sourceKind === 'wrong_answer' && !wrongIds.has(row.sourceId)) {
        fail(`flashcards 引用了不存在的错题 ${row.sourceId}。`);
      }
      const key = `${row.sourceKind}:${row.sourceId}`;
      if (sourceKeys.has(key)) fail(`flashcards 存在重复来源：${key}。`);
      sourceKeys.add(key);
    }
  }

  return {
    version,
    exportedAt,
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

function buildCounts(backup: ValidatedBackup): BackupCounts {
  return {
    documents: backup.documents.length,
    rawPassages: backup.rawPassages.length,
    knowledgePoints: backup.knowledgePoints.length,
    questions: backup.questions.length,
    flashcards: backup.flashcards.length,
    attempts: backup.attempts.length,
    wrongAnswers: backup.wrongAnswers.length,
    reviewState: backup.reviewState.length,
    reviewLogs: backup.reviewLogs.length,
    documentAssets: backup.documentAssets.length,
  };
}

type MergePlan = {
  summary: MergeSummary;
  documentIds: Set<number>;
  knowledgeIds: Set<number>;
  questionIds: Set<number>;
  wrongIds: Set<number>;
  flashcardIds: Set<number>;
  reviewStateIds: Set<number>;
  reviewLogIds: Set<number>;
};

/**
 * 合并计划：只追加「当前库中不存在的资料」（按 filename + size 判定）。
 * 已存在资料整棵子树跳过；记忆闪卡按 front/back/note 去重后追加。
 */
function buildMergePlan(backup: ValidatedBackup): MergePlan {
  const db = getDb();
  const existingDocKeys = new Set(
    (
      db.prepare('SELECT filename, size FROM documents').all() as Array<{
        filename: string;
        size: number;
      }>
    ).map((row) => `${row.filename}\u0000${row.size}`),
  );

  const documentIds = new Set<number>();
  const seenDocKeys = new Set<string>();
  for (const document of backup.documents) {
    const key = `${document.filename}\u0000${document.size}`;
    if (existingDocKeys.has(key) || seenDocKeys.has(key)) continue;
    seenDocKeys.add(key);
    documentIds.add(document.id);
  }

  const knowledgeIds = new Set(
    backup.knowledgePoints
      .filter((row) => documentIds.has(row.documentId))
      .map((row) => row.id),
  );
  const questionIds = new Set(
    backup.questions.filter((row) => documentIds.has(row.documentId)).map((row) => row.id),
  );
  const wrongIds = new Set(
    backup.wrongAnswers
      .filter((row) => questionIds.has(row.questionId))
      .map((row) => row.id),
  );

  const existingMemory = new Set(
    (
      db
        .prepare("SELECT front, back, COALESCE(note, '') AS note FROM flashcards WHERE type = 'memory'")
        .all() as Array<{ front: string; back: string; note: string }>
    ).map((row) => `${row.front}\u0000${row.back}\u0000${row.note}`),
  );

  const flashcardIds = new Set<number>();
  const memorySeen = new Set<string>();
  let memorySkipped = 0;
  for (const card of backup.flashcards) {
    if (card.sourceKind === 'knowledge_point' && card.sourceId !== null) {
      if (knowledgeIds.has(card.sourceId)) flashcardIds.add(card.id);
      continue;
    }
    if (card.sourceKind === 'wrong_answer' && card.sourceId !== null) {
      if (wrongIds.has(card.sourceId)) flashcardIds.add(card.id);
      continue;
    }
    if (card.type === 'memory') {
      const key = `${card.front}\u0000${card.back}\u0000${card.note ?? ''}`;
      if (existingMemory.has(key) || memorySeen.has(key)) {
        memorySkipped += 1;
        continue;
      }
      memorySeen.add(key);
      flashcardIds.add(card.id);
    }
  }

  const wrongToQuestion = new Map(backup.wrongAnswers.map((row) => [row.id, row.questionId]));
  const stateIncluded = (itemType: string, itemId: number): boolean => {
    if (itemType === 'flashcard') return flashcardIds.has(itemId);
    if (itemType === 'question') return questionIds.has(itemId);
    if (itemType === 'wrong_question') {
      const questionId = wrongToQuestion.get(itemId);
      return questionId !== undefined && questionIds.has(questionId);
    }
    return false;
  };
  const reviewStateIds = new Set(
    backup.reviewState.filter((row) => stateIncluded(row.itemType, row.itemId)).map((row) => row.id),
  );
  const reviewLogIds = new Set(
    backup.reviewLogs
      .filter((row) => stateIncluded(row.itemType, row.itemId))
      .map((row) => row.id),
  );

  return {
    summary: {
      documentsAdded: documentIds.size,
      documentsSkipped: backup.documents.length - documentIds.size,
      knowledgePointsAdded: knowledgeIds.size,
      questionsAdded: questionIds.size,
      flashcardsAdded: flashcardIds.size,
      memoryFlashcardsSkipped: memorySkipped,
      attemptsAdded: backup.attempts.filter((row) => questionIds.has(row.questionId)).length,
      wrongAnswersAdded: wrongIds.size,
      reviewStatesAdded: reviewStateIds.size,
      reviewLogsAdded: reviewLogIds.size,
    },
    documentIds,
    knowledgeIds,
    questionIds,
    wrongIds,
    flashcardIds,
    reviewStateIds,
    reviewLogIds,
  };
}

function snapshotBeforeRestore(): string | null {
  try {
    const dir = path.join(process.cwd(), 'data', 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, `pre-restore-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify(buildLearningBackup(), null, 2), 'utf8');
    return path.relative(process.cwd(), file);
  } catch {
    return null;
  }
}

/** 只校验并生成预览，不写库。 */
export function previewBackup(
  raw: unknown,
  mode: 'replace' | 'merge' = 'replace',
): BackupPreview {
  const backup = parseBackup(raw);
  const counts = buildCounts(backup);
  const existing = tableCounts();
  const warnings: string[] = [];
  const merge = mode === 'merge' ? buildMergePlan(backup).summary : undefined;

  if (mode === 'merge') {
    warnings.push('合并只追加当前库中不存在的资料，不修改或删除已有数据；已存在的同文件名+大小资料会整份跳过。');
    if (merge && merge.documentsAdded === 0) {
      warnings.push('备份中没有可追加的新资料（记忆闪卡仍会按去重规则合并）。');
    }
  } else if (totalCount(existing) > 0) {
    warnings.push('恢复会覆盖并清空当前学习数据（保留本机 API Key 与 MinerU Token）。');
  }
  if (backup.version === 1) {
    warnings.push('旧版备份不含原文件路径，恢复后原件预览可能不可用。');
  }
  const missingFilePaths = backup.documents.filter((row) => !row.filePath).length;
  if (missingFilePaths > 0) {
    warnings.push(`有 ${missingFilePaths} 份资料没有文件路径，恢复后原件预览可能不可用。`);
  }

  return {
    format: 'learnbase-backup',
    version: backup.version,
    exportedAt: backup.exportedAt,
    mode,
    counts,
    existing,
    hasExisting: totalCount(existing) > 0,
    warnings,
    ...(merge ? { merge } : {}),
  };
}

/** 覆盖恢复：清空学习数据后按备份重建；保留 settings 中的密钥配置。 */
export function restoreBackup(raw: unknown): {
  counts: BackupCounts;
  preview: BackupPreview;
  snapshotPath: string | null;
} {
  const backup = parseBackup(raw);
  const preview = previewBackup(raw, 'replace');
  const snapshotPath = snapshotBeforeRestore();
  const db = getDb();

  const run = db.transaction(() => {
    db.exec(`
      DELETE FROM review_logs;
      DELETE FROM review_state;
      DELETE FROM attempts;
      DELETE FROM wrong_answers;
      DELETE FROM flashcards;
      DELETE FROM questions;
      DELETE FROM knowledge_points;
      DELETE FROM raw_passages;
      DELETE FROM document_assets;
      DELETE FROM documents;
    `);

    const insertDocument = db.prepare(
      `INSERT INTO documents (id, filename, mime, size, file_path, status, group_alias, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.documents) {
      insertDocument.run(
        row.id,
        row.filename,
        row.mime,
        row.size,
        row.filePath,
        row.status,
        row.groupAlias,
        row.createdAt,
      );
    }

    const insertPassage = db.prepare(
      `INSERT INTO raw_passages (id, document_id, ordinal, content, location)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const row of backup.rawPassages) {
      insertPassage.run(row.id, row.documentId, row.ordinal, row.content, row.location);
    }

    const insertKnowledge = db.prepare(
      `INSERT INTO knowledge_points
         (id, document_id, ordinal, title, content, location, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.knowledgePoints) {
      insertKnowledge.run(
        row.id,
        row.documentId,
        row.ordinal,
        row.title,
        row.content,
        row.location,
        row.status,
        row.createdAt,
      );
    }

    const insertQuestion = db.prepare(
      `INSERT INTO questions
         (id, document_id, knowledge_point_id, type, stem, options, answer, explanation, location,
          status, favorited, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.questions) {
      insertQuestion.run(
        row.id,
        row.documentId,
        row.knowledgePointId,
        row.type,
        row.stem,
        row.options,
        row.answer,
        row.explanation,
        row.location,
        row.status,
        row.favorited,
        row.createdAt,
      );
    }

    const insertFlashcard = db.prepare(
      `INSERT INTO flashcards (id, type, source_kind, source_id, front, back, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.flashcards) {
      insertFlashcard.run(
        row.id,
        row.type,
        row.sourceKind,
        row.sourceId,
        row.front,
        row.back,
        row.note,
        row.createdAt,
      );
    }

    const insertAttempt = db.prepare(
      `INSERT INTO attempts (id, question_id, document_id, answer, is_correct, graded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.attempts) {
      insertAttempt.run(
        row.id,
        row.questionId,
        row.documentId,
        row.answer,
        row.isCorrect,
        row.gradedBy,
        row.createdAt,
      );
    }

    const insertWrong = db.prepare(
      `INSERT INTO wrong_answers
         (id, question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.wrongAnswers) {
      insertWrong.run(
        row.id,
        row.questionId,
        row.documentId,
        row.wrongCount,
        row.lastAnswer,
        row.firstWrongAt,
        row.lastWrongAt,
      );
    }

    const insertReview = db.prepare(
      `INSERT INTO review_state
         (id, item_type, item_id, ease, interval_days, reps, lapses, due_at, last_reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const wrongToQuestion = new Map(backup.wrongAnswers.map((row) => [row.id, row.questionId]));
    for (const row of backup.reviewState) {
      const itemType = row.itemType === 'wrong_question' ? 'question' : row.itemType;
      const itemId =
        row.itemType === 'wrong_question'
          ? wrongToQuestion.get(row.itemId) ?? row.itemId
          : row.itemId;
      insertReview.run(
        row.id,
        itemType,
        itemId,
        row.ease,
        row.intervalDays,
        row.reps,
        row.lapses,
        row.dueAt,
        row.lastReviewedAt,
      );
    }

    const insertReviewLog = db.prepare(
      `INSERT INTO review_logs
         (id, item_type, item_id, grade, was_new,
          ease_before, interval_before, reps_before, lapses_before,
          ease_after, interval_after, reps_after, lapses_after, due_after, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.reviewLogs) {
      insertReviewLog.run(
        row.id,
        row.itemType,
        row.itemId,
        row.grade,
        row.wasNew,
        row.easeBefore,
        row.intervalBefore,
        row.repsBefore,
        row.lapsesBefore,
        row.easeAfter,
        row.intervalAfter,
        row.repsAfter,
        row.lapsesAfter,
        row.dueAfter,
        row.reviewedAt,
      );
    }

    const insertAsset = db.prepare(
      `INSERT INTO document_assets
         (id, document_id, slide, name, file_path, bbox, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.documentAssets) {
      insertAsset.run(
        row.id,
        row.documentId,
        row.slide,
        row.name,
        row.filePath,
        row.bbox,
        row.createdAt,
      );
    }

    // 恢复复习上限：优先分项键；旧备份只有单一上限时，同时应用到到期卡与新卡。
    const settingsByKey = new Map(backup.settings.map((row) => [row.key, row.value]));
    const legacyLimit = settingsByKey.get(LEGACY_REVIEW_LIMIT_KEY);
    const restoreLimit = (key: string, raw: string | undefined) => {
      const parsed = Number.parseInt(raw ?? '', 10);
      if (!Number.isInteger(parsed) || parsed <= 0) return;
      db.prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ).run(key, String(parsed));
    };
    restoreLimit(REVIEW_DUE_LIMIT_KEY, settingsByKey.get(REVIEW_DUE_LIMIT_KEY) ?? legacyLimit);
    restoreLimit(REVIEW_NEW_LIMIT_KEY, settingsByKey.get(REVIEW_NEW_LIMIT_KEY) ?? legacyLimit);
  });

  run();
  return { counts: buildCounts(backup), preview, snapshotPath };
}

/**
 * 合并追加：只导入当前库中不存在的资料（filename + size 去重），
 * 已有资料整棵子树跳过；记忆闪卡按 front/back/note 去重。全部写入在一个事务内完成。
 */
export function mergeBackup(raw: unknown): {
  counts: BackupCounts;
  preview: BackupPreview;
  summary: MergeSummary;
} {
  const backup = parseBackup(raw);
  const preview = previewBackup(raw, 'merge');
  const db = getDb();
  let summary: MergeSummary = preview.merge ?? buildMergePlan(backup).summary;
  let insertedPassages = 0;
  let insertedAssets = 0;

  const run = db.transaction(() => {
    const plan = buildMergePlan(backup);
    summary = plan.summary;

    const documentMap = new Map<number, number>();
    const insertDocument = db.prepare(
      `INSERT INTO documents (filename, mime, size, file_path, status, group_alias, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.documents) {
      if (!plan.documentIds.has(row.id)) continue;
      const info = insertDocument.run(
        row.filename,
        row.mime,
        row.size,
        row.filePath,
        row.status,
        row.groupAlias,
        row.createdAt,
      );
      documentMap.set(row.id, Number(info.lastInsertRowid));
    }

    const insertPassage = db.prepare(
      `INSERT INTO raw_passages (document_id, ordinal, content, location) VALUES (?, ?, ?, ?)`,
    );
    for (const row of backup.rawPassages) {
      const documentId = documentMap.get(row.documentId);
      if (!documentId) continue;
      insertPassage.run(documentId, row.ordinal, row.content, row.location);
      insertedPassages += 1;
    }

    const knowledgeMap = new Map<number, number>();
    const insertKnowledge = db.prepare(
      `INSERT INTO knowledge_points
         (document_id, ordinal, title, content, location, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.knowledgePoints) {
      if (!plan.knowledgeIds.has(row.id)) continue;
      const documentId = documentMap.get(row.documentId);
      if (!documentId) continue;
      const info = insertKnowledge.run(
        documentId,
        row.ordinal,
        row.title,
        row.content,
        row.location,
        row.status,
        row.createdAt,
      );
      knowledgeMap.set(row.id, Number(info.lastInsertRowid));
    }

    const questionMap = new Map<number, number>();
    const insertQuestion = db.prepare(
      `INSERT INTO questions
         (document_id, knowledge_point_id, type, stem, options, answer, explanation,
          location, status, favorited, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.questions) {
      if (!plan.questionIds.has(row.id)) continue;
      const documentId = documentMap.get(row.documentId);
      if (!documentId) continue;
      const info = insertQuestion.run(
        documentId,
        row.knowledgePointId === null ? null : (knowledgeMap.get(row.knowledgePointId) ?? null),
        row.type,
        row.stem,
        row.options,
        row.answer,
        row.explanation,
        row.location,
        row.status,
        row.favorited,
        row.createdAt,
      );
      questionMap.set(row.id, Number(info.lastInsertRowid));
    }

    const insertAsset = db.prepare(
      `INSERT INTO document_assets
         (document_id, slide, name, file_path, bbox, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.documentAssets) {
      const documentId = documentMap.get(row.documentId);
      if (!documentId) continue;
      insertAsset.run(documentId, row.slide, row.name, row.filePath, row.bbox, row.createdAt);
      insertedAssets += 1;
    }

    const insertAttempt = db.prepare(
      `INSERT INTO attempts (question_id, document_id, answer, is_correct, graded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.attempts) {
      const questionId = questionMap.get(row.questionId);
      const documentId = documentMap.get(row.documentId);
      if (!questionId || !documentId) continue;
      insertAttempt.run(
        questionId,
        documentId,
        row.answer,
        row.isCorrect,
        row.gradedBy,
        row.createdAt,
      );
    }

    const wrongMap = new Map<number, number>();
    const insertWrong = db.prepare(
      `INSERT INTO wrong_answers
         (question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.wrongAnswers) {
      if (!plan.wrongIds.has(row.id)) continue;
      const questionId = questionMap.get(row.questionId);
      const documentId = documentMap.get(row.documentId);
      if (!questionId || !documentId) continue;
      const info = insertWrong.run(
        questionId,
        documentId,
        row.wrongCount,
        row.lastAnswer,
        row.firstWrongAt,
        row.lastWrongAt,
      );
      wrongMap.set(row.id, Number(info.lastInsertRowid));
    }

    const flashcardMap = new Map<number, number>();
    const insertFlashcard = db.prepare(
      `INSERT INTO flashcards (type, source_kind, source_id, front, back, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.flashcards) {
      if (!plan.flashcardIds.has(row.id)) continue;
      let sourceId: number | null = null;
      if (row.sourceKind === 'knowledge_point' && row.sourceId !== null) {
        sourceId = knowledgeMap.get(row.sourceId) ?? null;
      } else if (row.sourceKind === 'wrong_answer' && row.sourceId !== null) {
        sourceId = wrongMap.get(row.sourceId) ?? null;
      }
      if (row.sourceKind !== 'memory' && sourceId === null) continue;
      const info = insertFlashcard.run(
        row.type,
        row.sourceKind,
        sourceId,
        row.front,
        row.back,
        row.note,
        row.createdAt,
      );
      flashcardMap.set(row.id, Number(info.lastInsertRowid));
    }

    const insertReview = db.prepare(
      `INSERT INTO review_state
         (item_type, item_id, ease, interval_days, reps, lapses, due_at, last_reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const wrongToQuestion = new Map(backup.wrongAnswers.map((row) => [row.id, row.questionId]));
    for (const row of backup.reviewState) {
      if (!plan.reviewStateIds.has(row.id)) continue;
      const itemType = row.itemType === 'wrong_question' ? 'question' : row.itemType;
      const oldItemId =
        row.itemType === 'wrong_question'
          ? wrongToQuestion.get(row.itemId) ?? row.itemId
          : row.itemId;
      const itemId =
        itemType === 'question' ? questionMap.get(oldItemId) : flashcardMap.get(oldItemId);
      if (!itemId) continue;
      insertReview.run(
        itemType,
        itemId,
        row.ease,
        row.intervalDays,
        row.reps,
        row.lapses,
        row.dueAt,
        row.lastReviewedAt,
      );
    }

    const insertReviewLog = db.prepare(
      `INSERT INTO review_logs
         (item_type, item_id, grade, was_new,
          ease_before, interval_before, reps_before, lapses_before,
          ease_after, interval_after, reps_after, lapses_after, due_after, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of backup.reviewLogs) {
      if (!plan.reviewLogIds.has(row.id)) continue;
      const itemId =
        row.itemType === 'question'
          ? questionMap.get(row.itemId)
          : flashcardMap.get(row.itemId);
      if (!itemId) continue;
      insertReviewLog.run(
        row.itemType,
        itemId,
        row.grade,
        row.wasNew,
        row.easeBefore,
        row.intervalBefore,
        row.repsBefore,
        row.lapsesBefore,
        row.easeAfter,
        row.intervalAfter,
        row.repsAfter,
        row.lapsesAfter,
        row.dueAfter,
        row.reviewedAt,
      );
    }

    // 合并模式只补齐缺失的复习上限，不覆盖本机已有配置与密钥。
    const settingsByKey = new Map(backup.settings.map((row) => [row.key, row.value]));
    const existingKeys = new Set(
      (db.prepare('SELECT key FROM settings').all() as Array<{ key: string }>).map(
        (row) => row.key,
      ),
    );
    const legacyLimit = settingsByKey.get(LEGACY_REVIEW_LIMIT_KEY);
    const fillLimit = (key: string, raw: string | undefined) => {
      if (existingKeys.has(key)) return;
      const parsed = Number.parseInt(raw ?? '', 10);
      if (!Number.isInteger(parsed) || parsed <= 0) return;
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, String(parsed));
    };
    fillLimit(REVIEW_DUE_LIMIT_KEY, settingsByKey.get(REVIEW_DUE_LIMIT_KEY) ?? legacyLimit);
    fillLimit(REVIEW_NEW_LIMIT_KEY, settingsByKey.get(REVIEW_NEW_LIMIT_KEY) ?? legacyLimit);
  });

  run();

  const counts: BackupCounts = {
    documents: summary.documentsAdded,
    rawPassages: insertedPassages,
    knowledgePoints: summary.knowledgePointsAdded,
    questions: summary.questionsAdded,
    flashcards: summary.flashcardsAdded,
    attempts: summary.attemptsAdded,
    wrongAnswers: summary.wrongAnswersAdded,
    reviewState: summary.reviewStatesAdded,
    reviewLogs: summary.reviewLogsAdded,
    documentAssets: insertedAssets,
  };

  return { counts, preview: { ...preview, merge: summary }, summary };
}
