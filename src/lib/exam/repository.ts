import { getDb } from '../db';
import { gradeObjectiveAnswer, requiresSelfGrading } from '../practice/grading';
import type { QuestionAnswer, QuestionType } from '../questions/types';
import type {
  ExamCandidate,
  ExamDetail,
  ExamItemAutoResult,
  ExamItemFinalResult,
  ExamItemView,
  ExamStatus,
  ExamSummary,
} from './types';

/** 用户作答文本上限，防止超大请求体落库。 */
const MAX_ANSWER_TEXT = 20_000;

type ExamRow = {
  id: number;
  title: string;
  scopeDocumentId: number | null;
  scopeFilename: string | null;
  status: string;
  durationSeconds: number | null;
  startedAt: string | null;
  submittedAt: string | null;
  autoScore: number | null;
  finalScore: number | null;
  createdAt: string;
  questionCount: number;
  pendingCount: number;
};

type ExamItemRow = {
  id: number;
  questionId: number;
  ordinal: number;
  userAnswer: string | null;
  autoResult: string;
  aiScore: number | null;
  aiReason: string | null;
  finalResult: string | null;
  finalScore: number | null;
  type: string;
  stem: string;
  options: string | null;
  answer: string;
  explanation: string | null;
  location: string;
  filename: string | null;
  kpTitle: string | null;
};

export type ExamRepoFailure = { ok: false; status: number; error: string };
export type ExamRepoResult = { ok: true; detail: ExamDetail } | ExamRepoFailure;

function safeParseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function normalizeExamStatus(value: string): ExamStatus {
  return value === 'ongoing' || value === 'finished' ? value : 'draft';
}

function toSummary(row: ExamRow): ExamSummary {
  return {
    id: row.id,
    title: row.title,
    scopeDocumentId: row.scopeDocumentId,
    scopeFilename: row.scopeFilename,
    status: normalizeExamStatus(row.status),
    durationSeconds: row.durationSeconds,
    startedAt: row.startedAt,
    submittedAt: row.submittedAt,
    autoScore: row.autoScore,
    finalScore: row.finalScore,
    createdAt: row.createdAt,
    questionCount: row.questionCount,
    pendingCount: row.pendingCount,
  };
}

/** 考试列表：含题目数与待评数，按创建时间倒序。 */
export function listExams(): ExamSummary[] {
  const rows = getDb()
    .prepare(
      `SELECT e.id,
              e.title,
              e.scope_document_id AS scopeDocumentId,
              d.filename AS scopeFilename,
              e.status,
              e.duration_seconds AS durationSeconds,
              e.started_at AS startedAt,
              e.submitted_at AS submittedAt,
              e.auto_score AS autoScore,
              e.final_score AS finalScore,
              e.created_at AS createdAt,
              (SELECT COUNT(*) FROM exam_items i WHERE i.exam_id = e.id) AS questionCount,
              (SELECT COUNT(*) FROM exam_items i
                WHERE i.exam_id = e.id AND i.auto_result = 'pending' AND i.final_score IS NULL) AS pendingCount
         FROM exams e
         LEFT JOIN documents d ON d.id = e.scope_document_id
        ORDER BY e.id DESC`,
    )
    .all() as ExamRow[];

  return rows.map(toSummary);
}

/** 组卷候选：仅已发布且未删除的题目（文档也必须未删除）。 */
export function listExamCandidates(scopeDocumentId: number | null): ExamCandidate[] {
  const db = getDb();
  const base = `SELECT q.id,
                       q.document_id AS documentId,
                       d.filename,
                       q.type,
                       q.stem,
                       q.options,
                       q.location
                  FROM questions q
                  JOIN documents d ON d.id = q.document_id
                 WHERE q.status = 'published'
                   AND q.deleted_at IS NULL
                   AND d.deleted_at IS NULL`;
  const rows = (
    scopeDocumentId === null
      ? db.prepare(`${base} ORDER BY q.document_id ASC, q.id ASC`).all()
      : db.prepare(`${base} AND q.document_id = ? ORDER BY q.id ASC`).all(scopeDocumentId)
  ) as Array<{
    id: number;
    documentId: number;
    filename: string;
    type: string;
    stem: string;
    options: string | null;
    location: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    documentId: row.documentId,
    filename: row.filename,
    type: row.type as QuestionType,
    stem: row.stem,
    options: safeParseJson(row.options) as string[] | null,
    location: row.location,
  }));
}

/** 单题作答归一化：非法结构返回 null。 */
function sanitizeAnswer(type: QuestionType, value: unknown): QuestionAnswer | null {
  if (value === null || value === undefined) return null;

  if (type === 'single_choice') {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (type === 'multiple_choice') {
    if (!Array.isArray(value)) return null;
    const indexes = value.filter(
      (item): item is number => typeof item === 'number' && Number.isInteger(item) && item >= 0,
    );
    return [...new Set(indexes)].sort((a, b) => a - b);
  }
  if (type === 'true_false') {
    return typeof value === 'boolean' ? value : null;
  }
  if (typeof value === 'string') {
    return value.slice(0, MAX_ANSWER_TEXT);
  }
  return null;
}

function serializeAnswer(answer: QuestionAnswer | null): string | null {
  return answer === null ? null : JSON.stringify(answer);
}

export type CreateExamInput = {
  title: string;
  scopeDocumentId: number | null;
  durationSeconds: number | null;
  questionIds: number[];
};

export function createExam(
  input: CreateExamInput,
): { ok: true; examId: number } | { ok: false; error: string } {
  const ids = [...new Set(input.questionIds)];
  if (ids.length === 0) return { ok: false, error: '至少选择一道题。' };

  const allowed = new Set(listExamCandidates(input.scopeDocumentId).map((item) => item.id));
  const invalid = ids.filter((id) => !allowed.has(id));
  if (invalid.length > 0) {
    return { ok: false, error: `有 ${invalid.length} 道题不在所选范围或尚未发布，请重新选择。` };
  }

  const db = getDb();
  const createdAt = new Date().toISOString();
  const insertExam = db.prepare(
    `INSERT INTO exams (title, scope_document_id, status, duration_seconds, created_at)
     VALUES (?, ?, 'draft', ?, ?)`,
  );
  const insertItem = db.prepare(
    'INSERT INTO exam_items (exam_id, question_id, ordinal) VALUES (?, ?, ?)',
  );

  const examId = db.transaction(() => {
    const info = insertExam.run(input.title, input.scopeDocumentId, input.durationSeconds, createdAt);
    const id = Number(info.lastInsertRowid);
    ids.forEach((questionId, index) => insertItem.run(id, questionId, index + 1));
    return id;
  })();

  return { ok: true, examId };
}

function loadExamRow(examId: number): ExamRow | null {
  const row = getDb()
    .prepare(
      `SELECT e.id,
              e.title,
              e.scope_document_id AS scopeDocumentId,
              d.filename AS scopeFilename,
              e.status,
              e.duration_seconds AS durationSeconds,
              e.started_at AS startedAt,
              e.submitted_at AS submittedAt,
              e.auto_score AS autoScore,
              e.final_score AS finalScore,
              e.created_at AS createdAt,
              (SELECT COUNT(*) FROM exam_items i WHERE i.exam_id = e.id) AS questionCount,
              (SELECT COUNT(*) FROM exam_items i
                WHERE i.exam_id = e.id AND i.auto_result = 'pending' AND i.final_score IS NULL) AS pendingCount
         FROM exams e
         LEFT JOIN documents d ON d.id = e.scope_document_id
        WHERE e.id = ?`,
    )
    .get(examId) as ExamRow | undefined;
  return row ?? null;
}

/** 读取整卷；未结束时隐藏参考答案与解析。 */
export function getExamDetail(examId: number): ExamDetail | null {
  const examRow = loadExamRow(examId);
  if (!examRow) return null;

  const status = normalizeExamStatus(examRow.status);
  const includeSolutions = status === 'finished';

  const rows = getDb()
    .prepare(
      `SELECT i.id,
              i.question_id AS questionId,
              i.ordinal,
              i.user_answer AS userAnswer,
              i.auto_result AS autoResult,
              i.ai_score AS aiScore,
              i.ai_reason AS aiReason,
              i.final_result AS finalResult,
              i.final_score AS finalScore,
              q.type,
              q.stem,
              q.options,
              q.answer,
              q.explanation,
              q.location,
              d.filename,
              k.title AS kpTitle
         FROM exam_items i
         JOIN questions q ON q.id = i.question_id
         LEFT JOIN documents d ON d.id = q.document_id
         LEFT JOIN knowledge_points k ON k.id = q.knowledge_point_id
        WHERE i.exam_id = ?
        ORDER BY i.ordinal ASC`,
    )
    .all(examId) as ExamItemRow[];

  const items: ExamItemView[] = rows.map((row) => ({
    id: row.id,
    questionId: row.questionId,
    ordinal: row.ordinal,
    type: row.type as QuestionType,
    stem: row.stem,
    options: safeParseJson(row.options) as string[] | null,
    answer: includeSolutions ? (safeParseJson(row.answer) as QuestionAnswer) : null,
    explanation: includeSolutions ? row.explanation : null,
    location: row.location,
    filename: row.filename,
    kpTitle: row.kpTitle ?? '（知识点已删除）',
    userAnswer: safeParseJson(row.userAnswer) as QuestionAnswer | null,
    autoResult: row.autoResult as ExamItemAutoResult,
    aiScore: row.aiScore,
    aiReason: row.aiReason,
    finalResult: (row.finalResult as ExamItemFinalResult) ?? null,
    finalScore: row.finalScore,
  }));

  return { exam: toSummary(examRow), items };
}

export function startExam(
  examId: number,
): { ok: true; startedAt: string } | ExamRepoFailure {
  const db = getDb();
  const row = db.prepare('SELECT status, started_at AS startedAt FROM exams WHERE id = ?').get(examId) as
    | { status: string; startedAt: string | null }
    | undefined;

  if (!row) return { ok: false, status: 404, error: '考试不存在。' };
  if (row.status === 'finished') return { ok: false, status: 409, error: '该考试已结束，无法重新开始。' };

  if (row.status === 'ongoing' && row.startedAt) {
    return { ok: true, startedAt: row.startedAt };
  }

  const startedAt = row.startedAt ?? new Date().toISOString();
  db.prepare("UPDATE exams SET status = 'ongoing', started_at = ? WHERE id = ?").run(startedAt, examId);
  return { ok: true, startedAt };
}

export type ExamAnswerInput = { itemId: number; answer: unknown };

/** 保存作答（考试进行中）；仅更新属于本卷的条目。 */
export function saveExamAnswers(
  examId: number,
  answers: ExamAnswerInput[],
): { ok: true; saved: number } | ExamRepoFailure {
  const db = getDb();
  const exam = db.prepare('SELECT status FROM exams WHERE id = ?').get(examId) as
    | { status: string }
    | undefined;
  if (!exam) return { ok: false, status: 404, error: '考试不存在。' };
  if (exam.status !== 'ongoing') {
    return { ok: false, status: 409, error: '该考试不在作答中，无法保存答案。' };
  }

  const itemRows = db
    .prepare(
      `SELECT i.id, q.type
         FROM exam_items i
         JOIN questions q ON q.id = i.question_id
        WHERE i.exam_id = ?`,
    )
    .all(examId) as Array<{ id: number; type: string }>;
  const types = new Map(itemRows.map((row) => [row.id, row.type as QuestionType]));

  const update = db.prepare('UPDATE exam_items SET user_answer = ? WHERE id = ? AND exam_id = ?');
  let saved = 0;
  db.transaction(() => {
    for (const entry of answers) {
      const type = types.get(entry.itemId);
      if (!type) continue;
      update.run(serializeAnswer(sanitizeAnswer(type, entry.answer)), entry.itemId, examId);
      saved += 1;
    }
  })();

  return { ok: true, saved };
}

type GradedItemRow = {
  id: number;
  type: string;
  answer: string;
  userAnswer: string | null;
};

function recomputeScores(db: ReturnType<typeof getDb>, examId: number): void {
  const row = db
    .prepare(
      `SELECT SUM(CASE WHEN auto_result <> 'pending' THEN COALESCE(final_score, 0) ELSE 0 END) AS autoScore,
              SUM(COALESCE(final_score, 0)) AS finalScore
         FROM exam_items
        WHERE exam_id = ?`,
    )
    .get(examId) as { autoScore: number | null; finalScore: number | null };

  db.prepare('UPDATE exams SET auto_score = ?, final_score = ? WHERE id = ?').run(
    row.autoScore ?? 0,
    row.finalScore ?? 0,
    examId,
  );
}

/** 交卷：写入作答并判分客观题；主观题标记待评。重复交卷幂等。 */
export function submitExam(examId: number, answers: ExamAnswerInput[]): ExamRepoResult & {
  alreadySubmitted?: boolean;
} {
  const db = getDb();
  const exam = db.prepare('SELECT status, started_at AS startedAt FROM exams WHERE id = ?').get(examId) as
    | { status: string; startedAt: string | null }
    | undefined;
  if (!exam) return { ok: false, status: 404, error: '考试不存在。' };

  if (exam.status === 'finished') {
    const detail = getExamDetail(examId);
    return detail ? { ok: true, detail, alreadySubmitted: true } : { ok: false, status: 404, error: '考试不存在。' };
  }

  const submittedAt = new Date().toISOString();

  db.transaction(() => {
    // 1. 落库作答（与作答中保存同一套归一化逻辑）。
    const itemRows = db
      .prepare(
        `SELECT i.id, q.type
           FROM exam_items i
           JOIN questions q ON q.id = i.question_id
          WHERE i.exam_id = ?`,
      )
      .all(examId) as Array<{ id: number; type: string }>;
    const types = new Map(itemRows.map((row) => [row.id, row.type as QuestionType]));
    const update = db.prepare('UPDATE exam_items SET user_answer = ? WHERE id = ? AND exam_id = ?');
    for (const entry of answers) {
      const type = types.get(entry.itemId);
      if (!type) continue;
      update.run(serializeAnswer(sanitizeAnswer(type, entry.answer)), entry.itemId, examId);
    }

    // 2. 判分：客观题自动判，主观题待评。
    const rows = db
      .prepare(
        `SELECT i.id, q.type, q.answer, i.user_answer AS userAnswer
           FROM exam_items i
           JOIN questions q ON q.id = i.question_id
          WHERE i.exam_id = ?`,
      )
      .all(examId) as GradedItemRow[];
    const updateItem = db.prepare(
      'UPDATE exam_items SET auto_result = ?, final_result = ?, final_score = ? WHERE id = ?',
    );

    for (const row of rows) {
      const type = row.type as QuestionType;
      const correctAnswer = safeParseJson(row.answer);
      const userAnswer = safeParseJson(row.userAnswer);

      const autoResult: ExamItemAutoResult = requiresSelfGrading(type)
        ? 'pending'
        : gradeObjectiveAnswer(type, correctAnswer, userAnswer) === true
          ? 'correct'
          : 'wrong';
      const finalResult: ExamItemFinalResult = autoResult === 'pending' ? null : autoResult;
      const finalScore = autoResult === 'pending' ? null : autoResult === 'correct' ? 1 : 0;
      updateItem.run(autoResult, finalResult, finalScore, row.id);
    }

    // 3. 更新考试状态与分数。
    db.prepare(
      `UPDATE exams
          SET status = 'finished',
              started_at = COALESCE(started_at, ?),
              submitted_at = ?,
              auto_score = 0,
              final_score = 0
        WHERE id = ?`,
    ).run(submittedAt, submittedAt, examId);
    recomputeScores(db, examId);
  })();

  const detail = getExamDetail(examId);
  if (!detail) return { ok: false, status: 404, error: '考试不存在。' };
  return { ok: true, detail };
}

export type ExamItemTarget = {
  id: number;
  examId: number;
  type: QuestionType;
  stem: string;
  options: string[] | null;
  answer: QuestionAnswer | null;
  userAnswer: QuestionAnswer | null;
  autoResult: ExamItemAutoResult;
  finalResult: ExamItemFinalResult;
  aiScore: number | null;
  examStatus: ExamStatus;
};

/** 读取单题评分素材（供 AI 评分使用）。 */
export function getExamItemForGrading(examId: number, itemId: number): ExamItemTarget | null {
  const row = getDb()
    .prepare(
      `SELECT i.id,
              i.exam_id AS examId,
              i.auto_result AS autoResult,
              i.final_result AS finalResult,
              i.ai_score AS aiScore,
              i.user_answer AS userAnswer,
              e.status AS examStatus,
              q.type,
              q.stem,
              q.options,
              q.answer
         FROM exam_items i
         JOIN exams e ON e.id = i.exam_id
         JOIN questions q ON q.id = i.question_id
        WHERE i.id = ? AND i.exam_id = ?`,
    )
    .get(itemId, examId) as
    | {
        id: number;
        examId: number;
        autoResult: string;
        finalResult: string | null;
        aiScore: number | null;
        userAnswer: string | null;
        examStatus: string;
        type: string;
        stem: string;
        options: string | null;
        answer: string;
      }
    | undefined;
  if (!row) return null;

  return {
    id: row.id,
    examId: row.examId,
    type: row.type as QuestionType,
    stem: row.stem,
    options: safeParseJson(row.options) as string[] | null,
    answer: safeParseJson(row.answer) as QuestionAnswer | null,
    userAnswer: safeParseJson(row.userAnswer) as QuestionAnswer | null,
    autoResult: row.autoResult as ExamItemAutoResult,
    finalResult: (row.finalResult as ExamItemFinalResult) ?? null,
    aiScore: row.aiScore,
    examStatus: normalizeExamStatus(row.examStatus),
  };
}

/** 保存 AI 评分（不改动 final_result）；仅待评主观题。 */
export function saveExamItemAiGrade(
  examId: number,
  itemId: number,
  score: number,
  reason: string,
): ExamRepoResult {
  const db = getDb();
  const item = getExamItemForGrading(examId, itemId);
  if (!item) return { ok: false, status: 404, error: '题目不存在。' };
  if (item.examStatus !== 'finished') {
    return { ok: false, status: 409, error: '请先交卷后再评分。' };
  }
  if (item.autoResult !== 'pending') {
    return { ok: false, status: 409, error: '客观题由系统自动判分，无需 AI 评分。' };
  }
  if (item.finalResult !== null) {
    return { ok: false, status: 409, error: '该题已改判，如需重新评分请先移除改判。' };
  }

  const clamped = Math.max(0, Math.min(1, score));
  db.prepare(
    'UPDATE exam_items SET ai_score = ?, ai_reason = ?, final_score = ? WHERE id = ? AND exam_id = ?',
  ).run(clamped, reason.slice(0, 500), Math.round(clamped * 100) / 100, itemId, examId);
  recomputeScores(db, examId);

  const detail = getExamDetail(examId);
  if (!detail) return { ok: false, status: 404, error: '考试不存在。' };
  return { ok: true, detail };
}

/** 用户改判：覆盖 AI 结果并记录 final_result。 */
export function overruleExamItem(examId: number, itemId: number, correct: boolean): ExamRepoResult {
  const db = getDb();
  const item = getExamItemForGrading(examId, itemId);
  if (!item) return { ok: false, status: 404, error: '题目不存在。' };
  if (item.examStatus !== 'finished') {
    return { ok: false, status: 409, error: '请先交卷后再改判。' };
  }
  if (item.autoResult !== 'pending') {
    return { ok: false, status: 409, error: '客观题由系统自动判分，无需改判。' };
  }

  const finalResult: ExamItemFinalResult = correct ? 'correct' : 'wrong';
  db.prepare('UPDATE exam_items SET final_result = ?, final_score = ? WHERE id = ? AND exam_id = ?').run(
    finalResult,
    correct ? 1 : 0,
    itemId,
    examId,
  );
  recomputeScores(db, examId);

  const detail = getExamDetail(examId);
  if (!detail) return { ok: false, status: 404, error: '考试不存在。' };
  return { ok: true, detail };
}

/** 撤销改判，恢复为「以 AI 评分为准」（若无 AI 评分则回到待评）。 */
export function resetExamItemOverrule(examId: number, itemId: number): ExamRepoResult {
  const db = getDb();
  const item = getExamItemForGrading(examId, itemId);
  if (!item) return { ok: false, status: 404, error: '题目不存在。' };
  if (item.examStatus !== 'finished') {
    return { ok: false, status: 409, error: '请先交卷后再操作。' };
  }
  if (item.autoResult !== 'pending') {
    return { ok: false, status: 409, error: '客观题由系统自动判分，无需改判。' };
  }

  db.prepare('UPDATE exam_items SET final_result = NULL, final_score = ? WHERE id = ? AND exam_id = ?').run(
    item.aiScore ?? null,
    itemId,
    examId,
  );
  recomputeScores(db, examId);

  const detail = getExamDetail(examId);
  if (!detail) return { ok: false, status: 404, error: '考试不存在。' };
  return { ok: true, detail };
}
