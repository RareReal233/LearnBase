import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * 知识点检查脚本：
 *   npx tsx scripts/check-kp.ts [documentId]
 * 输出知识点计数、location 空值数、重复数（同文档 location+content 重复的多余条目数）。
 */

const dbPath = path.join(process.cwd(), 'data', 'learnbase.db');
if (!fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}，请先启动应用并导入文档。`);
  process.exitCode = 1;
  process.exit();
}

let documentId: number | null = null;
const arg = process.argv[2];
if (arg !== undefined) {
  const parsed = Number.parseInt(arg, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    console.error(`无效的 documentId：${arg}`);
    process.exitCode = 1;
    process.exit();
  }
  documentId = parsed;
}

const db = new Database(dbPath, { readonly: true });

function count(sqlWithoutScope: string, sqlWithScope: string): number {
  const row =
    documentId === null
      ? (db.prepare(sqlWithoutScope).get() as { c: number })
      : (db.prepare(sqlWithScope).get(documentId) as { c: number });
  return Number(row.c);
}

const total = count(
  'SELECT COUNT(*) AS c FROM knowledge_points',
  'SELECT COUNT(*) AS c FROM knowledge_points WHERE document_id = ?',
);

const emptyLocations = count(
  "SELECT COUNT(*) AS c FROM knowledge_points WHERE location IS NULL OR TRIM(location) = ''",
  "SELECT COUNT(*) AS c FROM knowledge_points WHERE document_id = ? AND (location IS NULL OR TRIM(location) = '')",
);

const duplicateExtra = count(
  `SELECT COALESCE(SUM(n - 1), 0) AS c FROM (
     SELECT COUNT(*) AS n
       FROM knowledge_points
      GROUP BY document_id, location, content
     HAVING COUNT(*) > 1
   )`,
  `SELECT COALESCE(SUM(n - 1), 0) AS c FROM (
     SELECT COUNT(*) AS n
       FROM knowledge_points
      WHERE document_id = ?
      GROUP BY document_id, location, content
     HAVING COUNT(*) > 1
   )`,
);

const scopeLabel = documentId === null ? '全部文档' : `document_id=${documentId}`;
console.log(`范围：${scopeLabel}`);
console.log(`知识点计数：${total}`);
console.log(`location 空值数：${emptyLocations}`);
console.log(`重复数（多余条目）：${duplicateExtra}`);
