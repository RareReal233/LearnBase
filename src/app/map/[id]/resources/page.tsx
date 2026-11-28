import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLearningMap } from '@/lib/map/repository';
import { MapResourceSummary } from './map-resource-summary';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const mapId = Number.parseInt(id, 10);
  const map = Number.isInteger(mapId) && mapId > 0 ? getLearningMap(mapId) : null;
  return { title: map ? `资源汇总 · ${map.filename}` : '资源汇总' };
}

export default async function MapResourcesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const mapId = Number.parseInt(id, 10);
  if (!Number.isInteger(mapId) || mapId <= 0) notFound();

  const map = getLearningMap(mapId);
  if (!map) notFound();

  return (
    <main className="app-page">
      <MapResourceSummary map={map} />
    </main>
  );
}
