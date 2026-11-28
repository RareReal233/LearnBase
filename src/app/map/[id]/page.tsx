import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLearningMap, listDocumentLocations, listMapNotes } from '@/lib/map/repository';
import { getPublicAISettings } from '@/lib/ai/provider';
import { getPublicSearchSettings } from '@/lib/search/settings';
import { MapCanvas } from '../map-canvas';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const mapId = Number.parseInt(id, 10);
  const map = Number.isInteger(mapId) && mapId > 0 ? getLearningMap(mapId) : null;
  return { title: map ? `学习地图 · ${map.filename}` : '学习地图' };
}

export default async function MapDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const mapId = Number.parseInt(id, 10);
  if (!Number.isInteger(mapId) || mapId <= 0) notFound();

  const map = getLearningMap(mapId);
  if (!map) notFound();

  const search = getPublicSearchSettings();
  const ai = getPublicAISettings();
  const locations = listDocumentLocations(map.documentId);
  const notes = listMapNotes(mapId);

  return (
    <main className="app-page">
      <MapCanvas
        map={map}
        notes={notes}
        searchAvailable={search.channel !== null}
        searchChannel={search.channel}
        aiConfigured={ai.hasApiKey}
        locations={locations}
      />
    </main>
  );
}
