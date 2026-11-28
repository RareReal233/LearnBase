import { getDb } from '../db';
import { deleteDocumentFiles } from '../files';

export type TrashItemType =
  | 'document'
  | 'knowledge_point'
  | 'question'
  | 'flashcard'
  | 'map_node'
  | 'map_note'
  | 'reader_note';

export type TrashItem = {
  type: TrashItemType;
  id: number;
  title: string;
  subtitle: string | null;
  deletedAt: string;
  documentId: number | null;
  documentDeleted: boolean;
  /** 文档是否带关联内容一起删除（恢复时用于提示）。 */
  cascade?: boolean;
};

export type TrashGroup = {
  type: TrashItemType;
  label: string;
  items: TrashItem[];
};

export type TrashCounts = Record<TrashItemType, number>;

export type TrashSnapshot = {
  groups: TrashGroup[];
  counts: TrashCounts;
};

const GROUP_LABELS: Record<TrashItemType, string> = {
  document: '文档',
  knowledge_point: '知识点',
  question: '题目',
  flashcard: '闪卡',
  map_node: '学习地图节点',
  map_note: '画布便签',
  reader_note: '笔记',
};

const LEVEL_LABELS: Record<string, string> = {
  chapter: '章',
  section: '节',
  subsection: '小节',
};

function noteTitle(text: string): string {
  const value = text.trim();
  if (!value) return '（空白便签）';
  return value.length > 40 ? `${value.slice(0, 40)}…` : value;
}

const READER_NOTE_KIND_LABELS: Record<string, string> = {
  text: '文字便签',
  highlight: '划选高亮',
  draw: '手写记录',
};

/** 回收站笔记标题：文字取正文、高亮取引文、手写标记笔数。 */
function readerNoteTitle(kind: string, rawPayload: string): string {
  let payload: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(rawPayload);
    payload = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    payload = null;
  }

  if (kind === 'highlight') {
    const quote = typeof payload?.quote === 'string' ? payload.quote : '';
    return noteTitle(quote || '（高亮）');
  }
  if (kind === 'draw') {
    const strokes = Array.isArray(payload?.strokes) ? payload.strokes.length : 0;
    return `手写记录（${strokes} 笔）`;
  }
  const text = typeof payload?.text === 'string' ? payload.text : '';
  return noteTitle(text || '（空笔记）');
}

export const TRASH_GROUP_ORDER: TrashItemType[] = [
  'document',
  'knowledge_point',
  'question',
  'flashcard',
  'map_node',
  'map_note',
  'reader_note',
];

type DocumentRow = {
  id: number;
  filename: string;
  deletedAt: string;
  groupAlias: string | null;
  size: number;
};

type KnowledgeRow = {
  id: number;
  title: string;
  deletedAt: string;
  documentId: number;
  filename: string | null;
  documentDeleted: number | null;
};

type QuestionRow = {
  id: number;
  stem: string;
  type: string;
  deletedAt: string;
  documentId: number;
  filename: string | null;
  documentDeleted: number | null;
};

type MapNodeRow = {
  id: number;
  title: string;
  deletedAt: string;
  level: string;
  subject: string;
  documentId: number;
  filename: string | null;
  documentDeleted: number | null;
};

type FlashcardRow = {
  id: number;
  front: string;
  deletedAt: string;
  type: string;
  sourceKind: string;
  documentId: number | null;
  filename: string | null;
  documentDeleted: number | null;
};

type MapNoteRow = {
  id: number;
  text: string;
  deletedAt: string;
  nodeId: number | null;
  subject: string;
  documentId: number;
  filename: string | null;
  documentDeleted: number | null;
};

type ReaderNoteRow = {
  id: number;
  kind: string;
  payload: string;
  page: number;
  deletedAt: string;
  documentId: number;
  filename: string | null;
  documentDeleted: number | null;
};

const FLASHCARDS_OF_DOCUMENT = `
  SELECT f.id
    FROM flashcards f
    LEFT JOIN knowledge_points k
      ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
    LEFT JOIN wrong_answers w
      ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
    LEFT JOIN questions q ON q.id = w.question_id
   WHERE (k.document_id = ? OR q.document_id = ?)
`;

export function getDocumentDeleteCounts(documentId: number): {
  knowledgePoints: number;
  questions: number;
  flashcards: number;
} {
  const db = getDb();
  const count = (sql: string, ...params: number[]): number =>
    (db.prepare(sql).get(...params) as { c: number }).c;

  return {
    knowledgePoints: count(
      'SELECT COUNT(*) AS c FROM knowledge_points WHERE document_id = ? AND deleted_at IS NULL',
      documentId,
    ),
    questions: count(
      'SELECT COUNT(*) AS c FROM questions WHERE document_id = ? AND deleted_at IS NULL',
      documentId,
    ),
    flashcards: count(
      `SELECT COUNT(*) AS c FROM (${FLASHCARDS_OF_DOCUMENT}) t WHERE t.id IN (
         SELECT id FROM flashcards WHERE deleted_at IS NULL
       )`,
      documentId,
      documentId,
    ),
  };
}

/**
 * 软删除文档。
 * cascade=true 时把关联知识点/习题/闪卡打上同一时间戳，恢复文档时按时间戳成批恢复。
 */
export function softDeleteDocument(
  documentId: number,
  cascade: boolean,
): { ok: true } | { ok: false; error: string } {
  const db = getDb();
  const document = db
    .prepare('SELECT id FROM documents WHERE id = ? AND deleted_at IS NULL')
    .get(documentId);
  if (!document) return { ok: false, error: '文档不存在或已在回收站。' };

  const now = new Date().toISOString();
  const run = db.transaction(() => {
    if (cascade) {
      const cardIds = db
        .prepare(`${FLASHCARDS_OF_DOCUMENT} AND f.deleted_at IS NULL`)
        .all(documentId, documentId) as Array<{ id: number }>;
      const markCard = db.prepare('UPDATE flashcards SET deleted_at = ? WHERE id = ?');
      for (const card of cardIds) markCard.run(now, card.id);

      db.prepare(
        'UPDATE knowledge_points SET deleted_at = ? WHERE document_id = ? AND deleted_at IS NULL',
      ).run(now, documentId);
      db.prepare(
        'UPDATE questions SET deleted_at = ? WHERE document_id = ? AND deleted_at IS NULL',
      ).run(now, documentId);
    }
    db.prepare('UPDATE documents SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(
      now,
      documentId,
    );
  });
  run();
  return { ok: true };
}

/** 软删除单个知识点/题目/闪卡；派生闪卡随来源一起进回收站。 */
export function softDeleteItem(
  type: 'knowledge_point' | 'question' | 'flashcard',
  itemId: number,
): { ok: true } | { ok: false; error: string } {
  const db = getDb();
  const table =
    type === 'knowledge_point' ? 'knowledge_points' : type === 'question' ? 'questions' : 'flashcards';
  const exists = db.prepare(`SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL`).get(itemId);
  if (!exists) return { ok: false, error: '条目不存在或已在回收站。' };

  const now = new Date().toISOString();
  const run = db.transaction(() => {
    if (type === 'knowledge_point') {
      db.prepare(
        `UPDATE flashcards SET deleted_at = ?
          WHERE deleted_at IS NULL AND source_kind = 'knowledge_point' AND source_id = ?`,
      ).run(now, itemId);
    } else if (type === 'question') {
      db.prepare(
        `UPDATE flashcards SET deleted_at = ?
          WHERE deleted_at IS NULL
            AND source_kind = 'wrong_answer'
            AND source_id IN (SELECT id FROM wrong_answers WHERE question_id = ?)`,
      ).run(now, itemId);
    }
    db.prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`).run(
      now,
      itemId,
    );
  });
  run();
  return { ok: true };
}

export function getTrash(): TrashSnapshot {
  const db = getDb();

  const documents = db
    .prepare(
      `SELECT id, filename, deleted_at AS deletedAt, group_alias AS groupAlias, size
         FROM documents WHERE deleted_at IS NOT NULL
        ORDER BY deleted_at DESC, id DESC`,
    )
    .all() as DocumentRow[];

  const knowledge = db
    .prepare(
      `SELECT k.id, k.title, k.deleted_at AS deletedAt, k.document_id AS documentId,
              d.filename, d.deleted_at AS documentDeleted
         FROM knowledge_points k
         LEFT JOIN documents d ON d.id = k.document_id
        WHERE k.deleted_at IS NOT NULL
        ORDER BY k.deleted_at DESC, k.id DESC`,
    )
    .all() as KnowledgeRow[];

  const questions = db
    .prepare(
      `SELECT q.id, q.stem, q.type, q.deleted_at AS deletedAt, q.document_id AS documentId,
              d.filename, d.deleted_at AS documentDeleted
         FROM questions q
         LEFT JOIN documents d ON d.id = q.document_id
        WHERE q.deleted_at IS NOT NULL
        ORDER BY q.deleted_at DESC, q.id DESC`,
    )
    .all() as QuestionRow[];

  const flashcards = db
    .prepare(
      `SELECT f.id, f.front, f.deleted_at AS deletedAt, f.type, f.source_kind AS sourceKind,
              COALESCE(k.document_id, w.document_id) AS documentId,
              d.filename, d.deleted_at AS documentDeleted
         FROM flashcards f
         LEFT JOIN knowledge_points k
           ON f.source_kind = 'knowledge_point' AND k.id = f.source_id
         LEFT JOIN wrong_answers w
           ON f.source_kind = 'wrong_answer' AND w.id = f.source_id
         LEFT JOIN documents d ON d.id = COALESCE(k.document_id, w.document_id)
        WHERE f.deleted_at IS NOT NULL
        ORDER BY f.deleted_at DESC, f.id DESC`,
    )
    .all() as FlashcardRow[];

  const mapNodes = db
    .prepare(
      `SELECT n.id, n.title, n.deleted_at AS deletedAt, n.level,
              m.subject, m.document_id AS documentId,
              d.filename, d.deleted_at AS documentDeleted
         FROM map_nodes n
         JOIN maps m ON m.id = n.map_id
         LEFT JOIN documents d ON d.id = m.document_id
        WHERE n.deleted_at IS NOT NULL
        ORDER BY n.deleted_at DESC, n.id DESC`,
    )
    .all() as MapNodeRow[];

  const mapNotes = db
    .prepare(
      `SELECT n.id, n.text, n.deleted_at AS deletedAt, n.node_id AS nodeId,
              m.subject, m.document_id AS documentId,
              d.filename, d.deleted_at AS documentDeleted
         FROM map_notes n
         JOIN maps m ON m.id = n.map_id
         LEFT JOIN documents d ON d.id = m.document_id
        WHERE n.deleted_at IS NOT NULL
        ORDER BY n.deleted_at DESC, n.id DESC`,
    )
    .all() as MapNoteRow[];

  const readerNotes = db
    .prepare(
      `SELECT n.id, n.kind, n.payload, n.page, n.deleted_at AS deletedAt,
              n.document_id AS documentId, d.filename, d.deleted_at AS documentDeleted
         FROM reader_notes n
         LEFT JOIN documents d ON d.id = n.document_id
        WHERE n.deleted_at IS NOT NULL
        ORDER BY n.deleted_at DESC, n.id DESC`,
    )
    .all() as ReaderNoteRow[];

  const groups: TrashGroup[] = [
    {
      type: 'document',
      label: GROUP_LABELS.document,
      items: documents.map((row) => ({
        type: 'document',
        id: row.id,
        title: row.groupAlias ? `${row.groupAlias}（${row.filename}）` : row.filename,
        subtitle: `${Math.max(1, Math.round(row.size / 1024))} KB`,
        deletedAt: row.deletedAt,
        documentId: row.id,
        documentDeleted: true,
      })),
    },
    {
      type: 'knowledge_point',
      label: GROUP_LABELS.knowledge_point,
      items: knowledge.map((row) => ({
        type: 'knowledge_point',
        id: row.id,
        title: row.title,
        subtitle: row.filename ? `来源：${row.filename}` : '来源文档已删除',
        deletedAt: row.deletedAt,
        documentId: row.documentId,
        documentDeleted: Boolean(row.documentDeleted),
      })),
    },
    {
      type: 'question',
      label: GROUP_LABELS.question,
      items: questions.map((row) => ({
        type: 'question',
        id: row.id,
        title: row.stem,
        subtitle: `题型：${row.type} · ${row.filename ? `来源：${row.filename}` : '来源文档已删除'}`,
        deletedAt: row.deletedAt,
        documentId: row.documentId,
        documentDeleted: Boolean(row.documentDeleted),
      })),
    },
    {
      type: 'flashcard',
      label: GROUP_LABELS.flashcard,
      items: flashcards.map((row) => {
        const kind =
          row.sourceKind === 'memory'
            ? '记忆闪卡'
            : row.sourceKind === 'knowledge_point'
              ? '知识闪卡'
              : row.sourceKind === 'wrong_answer'
                ? '错题闪卡'
                : '闪卡';
        return {
          type: 'flashcard',
          id: row.id,
          title: row.front,
          subtitle: `${kind}${row.filename ? ` · 来源：${row.filename}` : ''}`,
          deletedAt: row.deletedAt,
          documentId: row.documentId,
          documentDeleted: Boolean(row.documentDeleted),
        };
      }),
    },
    {
      type: 'map_node',
      label: GROUP_LABELS.map_node,
      items: mapNodes.map((row) => ({
        type: 'map_node',
        id: row.id,
        title: row.title,
        subtitle: `层级：${LEVEL_LABELS[row.level] ?? row.level} · 地图：${row.subject}`,
        deletedAt: row.deletedAt,
        documentId: row.documentId,
        documentDeleted: Boolean(row.documentDeleted),
      })),
    },
    {
      type: 'map_note',
      label: GROUP_LABELS.map_note,
      items: mapNotes.map((row) => ({
        type: 'map_note',
        id: row.id,
        title: noteTitle(row.text),
        subtitle: `${row.nodeId !== null ? '节点备注' : '画布便签'} · 地图：${row.subject}`,
        deletedAt: row.deletedAt,
        documentId: row.documentId,
        documentDeleted: Boolean(row.documentDeleted),
      })),
    },
    {
      type: 'reader_note',
      label: GROUP_LABELS.reader_note,
      items: readerNotes.map((row) => ({
        type: 'reader_note',
        id: row.id,
        title: readerNoteTitle(row.kind, row.payload),
        subtitle: `${READER_NOTE_KIND_LABELS[row.kind] ?? '笔记'} · 第 ${row.page} 页 · ${
          row.filename ? `来源：${row.filename}` : '来源文档已删除'
        }`,
        deletedAt: row.deletedAt,
        documentId: row.documentId,
        documentDeleted: Boolean(row.documentDeleted),
      })),
    },
  ];

  return {
    groups,
    counts: {
      document: documents.length,
      knowledge_point: knowledge.length,
      question: questions.length,
      flashcard: flashcards.length,
      map_node: mapNodes.length,
      map_note: mapNotes.length,
      reader_note: readerNotes.length,
    },
  };
}

export type RestoreResult = { ok: true } | { ok: false; error: string };

export function restoreItem(type: TrashItemType, itemId: number): RestoreResult {
  const db = getDb();
  const table =
    type === 'document'
      ? 'documents'
      : type === 'knowledge_point'
        ? 'knowledge_points'
        : type === 'question'
          ? 'questions'
          : type === 'flashcard'
            ? 'flashcards'
            : type === 'map_node'
              ? 'map_nodes'
              : type === 'map_note'
                ? 'map_notes'
                : 'reader_notes';
  const row = db
    .prepare(`SELECT deleted_at AS deletedAt FROM ${table} WHERE id = ?`)
    .get(itemId) as { deletedAt: string | null } | undefined;
  if (!row?.deletedAt) return { ok: false, error: '条目不存在或未被删除。' };

  // 恢复前校验父级，避免恢复后不可见或留下孤儿。
  if (type === 'map_node') {
    const node = db
      .prepare('SELECT map_id AS mapId FROM map_nodes WHERE id = ?')
      .get(itemId) as { mapId: number } | undefined;
    if (!node) return { ok: false, error: '节点不存在或已被彻底删除。' };
    const map = db.prepare('SELECT id FROM maps WHERE id = ?').get(node.mapId);
    if (!map) return { ok: false, error: '所属地图已被彻底删除，无法恢复该节点。' };
  }

  if (type === 'map_note') {
    const note = db
      .prepare('SELECT map_id AS mapId, node_id AS nodeId FROM map_notes WHERE id = ?')
      .get(itemId) as { mapId: number; nodeId: number | null } | undefined;
    if (!note) return { ok: false, error: '便签不存在或已被彻底删除。' };
    const map = db.prepare('SELECT id FROM maps WHERE id = ?').get(note.mapId);
    if (!map) return { ok: false, error: '所属地图已被彻底删除，无法恢复该便签。' };
    if (note.nodeId !== null) {
      const node = db.prepare('SELECT id FROM map_nodes WHERE id = ?').get(note.nodeId);
      if (!node) return { ok: false, error: '所属节点已被彻底删除，无法恢复该便签。' };
    }
  }

  if (type === 'reader_note') {
    const note = db
      .prepare('SELECT document_id AS documentId FROM reader_notes WHERE id = ?')
      .get(itemId) as { documentId: number } | undefined;
    if (!note) return { ok: false, error: '笔记不存在或已被彻底删除。' };
    if (!db.prepare('SELECT id FROM documents WHERE id = ?').get(note.documentId)) {
      return { ok: false, error: '所属文档已被彻底删除，无法恢复该笔记。' };
    }
  }

  if (type === 'knowledge_point' || type === 'question') {
    const docId =
      type === 'knowledge_point'
        ? (db.prepare('SELECT document_id AS id FROM knowledge_points WHERE id = ?').get(itemId) as
            | { id: number }
            | undefined)?.id
        : (db.prepare('SELECT document_id AS id FROM questions WHERE id = ?').get(itemId) as
            | { id: number }
            | undefined)?.id;
    if (docId && !db.prepare('SELECT id FROM documents WHERE id = ?').get(docId)) {
      return { ok: false, error: '所属文档已被彻底删除，无法恢复该条目。' };
    }
  }

  if (type === 'flashcard') {
    const card = db
      .prepare('SELECT source_kind AS sourceKind, source_id AS sourceId FROM flashcards WHERE id = ?')
      .get(itemId) as { sourceKind: string; sourceId: number } | undefined;
    if (card?.sourceKind === 'knowledge_point') {
      if (!db.prepare('SELECT id FROM knowledge_points WHERE id = ?').get(card.sourceId)) {
        return { ok: false, error: '来源知识点已被彻底删除，无法恢复该闪卡。' };
      }
    } else if (card?.sourceKind === 'wrong_answer') {
      if (!db.prepare('SELECT id FROM wrong_answers WHERE id = ?').get(card.sourceId)) {
        return { ok: false, error: '来源错题已被彻底删除，无法恢复该闪卡。' };
      }
    }
  }

  const timestamp = row.deletedAt;
  const run = db.transaction(() => {
    if (type === 'document') {
      db.prepare('UPDATE documents SET deleted_at = NULL WHERE id = ?').run(itemId);
      db.prepare(
        'UPDATE knowledge_points SET deleted_at = NULL WHERE document_id = ? AND deleted_at = ?',
      ).run(itemId, timestamp);
      db.prepare(
        'UPDATE questions SET deleted_at = NULL WHERE document_id = ? AND deleted_at = ?',
      ).run(itemId, timestamp);
      const cardIds = db
        .prepare(`${FLASHCARDS_OF_DOCUMENT} AND f.deleted_at = ?`)
        .all(itemId, itemId, timestamp) as Array<{ id: number }>;
      for (const card of cardIds) {
        db.prepare('UPDATE flashcards SET deleted_at = NULL WHERE id = ?').run(card.id);
      }
      return;
    }

    if (type === 'knowledge_point') {
      db.prepare('UPDATE knowledge_points SET deleted_at = NULL WHERE id = ?').run(itemId);
      db.prepare(
        `UPDATE flashcards SET deleted_at = NULL
          WHERE deleted_at = ? AND source_kind = 'knowledge_point' AND source_id = ?`,
      ).run(timestamp, itemId);
      return;
    }

    if (type === 'question') {
      db.prepare('UPDATE questions SET deleted_at = NULL WHERE id = ?').run(itemId);
      db.prepare(
        `UPDATE flashcards SET deleted_at = NULL
          WHERE deleted_at = ?
            AND source_kind = 'wrong_answer'
            AND source_id IN (SELECT id FROM wrong_answers WHERE question_id = ?)`,
      ).run(timestamp, itemId);
      return;
    }

    if (type === 'map_node') {
      // 恢复节点自身与同一时间戳删除的后代；父节点仍在回收站时一并恢复父链，避免节点不可见。
      const restoreSubtree = db.prepare(
        'UPDATE map_nodes SET deleted_at = NULL WHERE id = ? AND deleted_at = ?',
      );
      const collect = (id: number): void => {
        restoreSubtree.run(id, timestamp);
        const children = db
          .prepare('SELECT id FROM map_nodes WHERE parent_id = ? AND deleted_at = ?')
          .all(id, timestamp) as Array<{ id: number }>;
        for (const child of children) collect(child.id);
      };
      collect(itemId);

      const parentInfo = db
        .prepare('SELECT parent_id AS parentId, deleted_at AS deletedAt FROM map_nodes WHERE id = ?')
        .get(itemId) as { parentId: number | null; deletedAt: string | null } | undefined;
      let parentId = parentInfo?.parentId ?? null;
      while (parentId !== null) {
        const parent = db
          .prepare('SELECT parent_id AS parentId, deleted_at AS deletedAt FROM map_nodes WHERE id = ?')
          .get(parentId) as { parentId: number | null; deletedAt: string | null } | undefined;
        if (!parent) break;
        if (parent.deletedAt) {
          db.prepare('UPDATE map_nodes SET deleted_at = NULL WHERE id = ?').run(parentId);
        }
        parentId = parent.parentId;
      }
      return;
    }

    if (type === 'map_note') {
      db.prepare('UPDATE map_notes SET deleted_at = NULL WHERE id = ?').run(itemId);
      return;
    }

    if (type === 'reader_note') {
      db.prepare('UPDATE reader_notes SET deleted_at = NULL WHERE id = ?').run(itemId);
      return;
    }

    db.prepare('UPDATE flashcards SET deleted_at = NULL WHERE id = ?').run(itemId);
  });
  run();
  return { ok: true };
}

export function restoreType(type: TrashItemType): number {
  // 文档/知识点/题目/地图节点逐条恢复，确保同一时间戳删除的派生内容一并回到列表。
  const table =
    type === 'document'
      ? 'documents'
      : type === 'knowledge_point'
        ? 'knowledge_points'
        : type === 'question'
          ? 'questions'
          : type === 'flashcard'
            ? 'flashcards'
            : type === 'map_node'
              ? 'map_nodes'
              : type === 'map_note'
                ? 'map_notes'
                : 'reader_notes';

  if (type !== 'flashcard') {
    const rows = getDb()
      .prepare(`SELECT id FROM ${table} WHERE deleted_at IS NOT NULL ORDER BY id DESC`)
      .all() as Array<{ id: number }>;
    let restored = 0;
    for (const row of rows) {
      if (restoreItem(type, row.id).ok) restored += 1;
    }
    return restored;
  }

  const info = getDb()
    .prepare('UPDATE flashcards SET deleted_at = NULL WHERE deleted_at IS NOT NULL')
    .run();
  return info.changes;
}

function deleteTagsAndReview(itemType: string, ids: number[]): void {
  if (ids.length === 0) return;
  const db = getDb();
  const placeholders = ids.map(() => '?').join(', ');
  db.prepare(
    `DELETE FROM item_tags WHERE item_type = ? AND item_id IN (${placeholders})`,
  ).run(itemType, ...ids);
  db.prepare(
    `DELETE FROM review_state WHERE item_type = ? AND item_id IN (${placeholders})`,
  ).run(itemType, ...ids);
  db.prepare(
    `DELETE FROM review_logs WHERE item_type = ? AND item_id IN (${placeholders})`,
  ).run(itemType, ...ids);
}

/** 物理删除单份文档及其全部关联内容与磁盘文件。 */
function purgeDocumentRow(documentId: number): void {
  const db = getDb();
  const knowledge = db
    .prepare('SELECT id FROM knowledge_points WHERE document_id = ?')
    .all(documentId) as Array<{ id: number }>;
  const questions = db
    .prepare('SELECT id FROM questions WHERE document_id = ?')
    .all(documentId) as Array<{ id: number }>;
  const cards = db
    .prepare(`${FLASHCARDS_OF_DOCUMENT}`)
    .all(documentId, documentId) as Array<{ id: number }>;

  const knowledgeIds = knowledge.map((row) => row.id);
  const questionIds = questions.map((row) => row.id);
  const cardIds = cards.map((row) => row.id);

  deleteTagsAndReview('knowledge_point', knowledgeIds);
  deleteTagsAndReview('question', questionIds);
  deleteTagsAndReview('flashcard', cardIds);

  if (cardIds.length > 0) {
    const placeholders = cardIds.map(() => '?').join(', ');
    db.prepare(`DELETE FROM flashcards WHERE id IN (${placeholders})`).run(...cardIds);
  }
  db.prepare('DELETE FROM questions WHERE document_id = ?').run(documentId);
  db.prepare('DELETE FROM knowledge_points WHERE document_id = ?').run(documentId);
  db.prepare('DELETE FROM documents WHERE id = ?').run(documentId);
  deleteDocumentFiles(documentId);
}

/** 物理删除知识点及其知识闪卡。 */
function purgeKnowledgePointRow(id: number): void {
  const db = getDb();
  const cards = db
    .prepare("SELECT id FROM flashcards WHERE source_kind = 'knowledge_point' AND source_id = ?")
    .all(id) as Array<{ id: number }>;
  const cardIds = cards.map((card) => card.id);
  deleteTagsAndReview('knowledge_point', [id]);
  deleteTagsAndReview('flashcard', cardIds);
  if (cardIds.length > 0) {
    const placeholders = cardIds.map(() => '?').join(', ');
    db.prepare(`DELETE FROM flashcards WHERE id IN (${placeholders})`).run(...cardIds);
  }
  db.prepare('DELETE FROM knowledge_points WHERE id = ?').run(id);
}

/** 物理删除题目（作答/错题由外键级联）及其错题闪卡。 */
function purgeQuestionRow(id: number): void {
  const db = getDb();
  const cards = db
    .prepare(
      `SELECT id FROM flashcards
        WHERE source_kind = 'wrong_answer'
          AND source_id IN (SELECT id FROM wrong_answers WHERE question_id = ?)`,
    )
    .all(id) as Array<{ id: number }>;
  const cardIds = cards.map((card) => card.id);
  deleteTagsAndReview('question', [id]);
  deleteTagsAndReview('flashcard', cardIds);
  if (cardIds.length > 0) {
    const placeholders = cardIds.map(() => '?').join(', ');
    db.prepare(`DELETE FROM flashcards WHERE id IN (${placeholders})`).run(...cardIds);
  }
  db.prepare('DELETE FROM questions WHERE id = ?').run(id);
}

/** 物理删除单张闪卡。 */
function purgeFlashcardRow(id: number): void {
  deleteTagsAndReview('flashcard', [id]);
  getDb().prepare('DELETE FROM flashcards WHERE id = ?').run(id);
}

/** 收集节点及全部后代 ID（含已软删节点）。 */
function mapNodeSubtreeIds(nodeId: number): number[] {
  const rows = getDb()
    .prepare(
      `WITH RECURSIVE subtree(id) AS (
         SELECT id FROM map_nodes WHERE id = ?
         UNION ALL
         SELECT n.id FROM map_nodes n JOIN subtree s ON n.parent_id = s.id
       )
       SELECT id FROM subtree`,
    )
    .all(nodeId) as Array<{ id: number }>;
  return rows.map((row) => row.id);
}

/** 彻底删除地图节点前，先物理删除该节点及后代的外部资源，避免留下孤儿。 */
function purgeMapNodeResources(nodeId: number): void {
  const ids = mapNodeSubtreeIds(nodeId);
  if (ids.length === 0) return;
  const placeholders = ids.map(() => '?').join(', ');
  getDb()
    .prepare(`DELETE FROM node_resources WHERE node_id IN (${placeholders})`)
    .run(...ids);
}

/**
 * 清空回收站：物理删除回收站中的记录及其依赖数据与磁盘文件。
 * 文档会连同其保留的关联内容一并物理删除（否则会留下无主内容）。
 */
export function purgeTrash(): TrashCounts {
  const db = getDb();
  const counts: TrashCounts = {
    document: 0,
    knowledge_point: 0,
    question: 0,
    flashcard: 0,
    map_node: 0,
    map_note: 0,
    reader_note: 0,
  };

  const run = db.transaction(() => {
    const documentRows = db
      .prepare('SELECT id FROM documents WHERE deleted_at IS NOT NULL')
      .all() as Array<{ id: number }>;
    for (const row of documentRows) {
      purgeDocumentRow(row.id);
      counts.document += 1;
    }

    // 不在已删文档下的知识点（知识闪卡随之删除）。
    const knowledgeRows = db
      .prepare('SELECT id FROM knowledge_points WHERE deleted_at IS NOT NULL')
      .all() as Array<{ id: number }>;
    for (const row of knowledgeRows) {
      purgeKnowledgePointRow(row.id);
      counts.knowledge_point += 1;
    }

    // 不在已删文档下的题目（错题闪卡随之删除）。
    const questionRows = db
      .prepare('SELECT id FROM questions WHERE deleted_at IS NOT NULL')
      .all() as Array<{ id: number }>;
    for (const row of questionRows) {
      purgeQuestionRow(row.id);
      counts.question += 1;
    }

    const flashcardRows = db
      .prepare('SELECT id FROM flashcards WHERE deleted_at IS NOT NULL')
      .all() as Array<{ id: number }>;
    for (const row of flashcardRows) {
      purgeFlashcardRow(row.id);
      counts.flashcard += 1;
    }

    // 画布便签先于节点物理删除，避免节点级联删除导致计数遗漏。
    const mapNoteRows = db
      .prepare('SELECT id FROM map_notes WHERE deleted_at IS NOT NULL')
      .all() as Array<{ id: number }>;
    for (const row of mapNoteRows) {
      db.prepare('DELETE FROM map_notes WHERE id = ?').run(row.id);
      counts.map_note += 1;
    }

    // 学习地图节点（绑定关系由外键级联删除；资源连同后代显式清理）。
    const mapNodeRows = db
      .prepare('SELECT id FROM map_nodes WHERE deleted_at IS NOT NULL')
      .all() as Array<{ id: number }>;
    for (const row of mapNodeRows) {
      purgeMapNodeResources(row.id);
      db.prepare('DELETE FROM map_nodes WHERE id = ?').run(row.id);
      counts.map_node += 1;
    }

    // 阅读器笔记（文档整体彻底删除时其笔记已随之级联删除）。
    const readerNoteRows = db
      .prepare('SELECT id FROM reader_notes WHERE deleted_at IS NOT NULL')
      .all() as Array<{ id: number }>;
    for (const row of readerNoteRows) {
      db.prepare('DELETE FROM reader_notes WHERE id = ?').run(row.id);
      counts.reader_note += 1;
    }
  });
  run();
  return counts;
}

/** 彻底删除选中的回收站条目；仅允许操作已在回收站中的记录。 */
export function purgeTrashItems(
  items: Array<{ type: TrashItemType; id: number }>,
): TrashCounts {
  const db = getDb();
  const counts: TrashCounts = {
    document: 0,
    knowledge_point: 0,
    question: 0,
    flashcard: 0,
    map_node: 0,
    map_note: 0,
    reader_note: 0,
  };

  const tableOf = (type: TrashItemType): string =>
    type === 'document'
      ? 'documents'
      : type === 'knowledge_point'
        ? 'knowledge_points'
        : type === 'question'
          ? 'questions'
          : type === 'flashcard'
            ? 'flashcards'
            : type === 'map_node'
              ? 'map_nodes'
              : type === 'map_note'
                ? 'map_notes'
                : 'reader_notes';

  const run = db.transaction(() => {
    for (const item of items) {
      const row = db
        .prepare(`SELECT deleted_at AS deletedAt FROM ${tableOf(item.type)} WHERE id = ?`)
        .get(item.id) as { deletedAt: string | null } | undefined;
      if (!row?.deletedAt) continue;

      if (item.type === 'document') purgeDocumentRow(item.id);
      else if (item.type === 'knowledge_point') purgeKnowledgePointRow(item.id);
      else if (item.type === 'question') purgeQuestionRow(item.id);
      else if (item.type === 'flashcard') purgeFlashcardRow(item.id);
      else if (item.type === 'map_node') {
        purgeMapNodeResources(item.id);
        db.prepare('DELETE FROM map_nodes WHERE id = ?').run(item.id);
      } else if (item.type === 'map_note') {
        db.prepare('DELETE FROM map_notes WHERE id = ?').run(item.id);
      } else {
        db.prepare('DELETE FROM reader_notes WHERE id = ?').run(item.id);
      }
      counts[item.type] += 1;
    }
  });
  run();
  return counts;
}

/** 文档级关联计数（供删除确认框提示）。 */
export function describeTrashType(type: TrashItemType): string {
  return GROUP_LABELS[type];
}
