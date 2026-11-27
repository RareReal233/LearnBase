import { getDb } from '../db';

/**
 * 地图节点进度口径（单位：百分比 0–100）：
 * - 阅读：节点及其后代 location 对应的页码区间 [start, end]，与阅读页 localStorage
 *   记录的当前页比较；当前页 ≥ start 即计入，最高 100%（区间只有一页时到该页即 100%）。
 * - 复习：绑定闪卡/题目的掌握度均值；掌握度 = interval/(interval+7) × (1 - min(lapses,5)/5)，
 *   即间隔越长越高、遗忘越多越低；无复习状态按 0 计。
 * - 习题：绑定题目在 attempts 的整体正确率；无作答记录视为「—」。
 * - 总体：三维度中可得数值的均值（有任一维度无数据时不强行按 0 计）。
 */

export type BindingItemType = 'knowledge' | 'question' | 'flashcard';

export type BoundItem = {
  id: number;
  itemType: BindingItemType;
  itemId: number;
  title: string;
};

export type NodeProgress = {
  readingStart: number | null;
  readingEnd: number | null;
  /** 复习掌握度均值（0–100），无绑定闪卡/题目时为 null。 */
  review: number | null;
  /** 绑定题目正确率（0–100），无绑定题目或未作答时为 null。 */
  practice: number | null;
  bindingCount: number;
};

export type ProgressNode = {
  id: number;
  parentId: number | null;
  location: string | null;
};

type ReviewStateRow = { itemType: string; itemId: number; ease: number; intervalDays: number; lapses: number };

function parsePage(location: string | null): number | null {
  if (!location) return null;
  const match = /^(?:page\s+(\d+)|第\s*(\d+)\s*页|slide\s+(\d+))$/i.exec(location.trim());
  if (!match) return null;
  const value = Number(match[1] ?? match[2] ?? match[3]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function masteryOf(state: { ease: number; intervalDays: number; lapses: number }): number {
  if (state.intervalDays <= 0) return 0;
  const intervalScore = state.intervalDays / (state.intervalDays + 7);
  const lapsePenalty = 1 - Math.min(Math.max(state.lapses, 0), 5) / 5;
  return Math.round(intervalScore * lapsePenalty * 100);
}

/** 读取地图下所有节点的绑定（已删除的知识点/题目/闪卡会被过滤）。 */
export function listMapBindings(mapId: number): Map<number, BoundItem[]> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT b.id, b.node_id AS nodeId, b.item_type AS itemType, b.item_id AS itemId
         FROM map_node_bindings b
         JOIN map_nodes n ON n.id = b.node_id
        WHERE n.map_id = ?
        ORDER BY b.id ASC`,
    )
    .all(mapId) as Array<{
    id: number;
    nodeId: number;
    itemType: BindingItemType;
    itemId: number;
  }>;

  if (rows.length === 0) return new Map();

  const idsOf = (type: BindingItemType): number[] =>
    rows.filter((row) => row.itemType === type).map((row) => row.itemId);

  const titles = new Map<string, string>();

  const kpIds = idsOf('knowledge');
  if (kpIds.length > 0) {
    const placeholders = kpIds.map(() => '?').join(', ');
    const list = db
      .prepare(
        `SELECT k.id, k.title FROM knowledge_points k
           JOIN documents d ON d.id = k.document_id
          WHERE k.id IN (${placeholders}) AND k.deleted_at IS NULL AND d.deleted_at IS NULL`,
      )
      .all(...kpIds) as Array<{ id: number; title: string }>;
    for (const row of list) titles.set(`knowledge:${row.id}`, row.title);
  }

  const questionIds = idsOf('question');
  if (questionIds.length > 0) {
    const placeholders = questionIds.map(() => '?').join(', ');
    const list = db
      .prepare(
        `SELECT q.id, q.stem FROM questions q
           JOIN documents d ON d.id = q.document_id
          WHERE q.id IN (${placeholders}) AND q.deleted_at IS NULL AND d.deleted_at IS NULL`,
      )
      .all(...questionIds) as Array<{ id: number; stem: string }>;
    for (const row of list) {
      titles.set(`question:${row.id}`, row.stem.length > 60 ? `${row.stem.slice(0, 60)}…` : row.stem);
    }
  }

  const cardIds = idsOf('flashcard');
  if (cardIds.length > 0) {
    const placeholders = cardIds.map(() => '?').join(', ');
    const list = db
      .prepare(
        `SELECT f.id, f.front FROM flashcards f
          WHERE f.id IN (${placeholders}) AND f.deleted_at IS NULL`,
      )
      .all(...cardIds) as Array<{ id: number; front: string }>;
    for (const row of list) {
      titles.set(`flashcard:${row.id}`, row.front.length > 60 ? `${row.front.slice(0, 60)}…` : row.front);
    }
  }

  const result = new Map<number, BoundItem[]>();
  for (const row of rows) {
    const title = titles.get(`${row.itemType}:${row.itemId}`);
    if (!title) continue;
    const list = result.get(row.nodeId) ?? [];
    list.push({ id: row.id, itemType: row.itemType, itemId: row.itemId, title });
    result.set(row.nodeId, list);
  }
  return result;
}

/** 计算节点阅读页码区间、复习掌握度与习题正确率。 */
export function computeNodeProgress(
  nodes: ProgressNode[],
  bindings: Map<number, BoundItem[]>,
): Map<number, NodeProgress> {
  const db = getDb();
  const childrenOf = new Map<number | null, ProgressNode[]>();
  for (const node of nodes) {
    const list = childrenOf.get(node.parentId) ?? [];
    list.push(node);
    childrenOf.set(node.parentId, list);
  }

  const pageMemo = new Map<number, number[]>();
  const collectPages = (node: ProgressNode): number[] => {
    const cached = pageMemo.get(node.id);
    if (cached) return cached;
    const pages: number[] = [];
    const own = parsePage(node.location);
    if (own !== null) pages.push(own);
    for (const child of childrenOf.get(node.id) ?? []) pages.push(...collectPages(child));
    pageMemo.set(node.id, pages);
    return pages;
  };

  // 章/节进度聚合整棵子树（自身 + 后代）的绑定，便于在章节卡片上展示总体掌握情况。
  const subtreeMemo = new Map<number, number[]>();
  const collectSubtreeIds = (node: ProgressNode): number[] => {
    const cached = subtreeMemo.get(node.id);
    if (cached) return cached;
    const ids: number[] = [node.id];
    for (const child of childrenOf.get(node.id) ?? []) ids.push(...collectSubtreeIds(child));
    subtreeMemo.set(node.id, ids);
    return ids;
  };

  const questionIds: number[] = [];
  const reviewIds: Array<{ type: 'question' | 'flashcard'; id: number }> = [];
  for (const list of bindings.values()) {
    for (const item of list) {
      if (item.itemType === 'question') {
        questionIds.push(item.itemId);
        reviewIds.push({ type: 'question', id: item.itemId });
      } else if (item.itemType === 'flashcard') {
        reviewIds.push({ type: 'flashcard', id: item.itemId });
      }
    }
  }

  const stateByKey = new Map<string, ReviewStateRow>();
  if (reviewIds.length > 0) {
    const uniqueQuestionIds = [...new Set(questionIds)];
    const uniqueCardIds = [...new Set(reviewIds.filter((item) => item.type === 'flashcard').map((item) => item.id))];

    if (uniqueQuestionIds.length > 0) {
      const placeholders = uniqueQuestionIds.map(() => '?').join(', ');
      const rows = db
        .prepare(
          `SELECT item_type AS itemType, item_id AS itemId, ease, interval_days AS intervalDays, lapses
             FROM review_state
            WHERE item_type = 'question' AND item_id IN (${placeholders})`,
        )
        .all(...uniqueQuestionIds) as ReviewStateRow[];
      for (const row of rows) stateByKey.set(`question:${row.itemId}`, row);
    }

    if (uniqueCardIds.length > 0) {
      const placeholders = uniqueCardIds.map(() => '?').join(', ');
      const rows = db
        .prepare(
          `SELECT item_type AS itemType, item_id AS itemId, ease, interval_days AS intervalDays, lapses
             FROM review_state
            WHERE item_type = 'flashcard' AND item_id IN (${placeholders})`,
        )
        .all(...uniqueCardIds) as ReviewStateRow[];
      for (const row of rows) stateByKey.set(`flashcard:${row.itemId}`, row);
    }
  }

  const attemptStats = new Map<number, { total: number; correct: number }>();
  if (questionIds.length > 0) {
    const unique = [...new Set(questionIds)];
    const placeholders = unique.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT question_id AS questionId, COUNT(1) AS total, COALESCE(SUM(is_correct), 0) AS correct
           FROM attempts
          WHERE question_id IN (${placeholders})
          GROUP BY question_id`,
      )
      .all(...unique) as Array<{ questionId: number; total: number; correct: number }>;
    for (const row of rows) attemptStats.set(row.questionId, { total: row.total, correct: row.correct });
  }

  const progress = new Map<number, NodeProgress>();
  for (const node of nodes) {
    const pages = collectPages(node);
    const readingStart = pages.length > 0 ? Math.min(...pages) : null;
    const readingEnd = pages.length > 0 ? Math.max(...pages) : null;

    const bound = collectSubtreeIds(node).flatMap((id) => bindings.get(id) ?? []);
    const reviewScoped = bound.filter(
      (item) => item.itemType === 'question' || item.itemType === 'flashcard',
    );

    let review: number | null = null;
    if (reviewScoped.length > 0) {
      let total = 0;
      for (const item of reviewScoped) {
        const state = stateByKey.get(`${item.itemType}:${item.itemId}`);
        total += state ? masteryOf(state) : 0;
      }
      review = Math.round(total / reviewScoped.length);
    }

    let practice: number | null = null;
    const boundQuestions = bound.filter((item) => item.itemType === 'question');
    if (boundQuestions.length > 0) {
      let attempts = 0;
      let correct = 0;
      for (const item of boundQuestions) {
        const stats = attemptStats.get(item.itemId);
        if (!stats) continue;
        attempts += stats.total;
        correct += stats.correct;
      }
      if (attempts > 0) practice = Math.round((correct / attempts) * 100);
    }

    progress.set(node.id, {
      readingStart,
      readingEnd,
      review,
      practice,
      bindingCount: bound.length,
    });
  }

  return progress;
}
