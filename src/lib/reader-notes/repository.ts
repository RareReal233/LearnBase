import { getDb } from '../db';

export type ReaderNoteKind = 'text' | 'highlight' | 'draw';

export type DrawStroke = {
  /** 笔迹宽度（相对画布宽度），0.001–0.05。 */
  width: number;
  /** 百分比坐标（0–1），与画布尺寸无关。 */
  points: Array<{ x: number; y: number }>;
};

export type TextNotePayload = { text: string };
export type HighlightNotePayload = { quote: string; occurrence: number };
export type DrawNotePayload = { strokes: DrawStroke[] };
export type ReaderNotePayload = TextNotePayload | HighlightNotePayload | DrawNotePayload;

export type ReaderNote = {
  id: number;
  documentId: number;
  page: number;
  kind: ReaderNoteKind;
  payload: ReaderNotePayload;
  createdAt: string;
};

export type ReaderNoteGroup = {
  documentId: number;
  filename: string;
  groupAlias: string | null;
  /** 分页单位：PDF / 文本为 page，PPTX 为 slide。 */
  unitKind: 'page' | 'slide';
  notes: ReaderNote[];
};

export const READER_NOTE_KIND_LABELS: Record<ReaderNoteKind, string> = {
  text: '文字便签',
  highlight: '划选高亮',
  draw: '手写记录',
};

export const READER_NOTE_KINDS: ReaderNoteKind[] = ['text', 'highlight', 'draw'];

const TEXT_MAX = 2000;
const QUOTE_MAX = 500;
const STROKE_MAX = 30;
const POINTS_PER_STROKE_MAX = 2000;
const POINTS_TOTAL_MAX = 6000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNormalized(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

type PayloadResult =
  | { ok: true; payload: ReaderNotePayload }
  | { ok: false; error: string };

/** 校验并规范化客户端提交的 payload；不同 kind 的结构互不相同。 */
export function normalizePayload(kind: ReaderNoteKind, raw: unknown): PayloadResult {
  if (!isRecord(raw)) return { ok: false, error: 'payload 必须是对象。' };

  if (kind === 'text') {
    if (typeof raw.text !== 'string') return { ok: false, error: '文字便签缺少 text。' };
    const text = raw.text.trim();
    if (!text) return { ok: false, error: '便签内容不能为空。' };
    if (text.length > TEXT_MAX) return { ok: false, error: `便签内容不能超过 ${TEXT_MAX} 字。` };
    return { ok: true, payload: { text } };
  }

  if (kind === 'highlight') {
    if (typeof raw.quote !== 'string') return { ok: false, error: '高亮缺少引文。' };
    const quote = raw.quote.trim();
    if (!quote) return { ok: false, error: '高亮引文不能为空。' };
    if (quote.length > QUOTE_MAX) return { ok: false, error: `引文不能超过 ${QUOTE_MAX} 字。` };
    const occurrence = Number(raw.occurrence);
    if (!Number.isInteger(occurrence) || occurrence < 1 || occurrence > 200) {
      return { ok: false, error: '高亮出现序号需在 1–200 之间。' };
    }
    return { ok: true, payload: { quote, occurrence } };
  }

  if (!Array.isArray(raw.strokes) || raw.strokes.length === 0) {
    return { ok: false, error: '手写记录缺少笔迹。' };
  }
  if (raw.strokes.length > STROKE_MAX) {
    return { ok: false, error: `单页手写不能超过 ${STROKE_MAX} 笔。` };
  }

  const strokes: DrawStroke[] = [];
  let totalPoints = 0;
  for (const stroke of raw.strokes) {
    if (!isRecord(stroke) || !Array.isArray(stroke.points)) {
      return { ok: false, error: '笔迹结构不合法。' };
    }
    if (stroke.points.length < 2 || stroke.points.length > POINTS_PER_STROKE_MAX) {
      return { ok: false, error: '单笔点数需在 2–2000 之间。' };
    }
    const width = Number(stroke.width);
    if (!Number.isFinite(width) || width <= 0 || width > 0.1) {
      return { ok: false, error: '笔迹宽度不合法。' };
    }
    const points: Array<{ x: number; y: number }> = [];
    for (const point of stroke.points) {
      if (!isRecord(point) || !isNormalized(point.x) || !isNormalized(point.y)) {
        return { ok: false, error: '笔迹坐标需为 0–1 的百分比。' };
      }
      points.push({ x: point.x, y: point.y });
    }
    totalPoints += points.length;
    if (totalPoints > POINTS_TOTAL_MAX) {
      return { ok: false, error: `单页手写总点数不能超过 ${POINTS_TOTAL_MAX}。` };
    }
    strokes.push({ width, points });
  }

  return { ok: true, payload: { strokes } };
}

/** 读取库内 payload：解析失败时按 kind 返回空结构，避免整页渲染异常。 */
function parseStoredPayload(kind: ReaderNoteKind, raw: string): ReaderNotePayload {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const result = normalizePayload(kind, parsed ?? {});
  if (result.ok) return result.payload;
  if (kind === 'text') return { text: '' };
  if (kind === 'highlight') return { quote: '', occurrence: 1 };
  return { strokes: [] };
}

type NoteRow = {
  id: number;
  document_id: number;
  page: number;
  kind: string;
  payload: string;
  created_at: string;
};

function toNote(row: NoteRow): ReaderNote {
  const kind: ReaderNoteKind = READER_NOTE_KINDS.includes(row.kind as ReaderNoteKind)
    ? (row.kind as ReaderNoteKind)
    : 'text';
  return {
    id: row.id,
    documentId: row.document_id,
    page: row.page,
    kind,
    payload: parseStoredPayload(kind, row.payload),
    createdAt: row.created_at,
  };
}

export function documentExists(documentId: number): boolean {
  return Boolean(
    getDb()
      .prepare('SELECT id FROM documents WHERE id = ? AND deleted_at IS NULL')
      .get(documentId),
  );
}

export function listReaderNotes(documentId: number, page?: number): ReaderNote[] {
  const db = getDb();
  const rows = (
    page === undefined
      ? db
          .prepare(
            `SELECT id, document_id, page, kind, payload, created_at
               FROM reader_notes
              WHERE document_id = ? AND deleted_at IS NULL
              ORDER BY page ASC, id ASC`,
          )
          .all(documentId)
      : db
          .prepare(
            `SELECT id, document_id, page, kind, payload, created_at
               FROM reader_notes
              WHERE document_id = ? AND page = ? AND deleted_at IS NULL
              ORDER BY id ASC`,
          )
          .all(documentId, page)
  ) as NoteRow[];

  return rows.map(toNote);
}

export type NoteMutationResult =
  | { ok: true; note: ReaderNote }
  | { ok: false; error: string };

export function createReaderNote(input: {
  documentId: number;
  page: number;
  kind: ReaderNoteKind;
  payload: unknown;
}): NoteMutationResult {
  if (!documentExists(input.documentId)) return { ok: false, error: '文档不存在。' };

  const normalized = normalizePayload(input.kind, input.payload);
  if (!normalized.ok) return normalized;

  const createdAt = new Date().toISOString();
  const info = getDb()
    .prepare(
      `INSERT INTO reader_notes (document_id, page, kind, payload, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(input.documentId, input.page, input.kind, JSON.stringify(normalized.payload), createdAt);

  return {
    ok: true,
    note: {
      id: Number(info.lastInsertRowid),
      documentId: input.documentId,
      page: input.page,
      kind: input.kind,
      payload: normalized.payload,
      createdAt,
    },
  };
}

export function updateReaderNote(
  documentId: number,
  noteId: number,
  payload: unknown,
): NoteMutationResult {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, document_id, page, kind, payload, created_at
         FROM reader_notes
        WHERE id = ? AND document_id = ? AND deleted_at IS NULL`,
    )
    .get(noteId, documentId) as NoteRow | undefined;
  if (!row) return { ok: false, error: '笔记不存在或已删除。' };

  const note = toNote(row);
  const normalized = normalizePayload(note.kind, payload);
  if (!normalized.ok) return normalized;

  db.prepare('UPDATE reader_notes SET payload = ? WHERE id = ?').run(
    JSON.stringify(normalized.payload),
    noteId,
  );

  return { ok: true, note: { ...note, payload: normalized.payload } };
}

export function deleteReaderNote(documentId: number, noteId: number): boolean {
  const info = getDb()
    .prepare(
      `UPDATE reader_notes SET deleted_at = ?
        WHERE id = ? AND document_id = ? AND deleted_at IS NULL`,
    )
    .run(new Date().toISOString(), noteId, documentId);
  return info.changes > 0;
}

type SummaryRow = NoteRow & {
  filename: string;
  group_alias: string | null;
};

/** 笔记汇总页数据：按资料分组，只含未删除的笔记与未删除的资料。 */
export function listReaderNoteSummary(): ReaderNoteGroup[] {
  const rows = getDb()
    .prepare(
      `SELECT n.id, n.document_id, n.page, n.kind, n.payload, n.created_at,
              d.filename, d.group_alias
         FROM reader_notes n
         JOIN documents d ON d.id = n.document_id
        WHERE n.deleted_at IS NULL AND d.deleted_at IS NULL
        ORDER BY n.document_id DESC, n.page ASC, n.id ASC`,
    )
    .all() as SummaryRow[];

  const groups = new Map<number, ReaderNoteGroup>();
  for (const row of rows) {
    let group = groups.get(row.document_id);
    if (!group) {
      group = {
        documentId: row.document_id,
        filename: row.filename,
        groupAlias: row.group_alias,
        unitKind: row.filename.toLowerCase().endsWith('.pptx') ? 'slide' : 'page',
        notes: [],
      };
      groups.set(row.document_id, group);
    }
    group.notes.push(toNote(row));
  }

  return Array.from(groups.values());
}

/** 回收站 / 彻底删除使用：读取笔记所在文档，用于恢复前校验。 */
export function getReaderNoteDocumentId(noteId: number): number | null {
  const row = getDb()
    .prepare('SELECT document_id AS documentId FROM reader_notes WHERE id = ?')
    .get(noteId) as { documentId: number } | undefined;
  return row?.documentId ?? null;
}
