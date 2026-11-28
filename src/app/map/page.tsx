import type { Metadata } from 'next';
import { listDocuments } from '@/lib/documents';
import { getLearningMap, listMaps } from '@/lib/map/repository';
import { getPublicSearchSettings } from '@/lib/search/settings';
import { MapList, type MapListItem } from './map-list';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '学习地图',
};

function average(values: Array<number | null>): number | null {
  const list = values.filter((value): value is number => value !== null);
  if (list.length === 0) return null;
  return Math.round(list.reduce((sum, value) => sum + value, 0) / list.length);
}

export default async function MapPage() {
  const summaries = listMaps();
  const summaryByDocument = new Map(summaries.map((summary) => [summary.documentId, summary]));
  const search = getPublicSearchSettings();

  const documents: MapListItem[] = listDocuments().map((document) => {
    const summary = summaryByDocument.get(document.id);
    if (!summary) {
      return {
        id: document.id,
        filename: document.filename,
        mapId: null,
        subject: null,
        nodeCount: 0,
        updatedAt: null,
        progress: null,
      };
    }

    const learningMap = getLearningMap(summary.id);
    // 章级 progress 已聚合整棵子树，地图总量再在章之间取均值（与 progress.ts 口径一致）。
    const chapters = learningMap?.nodes.filter((node) => node.level === 'chapter') ?? [];
    const starts = chapters
      .map((chapter) => chapter.progress.readingStart)
      .filter((value): value is number => value !== null);
    const ends = chapters
      .map((chapter) => chapter.progress.readingEnd)
      .filter((value): value is number => value !== null);

    return {
      id: document.id,
      filename: document.filename,
      mapId: summary.id,
      subject: summary.subject,
      nodeCount: summary.nodeCount,
      updatedAt: summary.updatedAt,
      progress: {
        readingStart: starts.length > 0 ? Math.min(...starts) : null,
        readingEnd: ends.length > 0 ? Math.max(...ends) : null,
        review: average(chapters.map((chapter) => chapter.progress.review)),
        practice: average(chapters.map((chapter) => chapter.progress.practice)),
      },
    };
  });

  // 有地图的排前面（最近更新的地图优先），其余按资料导入顺序。
  documents.sort((a, b) => {
    if ((a.mapId !== null) !== (b.mapId !== null)) return a.mapId !== null ? -1 : 1;
    if (a.mapId !== null && b.mapId !== null) {
      return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || b.id - a.id;
    }
    return b.id - a.id;
  });

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">学习地图</h1>
        <p className="mt-1 text-body app-muted">
          按资料规划「章 → 节 → 小节」路线，进入地图后是思维导图画布：可平移缩放、拖动节点位置与添加便签。
        </p>
      </header>

      <MapList
        documents={documents}
        searchAvailable={search.channel !== null}
        searchChannel={search.channel}
      />
    </main>
  );
}
