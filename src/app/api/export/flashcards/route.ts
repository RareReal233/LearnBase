import { NextResponse } from 'next/server';
import { listFlashcards } from '@/lib/flashcards/repository';
import { buildAnkiCsv, buildObsidianMarkdown } from '@/lib/flashcards/export';
import { assertSameOrigin } from '@/lib/http/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 导出全部闪卡：Obsidian Markdown 或 Anki CSV。 */
export async function GET(request: Request) {
  const guard = assertSameOrigin(request);
  if (!guard.ok) {
    return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status });
  }

  const format = new URL(request.url).searchParams.get('format') ?? 'obsidian';
  if (format !== 'obsidian' && format !== 'anki') {
    return NextResponse.json(
      { ok: false, error: 'format 只接受 obsidian 或 anki。' },
      { status: 400 },
    );
  }

  const cards = listFlashcards();
  const date = dateKey(new Date());

  if (format === 'anki') {
    return new NextResponse(buildAnkiCsv(cards), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="learnbase-flashcards-anki-${date}.csv"`,
        'cache-control': 'no-store',
      },
    });
  }

  return new NextResponse(buildObsidianMarkdown(cards), {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': `attachment; filename="learnbase-flashcards-${date}.md"`,
      'cache-control': 'no-store',
    },
  });
}
