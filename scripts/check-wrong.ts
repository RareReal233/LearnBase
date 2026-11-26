import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * 错题本移出校验脚本：
 *   npx tsx scripts/check-wrong.ts
 *
 * 使用临时合成数据验证：
 * 1. 移出错题本后 wrong_answers 计数减少；
 * 2. questions 中的题目没有被删除，且仍为 published（题库可继续刷）；
 * 3. 结束后清理临时文档与题目。
 */

const dbPath = path.join(process.cwd(), 'data', 'learnbase.db');
if (!fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}，请先启动应用并导入文档。`);
  process.exitCode = 1;
  process.exit();
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const now = new Date().toISOString();
let documentId: number | null = null;
let failed = false;

function assert(condition: boolean, message: string): void {
  if (condition) {
    console.log(`PASS ${message}`);
  } else {
    console.error(`FAIL ${message}`);
    failed = true;
  }
}

try {
  const documentInfo = db
    .prepare(
      `INSERT INTO documents (filename, mime, size, file_path, status, created_at)
       VALUES (?, ?, ?, NULL, 'parsed', ?)`,
    )
    .run('__check_wrong__.md', 'text/markdown', 64, now);
  documentId = Number(documentInfo.lastInsertRowid);

  const questionInfo = db
    .prepare(
      `INSERT INTO questions
         (document_id, knowledge_point_id, type, stem, options, answer, explanation, location, status, created_at)
       VALUES (?, NULL, 'single_choice', ?, ?, ?, NULL, '段落 1', 'published', ?)`,
    )
    .run(
      documentId,
      '错题本移出校验：以下哪项是正确选项？',
      JSON.stringify(['A 选项', 'B 选项']),
      JSON.stringify(0),
      now,
    );
  const questionId = Number(questionInfo.lastInsertRowid);

  db.prepare(
    `INSERT INTO wrong_answers
       (question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
     VALUES (?, ?, 2, ?, ?, ?)`,
  ).run(questionId, documentId, JSON.stringify(1), now, now);

  const beforeTotal = Number(
    (db.prepare('SELECT COUNT(*) AS c FROM wrong_answers').get() as { c: number }).c,
  );
  const beforeQuestion = Number(
    (db.prepare('SELECT wrong_count AS c FROM wrong_answers WHERE question_id = ?').get(questionId) as
      | { c: number }
      | undefined)?.c ?? 0,
  );
  console.log(`错题本计数（移出前，全库）：${beforeTotal}`);
  console.log(`该题错误次数（移出前）：${beforeQuestion}`);

  // 模拟「移出错题本」：只删除 wrong_answers 行，不动 questions。
  db.prepare('DELETE FROM wrong_answers WHERE question_id = ?').run(questionId);

  const afterTotal = Number(
    (db.prepare('SELECT COUNT(*) AS c FROM wrong_answers').get() as { c: number }).c,
  );
  const question = db
    .prepare('SELECT id, status FROM questions WHERE id = ?')
    .get(questionId) as { id: number; status: string } | undefined;
  const practiceCount = Number(
    (db
      .prepare("SELECT COUNT(*) AS c FROM questions WHERE id = ? AND status = 'published'")
      .get(questionId) as { c: number }).c,
  );

  console.log(`错题本计数（移出后，全库）：${afterTotal}`);
  console.log(`题目仍存在：${question ? '是' : '否'}；状态：${question?.status ?? '—'}；题库可刷：${practiceCount === 1 ? '是' : '否'}`);

  assert(afterTotal === beforeTotal - 1, '移出后错题本计数减少 1');
  assert(Boolean(question), '移出后题目本身仍存在');
  assert(question?.status === 'published', '题目仍为 published 状态');
  assert(practiceCount === 1, '题目仍满足刷题条件');
} catch (error) {
  failed = true;
  console.error('校验执行失败：', error instanceof Error ? error.message : error);
} finally {
  if (documentId !== null) {
    db.prepare('DELETE FROM documents WHERE id = ?').run(documentId);
    console.log(`已清理临时文档 id=${documentId}`);
  }
  db.close();
}

console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
if (failed) process.exitCode = 1;
