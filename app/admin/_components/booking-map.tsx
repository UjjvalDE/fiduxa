'use client';

// Admin overview card: where in Berlin the bookings come from. The city is a
// soft, blurred silhouette (drawn from all Berlin postcode centres); postcodes
// with bookings glow on top, bigger = more bookings, the busiest one is orange.
// Thin lines connect neighbouring booking areas. Sized like the other chart
// cards. Data: GET /admin/dashboard/booking-map.
import { useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';

import { defineMessages } from '@/lib/i18n/config';
import { useFormat, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { ErrorState } from './states';
import { useApi } from './use-api';

type Area = { postcode: string; lat: number; lon: number; borough: string; count: number; revenueCents: number };
type MapData = { days: number; total: number; outside: number; areas: Area[]; postcodes: { postcode: string; lat: number; lon: number }[]; attribution: string };

const messages = defineMessages({
  de: {
    title: 'Buchungen in Berlin',
    description: 'Woher die Buchungen kommen – je größer der Punkt, desto mehr Buchungen.',
    period: 'Zeitraum',
    days: (n: number) => (n >= 365 ? '12 Monate' : `${n} Tage`),
    top: 'Top-Gebiete',
    bookings: (n: number) => (n === 1 ? '1 Buchung' : `${n} Buchungen`),
    total: (n: number) => (n === 1 ? '1 Buchung auf der Karte' : `${n} Buchungen auf der Karte`),
    outside: (n: number) => `${n} ohne Berliner PLZ`,
    empty: 'In diesem Zeitraum gibt es noch keine Buchungen.',
    legendLow: 'wenige',
    legendHigh: 'viele',
    legendTop: 'meiste',
    mapLabel: (n: number) => `Karte von Berlin mit ${n} Gebieten, in denen gebucht wurde`,
  },
  en: {
    title: 'Bookings across Berlin',
    description: 'Where bookings come from – the bigger the dot, the more bookings.',
    period: 'Period',
    days: (n: number) => (n >= 365 ? '12 months' : `${n} days`),
    top: 'Top areas',
    bookings: (n: number) => (n === 1 ? '1 booking' : `${n} bookings`),
    total: (n: number) => (n === 1 ? '1 booking on the map' : `${n} bookings on the map`),
    outside: (n: number) => `${n} without a Berlin postcode`,
    empty: 'No bookings in this period yet.',
    legendLow: 'few',
    legendHigh: 'many',
    legendTop: 'most',
    mapLabel: (n: number) => `Map of Berlin with ${n} areas that booked`,
  },
  pl: {
    title: 'Rezerwacje w Berlinie',
    description: 'Skąd pochodzą rezerwacje – im większy punkt, tym więcej rezerwacji.',
    period: 'Okres',
    days: (n: number) => (n >= 365 ? '12 miesięcy' : `${n} dni`),
    top: 'Najczęstsze obszary',
    bookings: (n: number) => (n === 1 ? '1 rezerwacja' : `${n} rezerwacji`),
    total: (n: number) => `${n} rezerwacji na mapie`,
    outside: (n: number) => `${n} bez berlińskiego kodu`,
    empty: 'W tym okresie nie ma jeszcze rezerwacji.',
    legendLow: 'mało',
    legendHigh: 'dużo',
    legendTop: 'najwięcej',
    mapLabel: (n: number) => `Mapa Berlina z ${n} obszarami z rezerwacjami`,
  },
});

const W = 760;
const H = 600;
const PAD = 40;
const COS_LAT = Math.cos((52.52 * Math.PI) / 180);
const CYAN = '#6fd3ee';
const ORANGE = '#f47b4b';

/** Deterministic pseudo-random (same picture on every load) */
const rand = (seed: number) => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

export function BookingMap({ className }: { className?: string }) {
  const t = useMessages(messages);
  const f = useFormat();
  const [days, setDays] = useState(90);
  const { data, error, reload } = useApi<MapData>(`/admin/dashboard/booking-map?days=${days}`);

  const geo = useMemo(() => {
    if (!data) return null;
    const pts = data.postcodes;
    const lons = pts.map((p) => p.lon * COS_LAT);
    const lats = pts.map((p) => p.lat);
    const [minX, maxX, minY, maxY] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    const scale = Math.min((W - 2 * PAD) / (maxX - minX), (H - 2 * PAD) / (maxY - minY));
    const offX = (W - (maxX - minX) * scale) / 2;
    const offY = (H - (maxY - minY) * scale) / 2;
    const project = (lat: number, lon: number) => ({ x: offX + (lon * COS_LAT - minX) * scale, y: offY + (maxY - lat) * scale });
    // City silhouette: one soft disc per postcode centre, blurred together
    const land = pts.map((p) => project(p.lat, p.lon));
    // A few faint "street light" dots for texture
    const cloud = pts.flatMap((p, n) => {
      const c = land[n];
      const seed = Number(p.postcode);
      return Array.from({ length: 4 }, (_, k) => ({
        x: c.x + (rand(seed + k * 7.1) - 0.5) * 34,
        y: c.y + (rand(seed + k * 3.3 + 1) - 0.5) * 34,
        r: 0.8 + rand(seed + k) * 1.8,
      }));
    });
    const max = Math.max(1, ...data.areas.map((a) => a.count));
    const areas = data.areas.map((a, i) => ({ ...a, ...project(a.lat, a.lon), r: 6 + Math.sqrt(a.count / max) * 16, top: i === 0 }));
    // Constellation lines: each booking area to its nearest booking neighbour
    const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const seen = new Set<string>();
    for (const a of areas) {
      let best: (typeof areas)[number] | null = null;
      let bestD = Infinity;
      for (const b of areas) {
        if (a === b) continue;
        const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      if (!best || bestD > 160 ** 2) continue;
      const key = [a.postcode, best.postcode].sort().join('-');
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push({ x1: a.x, y1: a.y, x2: best.x, y2: best.y });
    }
    return { land, cloud, areas, lines };
  }, [data]);

  return (
    <section aria-labelledby="booking-map-title" className={cn('flex flex-col rounded-2xl border border-border bg-white p-5 shadow-sm', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="booking-map-title" className="flex items-center gap-2 text-lg font-bold text-pine-dark">
            <MapPin className="h-5 w-5 text-pine" aria-hidden="true" />
            {t.title}
          </h2>
          <p className="text-sm text-muted-grey">{t.description}</p>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm text-muted-grey">
          <span className="sr-only">{t.period}</span>
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="min-h-[40px] rounded-lg border border-border bg-white px-2.5 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {[30, 90, 365].map((d) => (
              <option key={d} value={d}>
                {t.days(d)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && !data ? (
        <div className="mt-4">
          <ErrorState message={error} onRetry={reload} />
        </div>
      ) : (
        <>
          <div className="relative mt-4 min-h-[240px] flex-1 overflow-hidden rounded-xl" style={{ background: '#070b3a' }}>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="xMidYMid meet"
              className="absolute inset-0 block h-full w-full"
              role="img"
              aria-label={t.mapLabel(geo?.areas.length ?? 0)}
            >
              <defs>
                <filter id="map-land-blur" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="24" />
                </filter>
                <filter id="map-land-core" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="14" />
                </filter>
                <filter id="map-glow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {/* Blurred Berlin: wide soft halo + brighter core */}
              <g filter="url(#map-land-blur)" opacity={0.95}>
                {geo?.land.map((c, i) => <circle key={i} cx={c.x} cy={c.y} r={46} fill="#1c2a7c" />)}
              </g>
              <g filter="url(#map-land-core)" opacity={0.45}>
                {geo?.land.map((c, i) => <circle key={i} cx={c.x} cy={c.y} r={28} fill="#3448a8" />)}
              </g>
              {geo?.cloud.map((d, i) => (
                <circle key={i} cx={d.x} cy={d.y} r={d.r} fill="#a9b8e8" opacity={0.25} />
              ))}
              {geo?.lines.map((l, i) => (
                <line key={i} {...l} stroke={CYAN} strokeOpacity={0.4} strokeWidth={1.6} />
              ))}
              {geo?.areas
                .slice()
                .reverse()
                .map((a) => (
                  <g key={a.postcode} filter="url(#map-glow)">
                    <circle cx={a.x} cy={a.y} r={a.r + 4} fill={a.top ? ORANGE : CYAN} opacity={0.25} />
                    <circle cx={a.x} cy={a.y} r={a.r} fill={a.top ? ORANGE : CYAN} stroke="#e8f8ff" strokeOpacity={0.7} strokeWidth={2}>
                      <title>{`${a.postcode} ${a.borough} · ${t.bookings(a.count)}`}</title>
                    </circle>
                  </g>
                ))}
            </svg>
            {!data && <div className="absolute inset-0 animate-pulse bg-white/5" aria-hidden="true" />}
            {data && data.areas.length === 0 && (
              <p className="absolute inset-x-0 bottom-10 text-center text-sm font-medium" style={{ color: 'rgba(230,236,255,.85)' }}>
                {t.empty}
              </p>
            )}
            {/* Legend */}
            <div className="absolute bottom-2 left-2 flex items-center gap-2.5 rounded-md bg-black/40 px-2 py-1 text-[10px] font-semibold" style={{ color: '#e6ecff' }}>
              <span className="flex items-center gap-1">
                <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: CYAN }} /> {t.legendLow}
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-3 w-3 rounded-full" style={{ background: CYAN }} /> {t.legendHigh}
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-3 w-3 rounded-full" style={{ background: ORANGE }} /> {t.legendTop}
              </span>
            </div>
            <span className="absolute right-2 top-2 text-[9px]" style={{ color: 'rgba(230,236,255,.55)' }}>
              {data?.attribution}
            </span>
          </div>

          {/* Top areas – also the text alternative to the map */}
          <div className="mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h3 className="text-sm font-semibold text-charcoal">{t.top}</h3>
              {data && (
                <p className="text-xs text-muted-grey">
                  {t.total(data.total)}
                  {data.outside > 0 && ` · ${t.outside(data.outside)}`}
                </p>
              )}
            </div>
            <ol className="mt-2 space-y-1.5">
              {(data?.areas ?? []).slice(0, 3).map((a, i) => (
                <li key={a.postcode} className="flex items-center gap-2.5 text-sm">
                  <span
                    className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
                    style={{ background: i === 0 ? ORANGE : '#2b8fb0' }}
                    aria-hidden="true"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-semibold text-charcoal">{a.postcode}</span> <span className="text-muted-grey">{a.borough}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-grey">
                    {t.bookings(a.count)} · {f.euro(a.revenueCents)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </section>
  );
}
