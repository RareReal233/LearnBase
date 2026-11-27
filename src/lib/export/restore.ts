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

export type MergeDocumentPlan = {
  filename: string;
  action: 'add' | 'merge' | 'skip';
  knowledgePointsAdded: number;
  questionsAdded: number;
  flashcardsAdded: number;
};

export type MergeSummary = {
  documentsAdded: number;
  documentsMatched: number;
  documentsSkipped: number;
  documents: MergeDocumentPlan[];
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

type MergeEntry = { existingId?: number; skip?: boolean };

type MergePlan = {
  summary: MergeSummary;
  documentEntries: Map<number, { action: 'add' | 'merge' | 'skip'; existingId?: number }>;
  knowledgeEntries: Map<number, MergeEntry>;
  questionEntries: Map<number, MergeEntry>;
  wrongEntries: Map<number, MergeEntry>;
  flashcardEntries: Map<number, MergeEntry>;
  reviewStateIds: Set<number>;
  reviewLogIds: Set<number>;
};

/**
 * 合并计划：
 * - 资料按 filename + size 匹配：不存在则整份新增；已存在则复用并补充缺失内容；
 * - 知识点按 document + title + location、习题按 document + type + stem + location 匹配；
 * - 记忆闪卡按 front/back/note 去重；复习状态与日志只补缺失或未出现过的记录。
 */
function buildMergePlan(backup: ValidatedBackup): MergePlan {
  const db = getDb();
  const existingDocs = db
    .prepare('SELECT id, filename, size FROM documents')
    .all() as Array<{ id: number; filename: string; size: number }>;
  const existingDocKeys = new Map(
    existingDocs.map((row) => [`${row.filename}\u0000${row.size}`, row.id]),
  );

  const documentEntries: MergePlan['documentEntries'] = new Map();
  const detailByOldDoc = new Map<number, MergeDocumentPlan>();
  const seenDocKeys = new Set<string>();
  let documentsAdded = 0;
  let documentsMatched = 0;
  let documentsSkipped = 0;

  for (const document of backup.documents) {
    const key = `${document.filename}\u0000${document.size}`;
    if (seenDocKeys.has(key)) {
      documentEntries.set(document.id, { action: 'skip' });
      detailByOldDoc.set(document.id, {
        filename: document.filename,
        action: 'skip',
        knowledgePointsAdded: 0,
        questionsAdded: 0,
        flashcardsAdded: 0,
      });
      documentsSkipped += 1;
      continue;
    }
    seenDocKeys.add(key);
    const existingId = existingDocKeys.get(key);
    if (existingId) {
      documentEntries.set(document.id, { action: 'merge', existingId });
      documentsMatched += 1;
      detailByOldDoc.set(document.id, {
        filename: document.filename,
        action: 'merge',
        knowledgePointsAdded: 0,
        questionsAdded: 0,
        flashcardsAdded: 0,
      });
    } else {
      documentEntries.set(document.id, { action: 'add' });
      documentsAdded += 1;
      detailByOldDoc.set(document.id, {
        filename: document.filename,
        action: 'add',
        knowledgePointsAdded: 0,
        questionsAdded: 0,
        flashcardsAdded: 0,
      });
    }
  }

  // 已有数据的自然键索引（仅用于复用资料的补充合并）。
  const existingKp = new Map<string, number>();
  for (const row of db
    .prepare('SELECT id, document_id AS documentId, title, location FROM knowledge_points')
    .all() as Array<{ id: number; documentId: number; title: string; location: string }>) {
    existingKp.set(`${row.documentId}\u0000${row.title}\u0000${row.location}`, row.id);
  }
  const existingQuestion = new Map<string, number>();
  for (const row of db
    .prepare('SELECT id, document_id AS documentId, type, stem, location FROM questions')
    .all() as Array<{
    id: number;
    documentId: number;
    type: string;
    stem: string;
    location: string;
  }>) {
    existingQuestion.set(
      `${row.documentId}\u0000${row.type}\u0000${row.stem}\u0000${row.location}`,
      row.id,
    );
  }
  const existingWrongByQuestion = new Map<number, number>();
  for (const row of db
    .prepare('SELECT id, question_id AS questionId FROM wrong_answers')
    .all() as Array<{ id: number; questionId: number }>) {
    existingWrongByQuestion.set(row.questionId, row.id);
  }
  const existingFlashcardBySource = new Map<string, number>();
  for (const row of db
    .prepare(
      'SELECT id, source_kind AS sourceKind, source_id AS sourceId FROM flashcards WHERE source_id IS NOT NULL',
    )
    .all() as Array<{ id: number; sourceKind: string; sourceId: number }>) {
    existingFlashcardBySource.set(`${row.sourceKind}:${row.sourceId}`, row.id);
  }
  const existingMemory = new Set<string>();
  for (const row of db
    .prepare("SELECT front, back, COALESCE(note, '') AS note FROM flashcards WHERE type = 'memory'")
    .all() as Array<{ front: string; back: string; note: string }>) {
    existingMemory.add(`${row.front}\u0000${row.back}\u0000${row.note}`);
  }
  const existingStateKeys = new Set(
    (
      db.prepare('SELECT item_type AS itemType, item_id AS itemId FROM review_state').all() as Array<{
        itemType: string;
        itemId: number;
      }>
    ).map((row) => `${row.itemType}:${row.itemId}`),
  );
  const existingLogKeys = new Set(
    (
      db
        .prepare(
          'SELECT item_type AS itemType, item_id AS itemId, reviewed_at AS reviewedAt, grade FROM review_logs',
        )
        .all() as Array<{ itemType: string; itemId: number; reviewedAt: string; grade: number }>
    ).map((row) => `${row.itemType}:${row.itemId}:${row.reviewedAt}:${row.grade}`),
  );

  const bumpDetail = (
    oldDocId: number,
    field: 'knowledgePointsAdded' | 'questionsAdded' | 'flashcardsAdded',
  ) => {
    const detail = detailByOldDoc.get(oldDocId);
    if (detail) detail[field] += 1;
  };

  const knowledgeEntries: MergePlan['knowledgeEntries'] = new Map();
  const kpDoc = new Map<number, number>();
  for (const kp of backup.knowledgePoints) {
    const docEntry = documentEntries.get(kp.documentId);
    if (!docEntry || docEntry.action === 'skip') continue;
    kpDoc.set(kp.id, kp.documentId);
    let existingId: number | undefined;
    if (docEntry.action === 'merge' && docEntry.existingId) {
      existingId = existingKp.get(
        `${docEntry.existingId}\u0000${kp.title}\u0000${kp.location}`,
      );
    }
    knowledgeEntries.set(kp.id, existingId ? { existingId } : {});
    if (!existingId) bumpDetail(kp.documentId, 'knowledgePointsAdded');
  }

  const questionEntries: MergePlan['questionEntries'] = new Map();
  const questionDoc = new Map<number, number>();
  for (const question of backup.questions) {
    const docEntry = documentEntries.get(question.documentId);
    if (!docEntry || docEntry.action === 'skip') continue;
    questionDoc.set(question.id, question.documentId);
    let existingId: number | undefined;
    if (docEntry.action === 'merge' && docEntry.existingId) {
      existingId = existingQuestion.get(
        `${docEntry.existingId}\u0000${question.type}\u0000${question.stem}\u0000${question.location}`,
      );
    }
    questionEntries.set(question.id, existingId ? { existingId } : {});
    if (!existingId) bumpDetail(question.documentId, 'questionsAdded');
  }

  const wrongEntries: MergePlan['wrongEntries'] = new Map();
  for (const wrong of backup.wrongAnswers) {
    const questionEntry = questionEntries.get(wrong.questionId);
    if (!questionEntry) continue;
    const existingId = questionEntry.existingId
      ? existingWrongByQuestion.get(questionEntry.existingId)
      : undefined;
    wrongEntries.set(wrong.id, existingId ? { existingId } : {});
  }

  const flashcardEntries: MergePlan['flashcardEntries'] = new Map();
  const memorySeen = new Set<string>();
  let memorySkipped = 0;
  let flashcardsAdded = 0;
  for (const card of backup.flashcards) {
    let existingId: number | undefined;
    let ownerDocId: number | undefined;

    if (card.sourceKind === 'knowledge_point' && card.sourceId !== null) {
      const kpEntry = knowledgeEntries.get(card.sourceId);
      if (!kpEntry) continue;
      ownerDocId = kpDoc.get(card.sourceId);
      if (kpEntry.existingId) {
        existingId = existingFlashcardBySource.get(`knowledge_point:${kpEntry.existingId}`);
      }
    } else if (card.sourceKind === 'wrong_answer' && card.sourceId !== null) {
      const wrongEntry = wrongEntries.get(card.sourceId);
      if (!wrongEntry) continue;
      const wrong = backup.wrongAnswers.find((row) => row.id === card.sourceId);
      ownerDocId = wrong ? questionDoc.get(wrong.questionId) : undefined;
      if (wrongEntry.existingId) {
        existingId = existingFlashcardBySource.get(`wrong_answer:${wrongEntry.existingId}`);
      }
    } else if (card.type === 'memory') {
      const key = `${card.front}\u0000${card.back}\u0000${card.note ?? ''}`;
      if (existingMemory.has(key) || memorySeen.has(key)) {
        memorySkipped += 1;
        flashcardEntries.set(card.id, { skip: true });
        continue;
      }
      memorySeen.add(key);
    }

    flashcardEntries.set(card.id, existingId ? { existingId } : {});
    if (!existingId) {
      flashcardsAdded += 1;
      if (ownerDocId !== undefined) bumpDetail(ownerDocId, 'flashcardsAdded');
    }
  }

  const wrongToQuestion = new Map(backup.wrongAnswers.map((row) => [row.id, row.questionId]));
  const resolveEntry = (itemType: string, itemId: number): MergeEntry | null => {
    if (itemType === 'flashcard') return flashcardEntries.get(itemId) ?? null;
    if (itemType === 'question') return questionEntries.get(itemId) ?? null;
    if (itemType === 'wrong_question') {
      const questionId = wrongToQuestion.get(itemId);
      return questionId === undefined ? null : (questionEntries.get(questionId) ?? null);
    }
    return null;
  };
  const normalizedItem = (
    itemType: string,
    itemId: number,
  ): { type: string; id: number } | null => {
    if (itemType === 'wrong_question') {
      const questionId = wrongToQuestion.get(itemId);
      return questionId === undefined ? null : { type: 'question', id: questionId };
    }
    if (itemType === 'flashcard' || itemType === 'question') return { type: itemType, id: itemId };
    return null;
  };

  const reviewStateIds = new Set<number>();
  for (const state of backup.reviewState) {
    const entry = resolveEntry(state.itemType, state.itemId);
    const normalized = normalizedItem(state.itemType, state.itemId);
    if (!entry || entry.skip || !normalized) continue;
    if (entry.existingId && existingStateKeys.has(`${normalized.type}:${entry.existingId}`)) continue;
    reviewStateIds.add(state.id);
  }

  const reviewLogIds = new Set<number>();
  for (const log of backup.reviewLogs) {
    const entry = resolveEntry(log.itemType, log.itemId);
    const normalized = normalizedItem(log.itemType, log.itemId);
    if (!entry || entry.skip || !normalized) continue;
    if (entry.existingId) {
      const signature = `${normalized.type}:${entry.existingId}:${log.reviewedAt}:${log.grade}`;
      if (existingLogKeys.has(signature)) continue;
      existingLogKeys.add(signature);
    }
    reviewLogIds.add(log.id);
  }

  const attemptsAdded = backup.attempts.filter((row) => {
    const entry = questionEntries.get(row.questionId);
    return Boolean(entry && !entry.existingId);
  }).length;

  return {
    summary: {
      documentsAdded,
      documentsMatched,
      documentsSkipped,
      documents: backup.documents.map(
        (document) =>
          detailByOldDoc.get(document.id) ?? {
            filename: document.filename,
            action: 'skip',
            knowledgePointsAdded: 0,
            questionsAdded: 0,
            flashcardsAdded: 0,
          },
      ),
      knowledgePointsAdded: [...knowledgeEntries.values()].filter((entry) => !entry.existingId)
        .length,
      questionsAdded: [...questionEntries.values()].filter((entry) => !entry.existingId).length,
      flashcardsAdded,
      memoryFlashcardsSkipped: memorySkipped,
      attemptsAdded,
      wrongAnswersAdded: [...wrongEntries.values()].filter((entry) => !entry.existingId).length,
      reviewStatesAdded: reviewStateIds.size,
      reviewLogsAdded: reviewLogIds.size,
    },
    documentEntries,
    knowledgeEntries,
    questionEntries,
    wrongEntries,
    flashcardEntries,
    reviewStateIds,
    reviewLogIds,
  };
}

const SNAPSHOT_PREFIX = 'pre-restore-';
const SNAPSHOT_KEEP = 10;

function snapshotsDir(): string {
  return path.join(process.cwd(), 'data', 'backups');
}

export type PreRestoreSnapshot = {
  name: string;
  size: number;
  updatedAt: string;
};

/** 列出恢复前快照（新→旧）。 */
export function listPreRestoreSnapshots(): PreRestoreSnapshot[] {
  const dir = snapshotsDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(SNAPSHOT_PREFIX) && name.endsWith('.json'))
    .sort()
    .reverse()
    .map((name) => {
      const stat = fs.statSync(path.join(dir, name));
      return { name, size: stat.size, updatedAt: stat.mtime.toISOString() };
    });
}

/** 清理旧快照，仅保留最近 keep 份。 */
export function cleanupPreRestoreSnapshots(keep: number = SNAPSHOT_KEEP): {
  removed: number;
  remaining: number;
} {
  const safeKeep = Math.min(Math.max(1, keep), 50);
  const files = listPreRestoreSnapshots();
  const remove = files.slice(safeKeep);
  for (const file of remove) {
    try {
      fs.unlinkSync(path.join(snapshotsDir(), file.name));
    } catch {
      // 单个文件删除失败不影响其余清理。
    }
  }
  return { removed: remove.length, remaining: files.length - remove.length };
}

function snapshotBeforeRestore(): string | null {
  try {
    const dir = snapshotsDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, `pre-restore-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify(buildLearningBackup(), null, 2), 'utf8');
    cleanupPreRestoreSnapshots(SNAPSHOT_KEEP);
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
    warnings.push('合并只追加新内容，不修改或删除已有数据；同名同大小资料会复用并按自然键补充缺失项。');
    if (
      merge &&
      merge.documentsAdded === 0 &&
      merge.knowledgePointsAdded === 0 &&
      merge.questionsAdded === 0 &&
      merge.flashcardsAdded === 0
    ) {
      warnings.push('备份中没有可追加的新内容。');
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
      const entry = plan.documentEntries.get(row.id);
      if (!entry || entry.action === 'skip') continue;
      if (entry.action === 'merge' && entry.existingId) {
        documentMap.set(row.id, entry.existingId);
        continue;
      }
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

    const isAddedDocument = (oldDocumentId: number): boolean =>
      plan.documentEntries.get(oldDocumentId)?.action === 'add';

    const insertPassage = db.prepare(
      `INSERT INTO raw_passages (document_id, ordinal, content, location) VALUES (?, ?, ?, ?)`,
    );
    for (const row of backup.rawPassages) {
      if (!isAddedDocument(row.documentId)) continue;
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
      const entry = plan.knowledgeEntries.get(row.id);
      if (!entry) continue;
      if (entry.existingId) {
        knowledgeMap.set(row.id, entry.existingId);
        continue;
      }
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
      const entry = plan.questionEntries.get(row.id);
      if (!entry) continue;
      if (entry.existingId) {
        questionMap.set(row.id, entry.existingId);
        continue;
      }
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
      if (!isAddedDocument(row.documentId)) continue;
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
      const entry = plan.questionEntries.get(row.questionId);
      if (!entry || entry.existingId) continue;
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
      const entry = plan.wrongEntries.get(row.id);
      if (!entry) continue;
      if (entry.existingId) {
        wrongMap.set(row.id, entry.existingId);
        continue;
      }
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
      const entry = plan.flashcardEntries.get(row.id);
      if (!entry || entry.skip) continue;
      if (entry.existingId) {
        flashcardMap.set(row.id, entry.existingId);
        continue;
      }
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
      // 合并可能重复执行，按「条目 + 时间 + 评分」去重，避免日志翻倍。
      const duplicate = db
        .prepare(
          `SELECT 1 AS x FROM review_logs
            WHERE item_type = ? AND item_id = ? AND reviewed_at = ? AND grade = ?`,
        )
        .get(row.itemType, itemId, row.reviewedAt, row.grade);
      if (duplicate) continue;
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
