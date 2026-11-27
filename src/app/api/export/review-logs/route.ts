import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { assertSameOrigin } from '@/lib/http/guard';
import { addLocalDays, startOfLocalDay } from '@/lib/review/time';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type LogRow = {
  reviewedAt: string;
  itemType: string;
  itemId: number;
  summary: string | null;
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
};

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 导出逐次评分流水为 CSV（含 BOM，便于 Excel 直接打开）。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json(
      { ok: false, error: guard.error },
      { status: guard.status, headers: { 'cache-control': 'no-store' } },
    );
  }

  const url = new URL(request.url);
  const daysParam = url.searchParams.get('days');
  const documentIdParam = url.searchParams.get('documentId');
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (daysParam === '7' || daysParam === '30') {
    const days = Number(daysParam);
    const start = addLocalDays(startOfLocalDay(new Date()), -(days - 1));
    conditions.push('l.reviewed_at >= ?');
    params.push(start.toISOString());
  }
  if (documentIdParam) {
    const documentId = Number(documentIdParam);
    if (Number.isInteger(documentId) && documentId > 0) {
      conditions.push("l.item_type = 'question' AND q.document_id = ?");
      params.push(documentId);
    }
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = getDb()
    .prepare(
      `SELECT l.reviewed_at AS reviewedAt,
              l.item_type AS itemType,
              l.item_id AS itemId,
              COALESCE(q.stem, f.front) AS summary,
              l.grade,
              l.was_new AS wasNew,
              l.ease_before AS easeBefore,
              l.interval_before AS intervalBefore,
              l.reps_before AS repsBefore,
              l.lapses_before AS lapsesBefore,
              l.ease_after AS easeAfter,
              l.interval_after AS intervalAfter,
              l.reps_after AS repsAfter,
              l.lapses_after AS lapsesAfter,
              l.due_after AS dueAfter
         FROM review_logs l
         LEFT JOIN questions q ON l.item_type = 'question' AND q.id = l.item_id
         LEFT JOIN flashcards f ON l.item_type = 'flashcard' AND f.id = l.item_id
         ${where}
        ORDER BY l.reviewed_at DESC, l.id DESC`,
    )
    .all(...params) as LogRow[];

  const header = [
    'reviewed_at',
    'item_type',
    'item_id',
    'summary',
    'grade',
    'was_new',
    'ease_before',
    'interval_before',
    'reps_before',
    'lapses_before',
    'ease_after',
    'interval_after',
    'reps_after',
    'lapses_after',
    'due_after',
  ];
  const lines = [
    header.join(','),
    ...rows.map((row) =>
      [
        row.reviewedAt,
        row.itemType,
        row.itemId,
        row.summary,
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
      ]
        .map(csvCell)
        .join(','),
    ),
  ];

  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(`\uFEFF${lines.join('\r\n')}\r\n`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="learnbase-review-logs-${date}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
