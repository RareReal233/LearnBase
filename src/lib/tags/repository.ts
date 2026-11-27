import { getDb } from '../db';
import {
  isItemTag,
  isTagItemType,
  normalizeTags,
  type ItemTag,
  type TagItemType,
} from './constants';

const TABLE_BY_TYPE: Record<TagItemType, string> = {
  knowledge_point: 'knowledge_points',
  question: 'questions',
  flashcard: 'flashcards',
};

/** 批量读取标签，返回 itemId → 标签数组（按常量顺序）。 */
export function listTagsForItems(
  itemType: TagItemType,
  itemIds: number[],
): Map<number, ItemTag[]> {
  const result = new Map<number, ItemTag[]>();
  if (itemIds.length === 0) return result;

  const placeholders = itemIds.map(() => '?').join(', ');
  const rows = getDb()
    .prepare(
      `SELECT item_id AS itemId, tag
         FROM item_tags
        WHERE item_type = ? AND item_id IN (${placeholders})
        ORDER BY item_id ASC`,
    )
    .all(itemType, ...itemIds) as Array<{ itemId: number; tag: string }>;

  for (const row of rows) {
    if (!isItemTag(row.tag)) continue;
    const list = result.get(row.itemId) ?? [];
    list.push(row.tag);
    result.set(row.itemId, list);
  }
  for (const [itemId, list] of result) result.set(itemId, normalizeTags(list));
  return result;
}

export function getItemTags(itemType: TagItemType, itemId: number): ItemTag[] {
  return listTagsForItems(itemType, [itemId]).get(itemId) ?? [];
}

/** 覆盖式保存标签；仅允许对未删除的条目打标签。 */
export function setItemTags(
  itemType: TagItemType,
  itemId: number,
  values: unknown,
): { ok: true; tags: ItemTag[] } | { ok: false; error: string } {
  if (!isTagItemType(itemType)) return { ok: false, error: '无效的标签对象类型。' };
  const table = TABLE_BY_TYPE[itemType];
  const exists = getDb()
    .prepare(`SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL`)
    .get(itemId);
  if (!exists) return { ok: false, error: '条目不存在或已在回收站。' };

  const tags = normalizeTags(values);
  const db = getDb();
  const run = db.transaction(() => {
    db.prepare('DELETE FROM item_tags WHERE item_type = ? AND item_id = ?').run(itemType, itemId);
    const insert = db.prepare(
      'INSERT INTO item_tags (item_type, item_id, tag) VALUES (?, ?, ?)',
    );
    for (const tag of tags) insert.run(itemType, itemId, tag);
  });
  run();
  return { ok: true, tags };
}
