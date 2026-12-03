'use client';

// Fiduxa Rewards – admin overview: programme switches, KPI cards (period vs
// current state clearly labelled) and three charts (points, referrals, money).
import { Suspense } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  Ban,
  CheckCircle2,
  Clock,
  Coins,
  Euro,
  Gift,
  Hourglass,
  Lock,
  Percent,
  ShieldAlert,
  Undo2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { qs } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';

import { ErrorState, ListSkeleton, PageHeader, SectionCard } from '../_components/states';
import { useApi, useQueryParams } from '../_components/use-api';
import { DateRangeBar, StatCard, SwitchState, resolveRange, usePoints } from './_components/rewards-ui';
import rewardsMessages from './_messages';
import type { OverviewSeriesRow, RewardsOverview } from './_types';

const C = { a: '#2a78d6', b: '#eb6834' }; // validated blue/orange pair (same as the dashboard)
const KEYS = ['range', 'from', 'to'] as const;

const EMPTY_ROW: Omit<OverviewSeriesRow, 'period'> = {
  pointsIssued: 0,
  pointsRedeemed: 0,
  pointsExpired: 0,
  referralPoints: 0,
  eligibleRevenueCents: 0,
  referralRegistrations: 0,
  successfulReferrals: 0,
  discountsGivenCents: 0,
  referralRevenueCents: 0,
};

/** The API only returns periods with activity – fill the gaps with zero rows */
function fillSeries(rows: OverviewSeriesRow[], from: string, to: string, unit: 'day' | 'month'): OverviewSeriesRow[] {
  const by = new Map(rows.map((r) => [r.period, r]));
  const out: OverviewSeriesRow[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (unit === 'month') d.setUTCDate(1);
  for (let i = 0; d <= end && i < 1000; i++) {
    const key = unit === 'month' ? d.toISOString().slice(0, 7) : d.toISOString().slice(0, 10);
    out.push(by.get(key) ?? { period: key, ...EMPTY_ROW });
    if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + 1);
    else d.setUTCDate(d.getUTCDate() + 1);
  }
  // Keep anything the server returned outside the computed keys (time zone edges)
  rows.forEach((r) => {
    if (!out.some((o) => o.period === r.period)) out.push(r);
  });
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

function SeriesChart({
  id,
  title,
  sub,
  rows,
  series,
  format,
  axisFormat,
  periodLabel,
}: {
  id: string;
  title: string;
  sub: string;
  rows: OverviewSeriesRow[];
  series: { key: keyof OverviewSeriesRow; label: string; color: string }[];
  format: (v: number) => string;
  axisFormat: (v: number) => string;
  periodLabel: (p: string) => string;
}) {
  const t = useMessages(rewardsMessages);
  const data = rows.map((r) => ({ ...r, label: periodLabel(r.period) }));
  const empty = rows.every((r) => series.every((s) => !Number(r[s.key])));
  return (
    <section className="min-w-0 rounded-2xl border border-border bg-white p-5 shadow-sm" aria-labelledby={`${id}-title`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-base font-semibold text-pine-dark">
            {title}
          </h2>
          <p className="text-xs text-muted-grey">{sub}</p>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={t.overview.charts.legend}>
          {series.map((s) => (
            <li key={String(s.key)} className="flex items-center gap-2 text-charcoal">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      </div>
      {empty ? (
        <p className="mt-6 rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-grey">{t.overview.charts.empty}</p>
      ) : (
        <div className="mt-4 h-56 w-full" role="img" aria-label={title}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="20%">
              <CartesianGrid vertical={false} stroke="#ecebe6" />
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: '#d6d4cc' }} tick={{ fill: '#65736b', fontSize: 11 }} minTickGap={12} />
              <YAxis tickFormatter={axisFormat} tickLine={false} axisLine={false} tick={{ fill: '#65736b', fontSize: 11 }} width={56} allowDecimals={false} />
              <Tooltip
                cursor={{ fill: '#f4f3ee' }}
                content={({ active, payload }) => {
                  const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
                  if (!active || !row) return null;
                  return (
                    <div className="rounded-lg border border-border bg-white px-3 py-2 text-sm shadow-md">
                      <p className="mb-1 font-semibold text-pine-dark">{row.label}</p>
                      {series.map((s) => (
                        <p key={String(s.key)} className="flex items-center justify-between gap-6">
                          <span className="flex items-center gap-1.5 text-charcoal">
                            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden="true" />
                            {s.label}
                          </span>
                          <span className="font-semibold tabular-nums text-pine-dark">{format(Number(row[s.key]))}</span>
                        </p>
                      ))}
                    </div>
                  );
                }}
              />
              {series.map((s) => (
                <Bar key={String(s.key)} dataKey={String(s.key)} fill={s.color} radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={28} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {!empty && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-pine hover:underline">{t.overview.charts.showTable}</summary>
          <div className="mt-2 max-h-64 overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-grey">
                  <th scope="col" className="py-1.5 font-medium">
                    {t.overview.charts.period}
                  </th>
                  {series.map((s) => (
                    <th key={String(s.key)} scope="col" className="py-1.5 text-right font-medium">
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.period} className="border-b border-border/50 last:border-0">
                    <th scope="row" className="py-1.5 text-left font-normal text-charcoal">
                      {r.label}
                    </th>
                    {series.map((s) => (
                      <td key={String(s.key)} className="py-1.5 text-right tabular-nums">
                        {format(Number(r[s.key]))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

function Overview() {
  const t = useMessages(rewardsMessages);
  const f = useFormat();
  const pts = usePoints();
  const { values, setParams } = useQueryParams(KEYS);
  const range = resolveRange(values);
  const { data, error, loading, reload } = useApi<RewardsOverview>(`/admin/rewards/overview${qs({ from: range.from, to: range.to })}`);
  const tc = t.overview.cards;
  const series = data ? fillSeries(data.series, range.from, range.to, data.unit) : [];

  const periodLabel = (p: string) => {
    if (/^\d{4}-\d{2}$/.test(p)) {
      return new Date(`${p}-01T00:00:00Z`).toLocaleDateString(f.tag, { timeZone: 'UTC', month: 'short', year: 'numeric' });
    }
    return new Date(`${p}T00:00:00Z`).toLocaleDateString(f.tag, { timeZone: 'UTC', day: '2-digit', month: '2-digit' });
  };
  const compact = (v: number) => new Intl.NumberFormat(f.tag, { notation: 'compact', maximumFractionDigits: 1 }).format(v);
  const compactEuro = (v: number) => `${compact(v / 100)} €`;

  return (
    <>
      <PageHeader title={t.overview.title} description={t.overview.description} />

      <div className="mb-4 rounded-2xl border border-border bg-white p-4">
        <DateRangeBar preset={range.preset} from={range.from} to={range.to} onChange={(n) => setParams({ range: n.range, from: n.from ?? null, to: n.to ?? null })} />
        <p className="mt-3 text-xs text-muted-grey">{t.overview.scopeNote}</p>
      </div>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={8} />
      ) : (
        <div className="space-y-6" aria-busy={loading}>
          {/* Programme switches */}
          <SectionCard
            title={t.overview.programTitle}
            description={t.overview.pointValue(f.euro(data.program.pointValueCents))}
            actions={
              <Link href="/admin/rewards/einstellungen" className="inline-flex items-center gap-1 text-sm font-semibold text-pine hover:underline">
                {t.overview.toSettings}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            }
          >
            <ul className="grid gap-3 sm:grid-cols-3">
              {[
                [t.overview.programEnabled, data.program.enabled],
                [t.overview.programReferrals, data.program.referralsEnabled],
                [t.overview.programRedemption, data.program.redemptionEnabled],
              ].map(([label, on]) => (
                <li key={String(label)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2.5">
                  <span className="text-sm font-medium text-charcoal">{label}</span>
                  <SwitchState on={Boolean(on)} />
                </li>
              ))}
            </ul>
          </SectionCard>

          {data.cards.referralsOnReview > 0 && (
            <Link
              href="/admin/rewards/empfehlungen?status=suspicious"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 hover:bg-amber-100"
            >
              <span className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                {t.overview.openReviews(data.cards.referralsOnReview)}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold">
                {t.overview.toReview}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </Link>
          )}

          <section aria-labelledby="pts-title">
            <h2 id="pts-title" className="mb-3 text-base font-semibold text-pine-dark">
              {t.overview.pointsTitle}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label={tc.issued} value={pts(data.cards.pointsIssued)} scope={t.overview.inRange} hint={tc.issuedHint} icon={Coins} />
              <StatCard label={tc.available} value={pts(data.cards.pointsAvailable)} scope={t.overview.now} hint={tc.availableHint} icon={CheckCircle2} emphasis />
              <StatCard label={tc.pending} value={pts(data.cards.pointsPending)} scope={t.overview.now} hint={tc.pendingHint} icon={Hourglass} />
              <StatCard label={tc.reserved} value={pts(data.cards.pointsReserved)} scope={t.overview.now} hint={tc.reservedHint} icon={Lock} />
              <StatCard label={tc.redeemed} value={pts(data.cards.pointsRedeemed)} scope={t.overview.inRange} hint={tc.redeemedHint} icon={Gift} />
              <StatCard label={tc.expired} value={pts(data.cards.pointsExpired)} scope={t.overview.inRange} hint={tc.expiredHint} icon={Clock} />
              <StatCard label={tc.reversed} value={pts(data.cards.pointsReversed)} scope={t.overview.inRange} hint={tc.reversedHint} icon={Undo2} />
            </div>
          </section>

          <section aria-labelledby="money-title">
            <h2 id="money-title" className="mb-3 text-base font-semibold text-pine-dark">
              {t.overview.moneyTitle}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <StatCard
                label={tc.liability}
                value={f.euro(data.cards.outstandingLiabilityCents)}
                scope={t.overview.now}
                hint={tc.liabilityHint(f.euro(data.program.pointValueCents))}
                icon={Euro}
                emphasis
              />
              <StatCard label={tc.discounts} value={f.euro(data.cards.discountsGivenCents)} scope={t.overview.inRange} hint={tc.discountsHint} icon={Percent} />
              <StatCard label={tc.revenue} value={f.euro(data.cards.referralRevenueCents)} scope={t.overview.inRange} hint={tc.revenueHint} icon={Euro} />
            </div>
          </section>

          <div className="grid gap-6 xl:grid-cols-3">
            <section aria-labelledby="mem-title">
              <h2 id="mem-title" className="mb-3 text-base font-semibold text-pine-dark">
                {t.overview.membersTitle}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
                <StatCard label={tc.members} value={f.number(data.cards.members)} scope={t.overview.now} hint={tc.membersHint} icon={Users} />
                <StatCard label={tc.customersEarned} value={f.number(data.cards.customersEarned)} scope={t.overview.total} hint={tc.customersEarnedHint} icon={Award} />
              </div>
            </section>
            <section aria-labelledby="ref-title" className="xl:col-span-2">
              <h2 id="ref-title" className="mb-3 text-base font-semibold text-pine-dark">
                {t.overview.referralsTitle}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <StatCard label={tc.referralsTotal} value={f.number(data.cards.referralsTotal)} scope={t.overview.inRange} hint={tc.referralsTotalHint} icon={Users} />
                <StatCard label={tc.referralsSuccessful} value={f.number(data.cards.referralsSuccessful)} scope={t.overview.inRange} hint={tc.referralsSuccessfulHint} icon={UserCheck} />
                <StatCard label={tc.referralsPending} value={f.number(data.cards.referralsPending)} scope={t.overview.inRange} hint={tc.referralsPendingHint} icon={Hourglass} />
                <StatCard label={tc.referralsRejected} value={f.number(data.cards.referralsRejected)} scope={t.overview.inRange} hint={tc.referralsRejectedHint} icon={XCircle} />
                <StatCard label={tc.referralsOnReview} value={f.number(data.cards.referralsOnReview)} scope={t.overview.now} hint={tc.referralsOnReviewHint} icon={Ban} />
                <StatCard
                  label={tc.conversion}
                  value={data.cards.referralConversionPct == null ? '–' : `${f.number(data.cards.referralConversionPct, { maximumFractionDigits: 1 })} %`}
                  scope={t.overview.inRange}
                  hint={tc.conversionHint}
                  icon={Percent}
                />
              </div>
            </section>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <SeriesChart
              id="chart-points"
              title={t.overview.charts.points}
              sub={data.unit === 'month' ? t.overview.charts.perMonth : t.overview.charts.perDay}
              rows={series}
              series={[
                { key: 'pointsIssued', label: t.overview.charts.issued, color: C.a },
                { key: 'pointsRedeemed', label: t.overview.charts.redeemed, color: C.b },
              ]}
              format={(v) => pts(v)}
              axisFormat={compact}
              periodLabel={periodLabel}
            />
            <SeriesChart
              id="chart-referrals"
              title={t.overview.charts.referrals}
              sub={data.unit === 'month' ? t.overview.charts.perMonth : t.overview.charts.perDay}
              rows={series}
              series={[
                { key: 'referralRegistrations', label: t.overview.charts.registrations, color: C.a },
                { key: 'successfulReferrals', label: t.overview.charts.successful, color: C.b },
              ]}
              format={(v) => f.number(v)}
              axisFormat={compact}
              periodLabel={periodLabel}
            />
            <div className="xl:col-span-2">
              <SeriesChart
                id="chart-money"
                title={t.overview.charts.money}
                sub={data.unit === 'month' ? t.overview.charts.perMonth : t.overview.charts.perDay}
                rows={series}
                series={[
                  { key: 'discountsGivenCents', label: t.overview.charts.discounts, color: C.b },
                  { key: 'referralRevenueCents', label: t.overview.charts.revenue, color: C.a },
                ]}
                format={(v) => f.euro(v)}
                axisFormat={compactEuro}
                periodLabel={periodLabel}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function RewardsOverviewPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Overview />
    </Suspense>
  );
}
