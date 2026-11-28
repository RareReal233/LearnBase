import { getDb } from '../db';
import {
  computeNodeProgress,
  listMapBindings,
  type BoundItem,
  type NodeProgress,
} from './progress';

export type MapLevel = 'chapter' | 'section' | 'subsection';
export type DifficultySource = 'catalog' | 'search' | 'model';

export type OutOfScopeTopic = { title: string; reason: string };

export type NodeResourceSource = 'search' | 'manual' | 'ai_pick';

export type NodeResource = {
  id: number;
  title: string;
  url: string;
  kind: string;
  source: NodeResourceSource;
  note: string;
  broken: boolean;
  pinned: boolean;
  createdAt: string;
};

export type MapNodeRecord = {
  id: number;
  parentId: number | null;
  level: MapLevel;
  ordinal: number;
  title: string;
  difficulty: number;
  difficultySource: DifficultySource | null;
  documentId: number | null;
  location: string | null;
  doneByUser: boolean;
  /** 自定义画布坐标；NULL 表示使用自动树布局。 */
  posX: number | null;
  posY: number | null;
  resources: NodeResource[];
  bindings: BoundItem[];
  progress: NodeProgress;
};

export type LearningMap = {
  id: number;
  documentId: number;
  filename: string;
  subject: string;
  edition: string | null;
  hasCatalog: boolean;
  outOfScope: OutOfScopeTopic[];
  updatedAt: string;
  nodes: MapNodeRecord[];
};

export type MapSummary = {
  id: number;
  documentId: number;
  filename: string;
  subject: string;
  edition: string | null;
  nodeCount: number;
  updatedAt: string;
};

export type GeneratedNode = {
  title: string;
  difficulty: number;
  documentId: number | null;
  location: string | null;
  children: GeneratedNode[];
};

type MapRow = {
  id: number;
  documentId: number;
  filename: string;
  subject: string;
  edition: string | null;
  hasCatalog: number;
  outOfScope: string | null;
  updatedAt: string;
};

type NodeRow = {
  id: number;
  parentId: number | null;
  level: string;
  ordinal: number;
  title: string;
  difficulty: number | null;
  difficultySource: string | null;
  documentId: number | null;
  location: string | null;
  doneByUser: number;
  posX: number | null;
  posY: number | null;
};

function parseOutOfScope(raw: string | null): OutOfScopeTopic[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    return data
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const title = String((entry as { title?: unknown }).title ?? '').trim();
        const reason = String((entry as { reason?: unknown }).reason ?? '').trim();
        return title ? { title, reason } : null;
      })
      .filter((entry): entry is OutOfScopeTopic => entry !== null);
  } catch {
    return [];
  }
}

/** 已建图的地图列表（来源文档已删的地图不展示）。 */
export function listMaps(): MapSummary[] {
  return getDb()
    .prepare(
      `SELECT m.id, m.document_id AS documentId, m.subject, m.edition,
              m.updated_at AS updatedAt, d.filename,
              (SELECT COUNT(*) FROM map_nodes n WHERE n.map_id = m.id AND n.deleted_at IS NULL) AS nodeCount
         FROM maps m
         JOIN documents d ON d.id = m.document_id
        WHERE d.deleted_at IS NULL
        ORDER BY m.updated_at DESC, m.id DESC`,
    )
    .all() as MapSummary[];
}

export function getLearningMap(mapId: number): LearningMap | null {
  const db = getDb();
  const map = db
    .prepare(
      `SELECT m.id, m.document_id AS documentId, m.subject, m.edition,
              m.has_catalog AS hasCatalog, m.out_of_scope AS outOfScope,
              m.updated_at AS updatedAt, d.filename
         FROM maps m
         JOIN documents d ON d.id = m.document_id
        WHERE m.id = ?`,
    )
    .get(mapId) as MapRow | undefined;

  if (!map) return null;

  const rows = db
    .prepare(
      `SELECT id, parent_id AS parentId, level, ordinal, title, difficulty,
              difficulty_source AS difficultySource, document_id AS documentId,
              location, done_by_user AS doneByUser, pos_x AS posX, pos_y AS posY
         FROM map_nodes
        WHERE map_id = ? AND deleted_at IS NULL
        ORDER BY level ASC, ordinal ASC, id ASC`,
    )
    .all(mapId) as NodeRow[];

  const resourceRows = db
    .prepare(
      `SELECT r.id, r.node_id AS nodeId, r.title, r.url, r.kind, r.source, r.note, r.broken,
              r.pinned, r.created_at AS createdAt
         FROM node_resources r
         JOIN map_nodes n ON n.id = r.node_id
        WHERE n.map_id = ?
        ORDER BY r.pinned DESC, r.id ASC`,
    )
    .all(mapId) as Array<{ nodeId: number } & NodeResource>;

  const resourcesByNode = new Map<number, NodeResource[]>();
  for (const row of resourceRows) {
    const list = resourcesByNode.get(row.nodeId) ?? [];
    list.push({
      id: row.id,
      title: row.title,
      url: row.url,
      kind: row.kind,
      source: row.source === 'manual' ? 'manual' : row.source === 'ai_pick' ? 'ai_pick' : 'search',
      note: row.note ?? '',
      broken: Boolean(row.broken),
      pinned: Boolean(row.pinned),
      createdAt: row.createdAt,
    });
    resourcesByNode.set(row.nodeId, list);
  }

  const baseNodes = rows.map((row) => ({
    id: row.id,
    parentId: row.parentId,
    level: row.level as MapLevel,
    ordinal: row.ordinal,
    title: row.title,
    difficulty: row.difficulty ?? 3,
    difficultySource: (row.difficultySource as DifficultySource | null) ?? null,
    documentId: row.documentId,
    location: row.location,
    doneByUser: Boolean(row.doneByUser),
    posX: row.posX,
    posY: row.posY,
    resources: resourcesByNode.get(row.id) ?? [],
  }));

  const bindings = listMapBindings(mapId);
  const progress = computeNodeProgress(
    baseNodes.map((node) => ({ id: node.id, parentId: node.parentId, location: node.location })),
    bindings,
  );

  const emptyProgress: NodeProgress = {
    readingStart: null,
    readingEnd: null,
    review: null,
    practice: null,
    bindingCount: 0,
  };

  return {
    id: map.id,
    documentId: map.documentId,
    filename: map.filename,
    subject: map.subject,
    edition: map.edition,
    hasCatalog: Boolean(map.hasCatalog),
    outOfScope: parseOutOfScope(map.outOfScope),
    updatedAt: map.updatedAt,
    nodes: baseNodes.map((node) => ({
      ...node,
      bindings: bindings.get(node.id) ?? [],
      progress: progress.get(node.id) ?? emptyProgress,
    })),
  };
}

export type LocationOption = { location: string; preview: string };

/** 文档下可用于绑定节点的原文位置（location + 摘要）。 */
export function listDocumentLocations(documentId: number): LocationOption[] {
  const rows = getDb()
    .prepare(
      `SELECT location, content FROM raw_passages
        WHERE document_id = ?
        ORDER BY ordinal ASC`,
    )
    .all(documentId) as Array<{ location: string; content: string }>;

  return rows.map((row) => ({
    location: row.location,
    preview: row.content.replace(/\s+/g, ' ').trim().slice(0, 60),
  }));
}

/** 绑定/清除节点的原文位置；location 为空时同时清空 documentId。 */
export function setNodeLocation(
  nodeId: number,
  documentId: number | null,
  location: string | null,
): boolean {
  const info = getDb()
    .prepare(
      'UPDATE map_nodes SET document_id = ?, location = ? WHERE id = ? AND deleted_at IS NULL',
    )
    .run(location ? documentId : null, location || null, nodeId);
  return info.changes > 0;
}

/** 批量写入检索到的外部资源（同一节点同一 URL 去重），返回新增数量。 */
export function addNodeResources(
  nodeId: number,
  resources: Array<{ title: string; url: string; kind: string }>,
): number {
  if (resources.length === 0) return 0;
  const db = getDb();
  const insert = db.prepare(
    `INSERT OR IGNORE INTO node_resources (node_id, title, url, kind, source, note, created_at)
     VALUES (?, ?, ?, ?, 'search', '', ?)`,
  );
  const now = new Date().toISOString();
  let added = 0;
  const run = db.transaction(() => {
    for (const resource of resources) {
      const info = insert.run(nodeId, resource.title, resource.url, resource.kind, now);
      added += info.changes;
    }
  });
  run();
  return added;
}

/** 手动添加单条外部资源；同节点同 URL 已存在时返回 null。 */
export function addManualNodeResource(
  nodeId: number,
  resource: { title: string; url: string; kind: string; note: string },
): NodeResource | null {
  const db = getDb();
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO node_resources (node_id, title, url, kind, source, note, created_at)
       VALUES (?, ?, ?, ?, 'manual', ?, ?)`,
    )
    .run(nodeId, resource.title, resource.url, resource.kind, resource.note, new Date().toISOString());

  if (info.changes === 0) return null;

  const row = db
    .prepare(
      `SELECT id, title, url, kind, source, note, broken, pinned, created_at AS createdAt
         FROM node_resources WHERE id = ?`,
    )
    .get(Number(info.lastInsertRowid)) as NodeResource;

  return {
    id: row.id,
    title: row.title,
    url: row.url,
    kind: row.kind,
    source: 'manual',
    note: row.note,
    broken: Boolean(row.broken),
    pinned: Boolean(row.pinned),
    createdAt: row.createdAt,
  };
}

/** 确认写入挑选后的资源候选；重复 (node_id,url) 自动忽略。 */
export function addNodeResourceEntries(
  entries: Array<{
    nodeId: number;
    title: string;
    url: string;
    kind: string;
    source: NodeResourceSource;
    note: string;
  }>,
): number {
  if (entries.length === 0) return 0;
  const db = getDb();
  const insert = db.prepare(
    `INSERT OR IGNORE INTO node_resources (node_id, title, url, kind, source, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const now = new Date().toISOString();
  let added = 0;
  const run = db.transaction(() => {
    for (const entry of entries) {
      added += insert.run(
        entry.nodeId,
        entry.title,
        entry.url,
        entry.kind,
        entry.source,
        entry.note,
        now,
      ).changes;
    }
  });
  run();
  return added;
}

/** 删除某地图下的单条外部资源。 */
export function deleteNodeResource(mapId: number, resourceId: number): boolean {
  const info = getDb()
    .prepare(
      `DELETE FROM node_resources
        WHERE id = ?
          AND node_id IN (SELECT id FROM map_nodes WHERE map_id = ?)`,
    )
    .run(resourceId, mapId);
  return info.changes > 0;
}

/** 批量删除本图内的外部资源，返回实际删除条数。 */
export function deleteNodeResources(mapId: number, resourceIds: number[]): number {
  if (resourceIds.length === 0) return 0;
  const placeholders = resourceIds.map(() => '?').join(', ');
  const info = getDb()
    .prepare(
      `DELETE FROM node_resources
        WHERE id IN (${placeholders})
          AND node_id IN (SELECT id FROM map_nodes WHERE map_id = ?)`,
    )
    .run(...resourceIds, mapId);
  return info.changes;
}

/** 编辑外部资源的标题/备注/失效标记/置顶/来源；只允许修改本图内的资源。 */
export function updateNodeResource(
  mapId: number,
  resourceId: number,
  patch: {
    title?: string;
    note?: string;
    broken?: boolean;
    pinned?: boolean;
    source?: NodeResourceSource;
  },
): boolean {
  const sets: string[] = [];
  const values: Array<string | number> = [];
  if (patch.title !== undefined) {
    sets.push('title = ?');
    values.push(patch.title);
  }
  if (patch.note !== undefined) {
    sets.push('note = ?');
    values.push(patch.note);
  }
  if (patch.broken !== undefined) {
    sets.push('broken = ?');
    values.push(patch.broken ? 1 : 0);
  }
  if (patch.pinned !== undefined) {
    sets.push('pinned = ?');
    values.push(patch.pinned ? 1 : 0);
  }
  if (patch.source !== undefined) {
    sets.push('source = ?');
    values.push(patch.source);
  }
  if (sets.length === 0) return false;

  const info = getDb()
    .prepare(
      `UPDATE node_resources SET ${sets.join(', ')}
        WHERE id = ?
          AND node_id IN (SELECT id FROM map_nodes WHERE map_id = ?)`,
    )
    .run(...values, resourceId, mapId);
  return info.changes > 0;
}

/** 批量编辑资源状态/备注/来源，返回实际更新条数。 */
export function updateNodeResources(
  mapId: number,
  resourceIds: number[],
  patch: {
    broken?: boolean;
    pinned?: boolean;
    source?: NodeResourceSource;
    note?: string;
    noteMode?: 'replace' | 'append';
  },
): number {
  if (resourceIds.length === 0) return 0;
  const sets: string[] = [];
  const values: Array<string | number> = [];
  if (patch.broken !== undefined) {
    sets.push('broken = ?');
    values.push(patch.broken ? 1 : 0);
  }
  if (patch.pinned !== undefined) {
    sets.push('pinned = ?');
    values.push(patch.pinned ? 1 : 0);
  }
  if (patch.source !== undefined) {
    sets.push('source = ?');
    values.push(patch.source);
  }
  if (patch.note !== undefined) {
    if (patch.noteMode === 'append') {
      sets.push(
        `note = CASE
          WHEN note = '' THEN ?
          WHEN instr(note, ?) > 0 THEN note
          ELSE substr(note || ' / ' || ?, 1, 240)
        END`,
      );
      values.push(patch.note, patch.note, patch.note);
    } else {
      sets.push('note = ?');
      values.push(patch.note);
    }
  }
  if (sets.length === 0) return 0;

  const placeholders = resourceIds.map(() => '?').join(', ');
  const info = getDb()
    .prepare(
      `UPDATE node_resources SET ${sets.join(', ')}
        WHERE id IN (${placeholders})
          AND node_id IN (SELECT id FROM map_nodes WHERE map_id = ?)`,
    )
    .run(...values, ...resourceIds, mapId);
  return info.changes;
}

export type NodeResourceRestoreInput = {
  id: number;
  nodeId: number;
  title: string;
  url: string;
  kind: string;
  source: NodeResourceSource;
  note: string;
  broken: boolean;
  pinned: boolean;
  createdAt: string;
};

/** 撤销删除：按原 id 与字段恢复资源；节点不属于本图或 id 已存在时忽略。 */
export function restoreNodeResources(
  mapId: number,
  entries: NodeResourceRestoreInput[],
): number {
  if (entries.length === 0) return 0;
  const db = getDb();
  const nodeIds = new Set(
    (
      db.prepare('SELECT id FROM map_nodes WHERE map_id = ?').all(mapId) as Array<{ id: number }>
    ).map((row) => row.id),
  );
  const insert = db.prepare(
    `INSERT OR IGNORE INTO node_resources
       (id, node_id, title, url, kind, source, note, broken, pinned, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let added = 0;
  const run = db.transaction(() => {
    for (const entry of entries) {
      if (!nodeIds.has(entry.nodeId)) continue;
      added += insert.run(
        entry.id,
        entry.nodeId,
        entry.title,
        entry.url,
        entry.kind,
        entry.source,
        entry.note,
        entry.broken ? 1 : 0,
        entry.pinned ? 1 : 0,
        entry.createdAt,
      ).changes;
    }
  });
  run();
  return added;
}

/** 节点下是否存在指定原文位置（用于校验手工绑定）。 */
export function documentHasLocation(documentId: number, location: string): boolean {
  const row = getDb()
    .prepare('SELECT 1 AS ok FROM raw_passages WHERE document_id = ? AND location = ? LIMIT 1')
    .get(documentId, location);
  return Boolean(row);
}

export function mapExists(mapId: number): boolean {
  const row = getDb().prepare('SELECT id FROM maps WHERE id = ?').get(mapId);
  return Boolean(row);
}

export function getMapDocumentId(mapId: number): number | null {
  const row = getDb()
    .prepare('SELECT document_id AS documentId FROM maps WHERE id = ?')
    .get(mapId) as { documentId: number } | undefined;
  return row?.documentId ?? null;
}

/** 覆盖式写入一份新生成的路线（旧节点与其绑定一并清除）。 */
export function saveGeneratedMap(input: {
  documentId: number;
  subject: string;
  edition: string | null;
  hasCatalog: boolean;
  outOfScope: OutOfScopeTopic[];
  nodes: GeneratedNode[];
}): number {
  const db = getDb();
  const now = new Date().toISOString();

  const run = db.transaction(() => {
    const existing = db
      .prepare('SELECT id FROM maps WHERE document_id = ?')
      .get(input.documentId) as { id: number } | undefined;

    let mapId: number;
    if (existing) {
      mapId = existing.id;
      db.prepare('DELETE FROM map_nodes WHERE map_id = ?').run(mapId);
      db.prepare(
        `UPDATE maps
            SET subject = ?, edition = ?, has_catalog = ?, out_of_scope = ?, updated_at = ?
          WHERE id = ?`,
      ).run(
        input.subject,
        input.edition,
        input.hasCatalog ? 1 : 0,
        JSON.stringify(input.outOfScope),
        now,
        mapId,
      );
    } else {
      const info = db
        .prepare(
          `INSERT INTO maps (document_id, subject, edition, has_catalog, out_of_scope, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.documentId,
          input.subject,
          input.edition,
          input.hasCatalog ? 1 : 0,
          JSON.stringify(input.outOfScope),
          now,
          now,
        );
      mapId = Number(info.lastInsertRowid);
    }

    const insert = db.prepare(
      `INSERT INTO map_nodes
         (map_id, parent_id, level, ordinal, title, difficulty, difficulty_source,
          document_id, location, done_by_user, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'model', ?, ?, 0, ?)`,
    );

    const levelOf = (depth: number): MapLevel =>
      depth === 0 ? 'chapter' : depth === 1 ? 'section' : 'subsection';

    const insertAll = (nodes: GeneratedNode[], parentId: number | null, depth: number): void => {
      nodes.forEach((node, index) => {
        const info = insert.run(
          mapId,
          parentId,
          levelOf(depth),
          index,
          node.title,
          node.difficulty,
          node.documentId,
          node.location,
          now,
        );
        const childId = Number(info.lastInsertRowid);
        if (node.children.length > 0 && depth < 2) {
          insertAll(node.children, childId, depth + 1);
        }
      });
    };

    insertAll(input.nodes, null, 0);
    return mapId;
  });

  return run();
}

const PARENT_LEVEL: Record<MapLevel, MapLevel | null> = {
  chapter: null,
  section: 'chapter',
  subsection: 'section',
};

export function createNode(input: {
  mapId: number;
  parentId: number | null;
  level: MapLevel;
  title: string;
  difficulty?: number;
}): { ok: true; id: number } | { ok: false; error: string } {
  const db = getDb();
  const title = input.title.trim();
  if (!title) return { ok: false, error: '节点名称不能为空。' };
  if (title.length > 120) return { ok: false, error: '节点名称不能超过 120 个字符。' };

  if (!mapExists(input.mapId)) return { ok: false, error: '地图不存在。' };

  if (input.parentId === null) {
    if (input.level !== 'chapter') return { ok: false, error: '顶层节点只能是章。' };
  } else {
    const parent = db
      .prepare('SELECT id, level FROM map_nodes WHERE id = ? AND map_id = ? AND deleted_at IS NULL')
      .get(input.parentId, input.mapId) as { id: number; level: string } | undefined;
    if (!parent) return { ok: false, error: '父节点不存在或已在回收站。' };
    if (PARENT_LEVEL[input.level] !== parent.level) {
      return { ok: false, error: '层级不合法：章下只能建节，节下只能建小节。' };
    }
  }

  const difficulty =
    Number.isInteger(input.difficulty) && input.difficulty! >= 1 && input.difficulty! <= 5
      ? input.difficulty
      : 3;

  const nextOrdinal = db
    .prepare(
      `SELECT COALESCE(MAX(ordinal), -1) AS maxOrdinal FROM map_nodes
        WHERE map_id = ? AND ${input.parentId === null ? 'parent_id IS NULL' : 'parent_id = ?'}
          AND deleted_at IS NULL`,
    )
    .get(
      ...(input.parentId === null ? [input.mapId] : [input.mapId, input.parentId]),
    ) as { maxOrdinal: number };

  const info = db
    .prepare(
      `INSERT INTO map_nodes
         (map_id, parent_id, level, ordinal, title, difficulty, difficulty_source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .run(
      input.mapId,
      input.parentId,
      input.level,
      nextOrdinal.maxOrdinal + 1,
      title,
      difficulty,
      new Date().toISOString(),
    );

  return { ok: true, id: Number(info.lastInsertRowid) };
}

export function renameNode(nodeId: number, title: string): boolean {
  const next = title.trim();
  if (!next || next.length > 120) return false;
  const info = getDb()
    .prepare('UPDATE map_nodes SET title = ? WHERE id = ? AND deleted_at IS NULL')
    .run(next, nodeId);
  return info.changes > 0;
}

export function setNodeDone(nodeId: number, done: boolean): boolean {
  const info = getDb()
    .prepare('UPDATE map_nodes SET done_by_user = ? WHERE id = ? AND deleted_at IS NULL')
    .run(done ? 1 : 0, nodeId);
  return info.changes > 0;
}

/** 写入节点自定义画布坐标；传 null 表示回到自动布局。 */
export function setNodePosition(nodeId: number, x: number | null, y: number | null): boolean {
  if (x === null || y === null) {
    const info = getDb()
      .prepare('UPDATE map_nodes SET pos_x = NULL, pos_y = NULL WHERE id = ? AND deleted_at IS NULL')
      .run(nodeId);
    return info.changes > 0;
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const info = getDb()
    .prepare('UPDATE map_nodes SET pos_x = ?, pos_y = ? WHERE id = ? AND deleted_at IS NULL')
    .run(Math.round(x), Math.round(y), nodeId);
  return info.changes > 0;
}

/** 清空一张地图全部节点的自定义坐标，回到自动树布局。 */
export function resetMapNodePositions(mapId: number): number {
  const info = getDb()
    .prepare('UPDATE map_nodes SET pos_x = NULL, pos_y = NULL WHERE map_id = ? AND deleted_at IS NULL')
    .run(mapId);
  return info.changes;
}

/** 批量写入坐标（拖动子树 / 多选移动），任一节点不属于该地图则整批失败。 */
export function setNodePositions(
  mapId: number,
  positions: Array<{ id: number; x: number; y: number }>,
): { ok: true } | { ok: false; error: string } {
  const db = getDb();
  const valid = new Set(
    (
      db
        .prepare('SELECT id FROM map_nodes WHERE map_id = ? AND deleted_at IS NULL')
        .all(mapId) as Array<{ id: number }>
    ).map((row) => row.id),
  );

  for (const item of positions) {
    if (!valid.has(item.id)) return { ok: false, error: '存在不属于该地图的节点。' };
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) {
      return { ok: false, error: '节点坐标无效。' };
    }
  }

  const update = db.prepare('UPDATE map_nodes SET pos_x = ?, pos_y = ? WHERE id = ? AND map_id = ?');
  const run = db.transaction(() => {
    for (const item of positions) {
      update.run(Math.round(item.x), Math.round(item.y), item.id, mapId);
    }
  });
  run();
  return { ok: true };
}

export function getNodeMapId(nodeId: number): number | null {
  const row = getDb()
    .prepare('SELECT map_id AS mapId FROM map_nodes WHERE id = ?')
    .get(nodeId) as { mapId: number } | undefined;
  return row?.mapId ?? null;
}

/** 同一父级内重排节点；要求 orderedIds 与现有子节点集合完全一致。 */
export function reorderNodes(
  mapId: number,
  parentId: number | null,
  orderedIds: number[],
): { ok: true } | { ok: false; error: string } {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id FROM map_nodes
        WHERE map_id = ? AND ${parentId === null ? 'parent_id IS NULL' : 'parent_id = ?'}
          AND deleted_at IS NULL`,
    )
    .all(...(parentId === null ? [mapId] : [mapId, parentId])) as Array<{ id: number }>;

  const current = new Set(rows.map((row) => row.id));
  if (current.size !== orderedIds.length) {
    return { ok: false, error: '排序列表必须包含该父级下的全部节点。' };
  }
  for (const id of orderedIds) {
    if (!current.has(id)) return { ok: false, error: '存在不属于该父级的节点。' };
  }

  const update = db.prepare('UPDATE map_nodes SET ordinal = ? WHERE id = ?');
  const run = db.transaction(() => {
    orderedIds.forEach((id, index) => update.run(index, id));
  });
  run();
  return { ok: true };
}

/** 软删除节点及其全部后代（使用同一时间戳，便于成批恢复）。 */
export function softDeleteNode(nodeId: number): { ok: true; deleted: number } | { ok: false; error: string } {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM map_nodes WHERE id = ? AND deleted_at IS NULL')
    .get(nodeId);
  if (!row) return { ok: false, error: '节点不存在或已在回收站。' };

  const now = new Date().toISOString();
  let deleted = 0;
  const run = db.transaction(() => {
    const mark = db.prepare('UPDATE map_nodes SET deleted_at = ? WHERE id = ?');
    const collect = (id: number): void => {
      mark.run(now, id);
      deleted += 1;
      const children = db
        .prepare('SELECT id FROM map_nodes WHERE parent_id = ? AND deleted_at IS NULL')
        .all(id) as Array<{ id: number }>;
      for (const child of children) collect(child.id);
    };
    collect(nodeId);
  });
  run();
  return { ok: true, deleted };
}

/** 批量软删除节点及其后代（同一时间戳；重叠的父子节点只删一次）。 */
export function softDeleteNodes(
  mapId: number,
  nodeIds: number[],
): { ok: true; deleted: number } | { ok: false; error: string } {
  const db = getDb();
  const roots = [...new Set(nodeIds)];
  if (roots.length === 0) return { ok: false, error: '请选择要删除的节点。' };

  const rows = db
    .prepare('SELECT id FROM map_nodes WHERE map_id = ? AND deleted_at IS NULL')
    .all(mapId) as Array<{ id: number }>;
  const valid = new Set(rows.map((row) => row.id));
  for (const id of roots) {
    if (!valid.has(id)) return { ok: false, error: '存在不属于该地图的节点。' };
  }

  const now = new Date().toISOString();
  let deleted = 0;
  const mark = db.prepare('UPDATE map_nodes SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');
  const collect = (id: number): void => {
    const info = mark.run(now, id);
    if (info.changes === 0) return;
    deleted += 1;
    const children = db
      .prepare('SELECT id FROM map_nodes WHERE parent_id = ? AND deleted_at IS NULL')
      .all(id) as Array<{ id: number }>;
    for (const child of children) collect(child.id);
  };

  db.transaction(() => {
    for (const id of roots) collect(id);
  })();

  return { ok: true, deleted };
}

/** 清空某节点及其全部后代的自定义坐标，让子树回到自动布局。 */
export function resetNodeSubtreePositions(
  mapId: number,
  nodeId: number,
): { ok: true; reset: number } | { ok: false; error: string } {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM map_nodes WHERE id = ? AND map_id = ? AND deleted_at IS NULL')
    .get(nodeId, mapId);
  if (!row) return { ok: false, error: '节点不存在或已在回收站。' };

  const ids: number[] = [];
  const collect = (id: number): void => {
    ids.push(id);
    const children = db
      .prepare('SELECT id FROM map_nodes WHERE parent_id = ? AND deleted_at IS NULL')
      .all(id) as Array<{ id: number }>;
    for (const child of children) collect(child.id);
  };
  collect(nodeId);

  const update = db.prepare('UPDATE map_nodes SET pos_x = NULL, pos_y = NULL WHERE id = ?');
  db.transaction(() => {
    for (const id of ids) update.run(id);
  })();

  return { ok: true, reset: ids.length };
}

export type MapNoteRecord = {
  id: number;
  mapId: number;
  nodeId: number | null;
  x: number;
  y: number;
  text: string;
  createdAt: string;
};

const NOTE_TEXT_MAX = 500;
const NOTE_COORD_LIMIT = 100000;

function normalizeCoord(value: number): number | null {
  if (!Number.isFinite(value) || Math.abs(value) > NOTE_COORD_LIMIT) return null;
  return Math.round(value);
}

/** 地图便签：不展示挂在已软删节点上的备注（节点恢复后备注自动回来）。 */
export function listMapNotes(mapId: number): MapNoteRecord[] {
  return getDb()
    .prepare(
      `SELECT n.id, n.map_id AS mapId, n.node_id AS nodeId, n.x, n.y, n.text,
              n.created_at AS createdAt
         FROM map_notes n
         LEFT JOIN map_nodes m ON m.id = n.node_id
        WHERE n.map_id = ?
          AND n.deleted_at IS NULL
          AND (n.node_id IS NULL OR m.deleted_at IS NULL)
        ORDER BY n.id ASC`,
    )
    .all(mapId) as MapNoteRecord[];
}

export function createMapNote(input: {
  mapId: number;
  nodeId: number | null;
  x: number;
  y: number;
  text: string;
}): { ok: true; id: number } | { ok: false; error: string } {
  if (!mapExists(input.mapId)) return { ok: false, error: '地图不存在。' };
  const text = input.text.trim();
  if (!text) return { ok: false, error: '便签内容不能为空。' };
  if (text.length > NOTE_TEXT_MAX) {
    return { ok: false, error: `便签内容不能超过 ${NOTE_TEXT_MAX} 个字符。` };
  }
  const x = normalizeCoord(input.x);
  const y = normalizeCoord(input.y);
  if (x === null || y === null) return { ok: false, error: '便签坐标无效。' };

  if (input.nodeId !== null) {
    const node = getDb()
      .prepare('SELECT id FROM map_nodes WHERE id = ? AND map_id = ? AND deleted_at IS NULL')
      .get(input.nodeId, input.mapId);
    if (!node) return { ok: false, error: '节点不存在或已在回收站。' };
  }

  const info = getDb()
    .prepare(
      `INSERT INTO map_notes (map_id, node_id, x, y, text, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(input.mapId, input.nodeId, x, y, text, new Date().toISOString());
  return { ok: true, id: Number(info.lastInsertRowid) };
}

export function updateMapNote(
  mapId: number,
  noteId: number,
  patch: { text?: string; x?: number; y?: number },
): { ok: true } | { ok: false; error: string } {
  const sets: string[] = [];
  const values: Array<string | number> = [];

  if (patch.text !== undefined) {
    const text = patch.text.trim();
    if (!text) return { ok: false, error: '便签内容不能为空。' };
    if (text.length > NOTE_TEXT_MAX) {
      return { ok: false, error: `便签内容不能超过 ${NOTE_TEXT_MAX} 个字符。` };
    }
    sets.push('text = ?');
    values.push(text);
  }

  if (patch.x !== undefined || patch.y !== undefined) {
    if (patch.x === undefined || patch.y === undefined) {
      return { ok: false, error: '移动便签需要同时提供 x 与 y。' };
    }
    const x = normalizeCoord(patch.x);
    const y = normalizeCoord(patch.y);
    if (x === null || y === null) return { ok: false, error: '便签坐标无效。' };
    sets.push('x = ?', 'y = ?');
    values.push(x, y);
  }

  if (sets.length === 0) return { ok: true };

  const info = getDb()
    .prepare(`UPDATE map_notes SET ${sets.join(', ')} WHERE id = ? AND map_id = ? AND deleted_at IS NULL`)
    .run(...values, noteId, mapId);
  return info.changes > 0 ? { ok: true } : { ok: false, error: '便签不存在。' };
}

export function deleteMapNote(mapId: number, noteId: number): boolean {
  const info = getDb()
    .prepare('UPDATE map_notes SET deleted_at = ? WHERE id = ? AND map_id = ? AND deleted_at IS NULL')
    .run(new Date().toISOString(), noteId, mapId);
  return info.changes > 0;
}

/** 撤销删除：复用原便签 id 恢复（避免重复软删记录）。 */
export function restoreMapNote(mapId: number, noteId: number): boolean {
  const info = getDb()
    .prepare('UPDATE map_notes SET deleted_at = NULL WHERE id = ? AND map_id = ? AND deleted_at IS NOT NULL')
    .run(noteId, mapId);
  return info.changes > 0;
}
