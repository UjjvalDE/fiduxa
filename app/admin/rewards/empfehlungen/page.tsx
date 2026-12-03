'use client';

import { Suspense, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Share2 } from 'lucide-react';

import { StatusBadge } from '@/componets/site/status-badge';
import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { qs } from '@/lib/api';
import { useMessages } from '@/lib/i18n/client';
import type { BookingPaymentStatus, BookingStatus } from '@/lib/types';

import { EmptyState, ErrorState, ListSkeleton, NativeSelect, PageHeader, PaginationBar } from '../../_components/states';
import { useApi, useQueryParams } from '../../_components/use-api';
import { DateRangeBar, PersonLabel, ReferralStatusPill, ReviewPill, resolveRange, useDay, usePoints } from '../_components/rewards-ui';
import rewardsMessages from '../_messages';
import { REFERRAL_STATUSES, type Pagination, type ReferralRow } from '../_types';

const KEYS = ['search', 'status', 'range', 'from', 'to', 'page'] as const;

function BookingCell({ r }: { r: ReferralRow }) {
  const b = r.qualifyingBooking;
  if (!b) return <span className="text-muted-grey">–</span>;
  return (
    <Link href={`/admin/buchungen/${b.id}`} className="font-mono text-xs text-pine hover:underline">
      {b.reference ?? b.id}
    </Link>
  );
}

function BookingStatusCell({ r }: { r: ReferralRow }) {
  const b = r.qualifyingBooking;
  if (!b) return <span className="text-muted-grey">–</span>;
  return (
    <span className="flex flex-col items-start gap-1">
      {b.status && <StatusBadge kind="booking" status={b.status as BookingStatus} />}
      {b.paymentStatus && <StatusBadge kind="payment" status={b.paymentStatus as BookingPaymentStatus} />}
    </span>
  );
}

function ReferralsList() {
  const t = useMessages(rewardsMessages);
  const tr = t.referrals;
  const day = useDay();
  const pts = usePoints();
  const router = useRouter();
  const { values, setParams } = useQueryParams(KEYS);
  const [draft, setDraft] = useState(values.search);
  useEffect(() => setDraft(values.search), [values.search]);
  const ids = { search: useId(), status: useId() };
  // No date filter unless chosen (range param) – referrals are listed across all time by default
  const range = values.range ? resolveRange(values) : null;
  const { data, error, loading, reload } = useApi<{ referrals: ReferralRow[]; pagination: Pagination }>(
    `/admin/rewards/referrals${qs({ search: values.search, status: values.status, page: values.page, from: range?.from, to: range?.to, limit: 25 })}`
  );
  const hasFilters = Boolean(values.search || values.status || values.range);

  return (
    <>
      <PageHeader title={tr.title} description={tr.description} />

      <div className="mb-4 space-y-3 rounded-2xl border border-border bg-white p-4">
        <form
          role="search"
          className="grid gap-3 md:grid-cols-[1fr_240px_auto] md:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setParams({ search: draft.trim() });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={ids.search}>{tr.searchLabel}</Label>
            <Input id={ids.search} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={tr.searchPlaceholder} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.status}>{tr.statusLabel}</Label>
            <NativeSelect id={ids.status} value={values.status} onChange={(e) => setParams({ status: e.target.value })}>
              <option value="">{tr.statusAll}</option>
              {[...REFERRAL_STATUSES, 'suspicious'].map((s) => (
                <option key={s} value={s}>
                  {t.referralStatus[s]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="outline">
              <Search className="mr-2 h-4 w-4" aria-hidden="true" />
              {t.common.search}
            </Button>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={() => router.replace('/admin/rewards/empfehlungen')}>
                {t.common.reset}
              </Button>
            )}
          </div>
        </form>
        <DateRangeBarOptional
          range={range}
          onChange={(n) => setParams({ range: n.range, from: n.from ?? null, to: n.to ?? null })}
          onClear={() => setParams({ range: null, from: null, to: null })}
        />
      </div>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton />
      ) : data.referrals.length === 0 ? (
        <EmptyState icon={Share2} title={tr.emptyTitle} description={hasFilters ? tr.emptyFiltered : tr.emptyAll} />
      ) : (
        <div aria-busy={loading}>
          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-white md:block">
            <table className="w-full min-w-[1150px] text-sm">
              <caption className="sr-only">{tr.caption}</caption>
              <thead>
                <tr className="border-b border-border bg-cream/60 text-left text-xs font-medium text-muted-grey">
                  <th scope="col" className="px-3 py-3">{tr.colId}</th>
                  <th scope="col" className="px-3 py-3">{tr.colCode}</th>
                  <th scope="col" className="px-3 py-3">{tr.colReferrer}</th>
                  <th scope="col" className="px-3 py-3">{tr.colReferred}</th>
                  <th scope="col" className="px-3 py-3">{tr.colRegistered}</th>
                  <th scope="col" className="px-3 py-3">{tr.colBooking}</th>
                  <th scope="col" className="px-3 py-3">{tr.colBookingStatus}</th>
                  <th scope="col" className="px-3 py-3">{tr.colStatus}</th>
                  <th scope="col" className="px-3 py-3 text-right">{tr.colRewards}</th>
                  <th scope="col" className="px-3 py-3">{tr.colRewardedAt}</th>
                  <th scope="col" className="px-3 py-3">{tr.colReview}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border align-top">
                {data.referrals.map((r) => (
                  <tr key={r.id} className="hover:bg-cream/40">
                    <td className="px-3 py-3">
                      <Link href={`/admin/rewards/empfehlungen/${r.id}`} className="font-mono text-[11px] text-pine hover:underline">
                        …{r.id.slice(-8)}
                      </Link>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">{r.code}</td>
                    <td className="max-w-[180px] px-3 py-3">
                      <PersonLabel person={r.referrer} href={r.referrer ? `/admin/rewards/kunden/${r.referrer.id}` : undefined} />
                    </td>
                    <td className="max-w-[180px] px-3 py-3">
                      <PersonLabel person={r.referred} href={r.referred ? `/admin/rewards/kunden/${r.referred.id}` : undefined} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-grey">{day(r.registeredAt)}</td>
                    <td className="px-3 py-3">
                      <BookingCell r={r} />
                    </td>
                    <td className="px-3 py-3">
                      <BookingStatusCell r={r} />
                    </td>
                    <td className="px-3 py-3">
                      <ReferralStatusPill status={r.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                      {pts(r.referrerRewardPoints)} / {pts(r.friendRewardPoints)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-grey">{day(r.rewardedAt)}</td>
                    <td className="px-3 py-3">
                      <ReviewPill status={r.review?.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {data.referrals.map((r) => (
              <li key={r.id} className="rounded-2xl border border-border bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/admin/rewards/empfehlungen/${r.id}`} className="font-mono text-sm font-semibold text-pine hover:underline">
                    {r.code}
                  </Link>
                  <ReferralStatusPill status={r.status} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-grey">{tr.colReferrer}</dt>
                    <dd>
                      <PersonLabel person={r.referrer} />
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-grey">{tr.colReferred}</dt>
                    <dd>
                      <PersonLabel person={r.referred} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-grey">{tr.colRegistered}</dt>
                    <dd className="text-charcoal">{day(r.registeredAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-grey">{tr.colRewards}</dt>
                    <dd className="tabular-nums text-charcoal">
                      {pts(r.referrerRewardPoints)} / {pts(r.friendRewardPoints)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-grey">{tr.colBooking}</dt>
                    <dd>
                      <BookingCell r={r} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-grey">{tr.colReview}</dt>
                    <dd>
                      <ReviewPill status={r.review?.status} />
                    </dd>
                  </div>
                </dl>
                {r.qualifyingBooking && (
                  <div className="mt-2">
                    <BookingStatusCell r={r} />
                  </div>
                )}
              </li>
            ))}
          </ul>

          <PaginationBar pagination={data.pagination} disabled={loading} onPageChange={(page) => setParams({ page })} />
        </div>
      )}
    </>
  );
}

/** Date filter that is off until a period is chosen */
function DateRangeBarOptional({
  range,
  onChange,
  onClear,
}: {
  range: ReturnType<typeof resolveRange> | null;
  onChange: Parameters<typeof DateRangeBar>[0]['onChange'];
  onClear: () => void;
}) {
  const t = useMessages(rewardsMessages);
  if (!range) {
    return (
      <Button type="button" variant="ghost" size="sm" className="px-0 text-pine" onClick={() => onChange({ range: 'd30' })}>
        + {t.range.label}
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <DateRangeBar preset={range.preset} from={range.from} to={range.to} onChange={onChange} />
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>
        {t.common.reset}
      </Button>
    </div>
  );
}

export default function RewardsReferralsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <ReferralsList />
    </Suspense>
  );
}
