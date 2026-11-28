import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLearningMap } from '@/lib/map/repository';
import { MapResourceSummary, type SummaryInitialState } from './map-resource-summary';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

function pick(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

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

export default async function MapResourcesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const mapId = Number.parseInt(id, 10);
  if (!Number.isInteger(mapId) || mapId <= 0) notFound();

  const map = getLearningMap(mapId);
  if (!map) notFound();

  const sp = await searchParams;
  const initial: SummaryInitialState = {
    q: pick(sp.q),
    source: pick(sp.source),
    status: pick(sp.status),
    group: pick(sp.group),
    sort: pick(sp.sort),
    dir: pick(sp.dir),
    view: pick(sp.view),
  };

  return (
    <main className="app-page">
      <MapResourceSummary map={map} initial={initial} />
    </main>
  );
}
