import type { Metadata } from 'next';
import { listDocuments } from '@/lib/documents';
import { getLearningMap, listMaps } from '@/lib/map/repository';
import { MapWorkspace } from './map-workspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '学习地图',
};

export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<{ map?: string | string[] }>;
}) {
  const params = await searchParams;
  const maps = listMaps();
  const requested = Number(Array.isArray(params.map) ? params.map[0] : params.map);
  const mapId =
    Number.isInteger(requested) && requested > 0 ? requested : maps[0]?.id ?? null;
  const map = mapId === null ? null : getLearningMap(mapId);
  const documents = listDocuments().map((document) => ({
    id: document.id,
    filename: document.filename,
  }));

  return (
    <main className="app-page">
      <header>
        <h1 className="app-heading">学习地图</h1>
        <p className="mt-1 text-body app-muted">
          按资料规划「章 → 节 → 小节」学习路线；路线严格限制在资料范围内，资料之外的主题单独列出。
        </p>
      </header>

      <MapWorkspace maps={maps} map={map} documents={documents} />
    </main>
  );
}
