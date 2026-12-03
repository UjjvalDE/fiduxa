'use client';

import { Suspense, useId, useState } from 'react';
import { Coins, Euro, Info, Repeat } from 'lucide-react';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { qs } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';

import { ErrorState, ListSkeleton, NativeSelect, PageHeader, SectionCard } from '../../_components/states';
import { berlinToday, useApi, useQueryParams } from '../../_components/use-api';
import { CampaignStatusPill, ExportCsvButton, StatCard, isDay, usePoints } from '../_components/rewards-ui';
import rewardsMessages from '../_messages';
import type { RepeatRate, RewardsReport } from '../_types';

const KEYS = ['range', 'from', 'to'] as const;
const PRESETS = ['last12', 'thisYear', 'lastYear', 'custom'] as const;
type Preset = (typeof PRESETS)[number];

function resolve(values: { range: string; from: string; to: string }): { preset: Preset; from: string; to: string } {
  const today = berlinToday();
  const [y, m] = today.split('-').map(Number);
  const preset = (PRESETS as readonly string[]).includes(values.range) ? (values.range as Preset) : 'last12';
  const first = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1)).toISOString().slice(0, 10);
  const last12 = { from: first(y, m - 11), to: today };
  if (preset === 'thisYear') return { preset, from: `${y}-01-01`, to: today };
  if (preset === 'lastYear') return { preset, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  if (preset === 'custom') {
    return { preset, from: isDay(values.from) ? values.from : last12.from, to: isDay(values.to) ? values.to : last12.to };
  }
  return { preset, ...last12 };
}

function RepeatCard({ label, r }: { label: string; r: RepeatRate }) {
  const t = useMessages(rewardsMessages);
  const f = useFormat();
  return (
    <StatCard
      label={label}
      value={r.ratePct == null ? '–' : `${f.number(r.ratePct, { maximumFractionDigits: 1 })} %`}
      hint={r.customers ? t.reports.repeatDetail(f.number(r.repeatCustomers), f.number(r.customers)) : t.reports.repeatNone}
      icon={Repeat}
    />
  );
}

function Reports() {
  const t = useMessages(rewardsMessages);
  const tr = t.reports;
  const f = useFormat();
  const pts = usePoints();
  const { values, setParams } = useQueryParams(KEYS);
  const range = resolve(values);
  const ids = { preset: useId(), from: useId(), to: useId() };
  const [draft, setDraft] = useState({ from: range.from, to: range.to });
  const [rangeError, setRangeError] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<RewardsReport>(`/admin/rewards/reports${qs({ from: range.from, to: range.to })}`);

  const monthName = (p: string) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString(f.tag, { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const pct = (v: number | null) => (v == null ? '–' : `${f.number(v, { maximumFractionDigits: 1 })} %`);

  const totals = data?.months.reduce(
    (a, m) => ({
      pointsIssued: a.pointsIssued + m.pointsIssued,
      nominalIssuedCents: a.nominalIssuedCents + m.nominalIssuedCents,
      pointsRedeemed: a.pointsRedeemed + m.pointsRedeemed,
      discountsGivenCents: a.discountsGivenCents + m.discountsGivenCents,
      pointsExpired: a.pointsExpired + m.pointsExpired,
      referralPoints: a.referralPoints + m.referralPoints,
      referralRegistrations: a.referralRegistrations + m.referralRegistrations,
      successfulReferrals: a.successfulReferrals + m.successfulReferrals,
      referralRevenueCents: a.referralRevenueCents + m.referralRevenueCents,
      eligibleRevenueCents: a.eligibleRevenueCents + m.eligibleRevenueCents,
    }),
    {
      pointsIssued: 0,
      nominalIssuedCents: 0,
      pointsRedeemed: 0,
      discountsGivenCents: 0,
      pointsExpired: 0,
      referralPoints: 0,
      referralRegistrations: 0,
      successfulReferrals: 0,
      referralRevenueCents: 0,
      eligibleRevenueCents: 0,
    }
  );

  const cols: { key: string; label: string; render: (m: RewardsReport['months'][number] | NonNullable<typeof totals>) => string }[] = [
    { key: 'issued', label: tr.colIssued, render: (m) => f.number(m.pointsIssued) },
    { key: 'nominal', label: tr.colNominalIssued, render: (m) => f.euro(m.nominalIssuedCents) },
    { key: 'redeemed', label: tr.colRedeemed, render: (m) => f.number(m.pointsRedeemed) },
    { key: 'discounts', label: tr.colDiscounts, render: (m) => f.euro(m.discountsGivenCents) },
    { key: 'expired', label: tr.colExpired, render: (m) => f.number(m.pointsExpired) },
    { key: 'refpts', label: tr.colReferralPoints, render: (m) => f.number(m.referralPoints) },
    { key: 'regs', label: tr.colRegistrations, render: (m) => f.number(m.referralRegistrations) },
    { key: 'succ', label: tr.colSuccessful, render: (m) => f.number(m.successfulReferrals) },
    { key: 'refrev', label: tr.colReferralRevenue, render: (m) => f.euro(m.referralRevenueCents) },
    { key: 'elig', label: tr.colEligibleRevenue, render: (m) => f.euro(m.eligibleRevenueCents) },
    {
      key: 'cost',
      label: tr.colCostPct,
      render: (m) =>
        'costToEligibleRevenuePct' in m
          ? pct(m.costToEligibleRevenuePct)
          : pct(m.eligibleRevenueCents ? Math.round((m.discountsGivenCents / m.eligibleRevenueCents) * 1000) / 10 : null),
    },
  ];

  return (
    <>
      <PageHeader
        title={tr.title}
        description={tr.description}
        actions={<ExportCsvButton path={`/admin/rewards/reports/export.csv${qs({ from: range.from, to: range.to })}`} filename={`fiduxa-rewards-bericht-${range.from}-${range.to}.csv`} />}
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-white p-4">
        <div className="w-full space-y-1.5 sm:w-56">
          <Label htmlFor={ids.preset}>{tr.rangeLabel}</Label>
          <NativeSelect
            id={ids.preset}
            value={range.preset}
            onChange={(e) => {
              const p = e.target.value as Preset;
              setRangeError(null);
              setDraft({ from: range.from, to: range.to });
              setParams(p === 'custom' ? { range: p, from: range.from, to: range.to } : { range: p, from: null, to: null });
            }}
          >
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {tr[p]}
              </option>
            ))}
          </NativeSelect>
        </div>
        {range.preset === 'custom' && (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!isDay(draft.from) || !isDay(draft.to) || draft.from > draft.to) {
                setRangeError(t.range.invalid);
                return;
              }
              setRangeError(null);
              setParams({ range: 'custom', from: draft.from, to: draft.to });
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor={ids.from}>{t.range.from}</Label>
              <Input id={ids.from} type="date" className="w-40" value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={ids.to}>{t.range.to}</Label>
              <Input id={ids.to} type="date" className="w-40" value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
            </div>
            <Button type="submit" variant="outline">
              {t.range.apply}
            </Button>
            {rangeError && (
              <p role="alert" className="w-full text-xs font-medium text-red-700">
                {rangeError}
              </p>
            )}
          </form>
        )}
      </div>

      <p className="mb-6 flex gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {tr.nominalNote}
      </p>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data || !totals ? (
        <ListSkeleton rows={8} />
      ) : (
        <div className="space-y-6" aria-busy={loading}>
          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title={tr.outstandingTitle} description={tr.pointValue(f.euro(data.pointValueCents))}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <StatCard label={tr.outstandingPoints} value={pts(data.outstanding.points)} icon={Coins} />
                <StatCard label={tr.liability} value={f.euro(data.outstanding.liabilityCents)} icon={Euro} emphasis />
              </div>
            </SectionCard>
            <SectionCard title={tr.repeatTitle}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <RepeatCard label={tr.repeatAll} r={data.repeatBooking.all} />
                <RepeatCard label={tr.repeatMembers} r={data.repeatBooking.rewardsMembers} />
              </div>
            </SectionCard>
          </div>

          <SectionCard title={tr.monthsTitle}>
            {data.months.length === 0 ? (
              <p className="text-sm text-muted-grey">{tr.monthsEmpty}</p>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[980px] text-[13px]">
                    <caption className="sr-only">{tr.caption}</caption>
                    <thead>
                      <tr className="border-b border-border text-left text-xs font-medium text-muted-grey">
                        <th scope="col" className="px-2 py-2.5">
                          {tr.colMonth}
                        </th>
                        {cols.map((c) => (
                          <th key={c.key} scope="col" className="px-1.5 py-2.5 text-right align-bottom [hyphens:auto]">
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.months.map((m) => (
                        <tr key={m.period}>
                          <th scope="row" className="whitespace-nowrap px-2 py-2.5 text-left font-medium text-charcoal">
                            {monthName(m.period)}
                          </th>
                          {cols.map((c) => (
                            <td key={c.key} className="whitespace-nowrap px-1.5 py-2.5 text-right tabular-nums">
                              {c.render(m)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-border font-semibold">
                        <th scope="row" className="px-2 py-2.5 text-left text-pine-dark">
                          {tr.total}
                        </th>
                        {cols.map((c) => (
                          <td key={c.key} className="whitespace-nowrap px-1.5 py-2.5 text-right tabular-nums text-pine-dark">
                            {c.render(totals)}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <ul className="space-y-3 md:hidden">
                  {[...data.months.map((m) => ({ key: m.period, title: monthName(m.period), row: m as Parameters<(typeof cols)[number]['render']>[0] })), { key: 'total', title: tr.total, row: totals }].map((m) => (
                    <li key={m.key} className="rounded-xl border border-border p-3">
                      <p className="font-semibold text-pine-dark">{m.title}</p>
                      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                        {cols.map((c) => (
                          <div key={c.key} className="min-w-0">
                            <dt className="text-muted-grey">{c.label}</dt>
                            <dd className="font-semibold tabular-nums text-charcoal">{c.render(m.row)}</dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </SectionCard>

          <SectionCard title={tr.campaignsTitle}>
            {data.campaigns.length === 0 ? (
              <p className="text-sm text-muted-grey">{tr.campaignsEmpty}</p>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs font-medium text-muted-grey">
                        <th scope="col" className="px-2 py-2.5">{tr.colCampaign}</th>
                        <th scope="col" className="px-2 py-2.5">{tr.colType}</th>
                        <th scope="col" className="px-2 py-2.5">{tr.colStatus}</th>
                        <th scope="col" className="px-2 py-2.5 text-right">{tr.colPoints}</th>
                        <th scope="col" className="px-2 py-2.5 text-right">{tr.colNominal}</th>
                        <th scope="col" className="px-2 py-2.5 text-right">{tr.colCustomers}</th>
                        <th scope="col" className="px-2 py-2.5 text-right">{tr.colBudget}</th>
                        <th scope="col" className="px-2 py-2.5 text-right">{tr.colUses}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.campaigns.map((c) => (
                        <tr key={c.id}>
                          <td className="px-2 py-2.5 font-medium text-charcoal">{c.name}</td>
                          <td className="px-2 py-2.5">{t.campaignType[c.type] ?? c.type}</td>
                          <td className="px-2 py-2.5">
                            <CampaignStatusPill status={c.status} />
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{f.number(c.pointsIssued)}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{f.euro(c.nominalCents)}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{f.number(c.customers)}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{c.budgetPoints ? f.number(c.budgetPoints) : t.campaigns.unlimited}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{f.number(c.uses ?? 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="space-y-3 md:hidden">
                  {data.campaigns.map((c) => (
                    <li key={c.id} className="rounded-xl border border-border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-charcoal">{c.name}</p>
                          <p className="text-xs text-muted-grey">{t.campaignType[c.type] ?? c.type}</p>
                        </div>
                        <CampaignStatusPill status={c.status} />
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                        {[
                          [tr.colPoints, f.number(c.pointsIssued)],
                          [tr.colNominal, f.euro(c.nominalCents)],
                          [tr.colCustomers, f.number(c.customers)],
                          [tr.colBudget, c.budgetPoints ? f.number(c.budgetPoints) : t.campaigns.unlimited],
                          [tr.colUses, f.number(c.uses ?? 0)],
                        ].map(([l, v]) => (
                          <div key={l}>
                            <dt className="text-muted-grey">{l}</dt>
                            <dd className="font-semibold tabular-nums text-charcoal">{v}</dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </SectionCard>
        </div>
      )}
    </>
  );
}

export default function RewardsReportsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Reports />
    </Suspense>
  );
}
