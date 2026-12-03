'use client';

import { Suspense, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Search, Users } from 'lucide-react';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { qs } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';

import { EmptyState, ErrorState, ListSkeleton, NativeSelect, PageHeader, PaginationBar } from '../../_components/states';
import { useApi, useQueryParams } from '../../_components/use-api';
import { AccountStatusPill, PointsCell } from '../_components/rewards-ui';
import rewardsMessages from '../_messages';
import type { Pagination, RewardCustomerRow } from '../_types';

const KEYS = ['search', 'filter', 'sort', 'page'] as const;
const FILTERS = ['', 'active', 'suspended', 'with_points', 'expiring', 'high', 'with_referrals'];

function CustomersList() {
  const t = useMessages(rewardsMessages);
  const tc = t.customers;
  const f = useFormat();
  const router = useRouter();
  const { values, setParams } = useQueryParams(KEYS);
  const [draft, setDraft] = useState(values.search);
  useEffect(() => setDraft(values.search), [values.search]);
  const ids = { search: useId(), filter: useId(), sort: useId() };
  const { data, error, loading, reload } = useApi<{ customers: RewardCustomerRow[]; pagination: Pagination }>(
    `/admin/rewards/customers${qs({ ...values, limit: 25 })}`
  );
  const hasFilters = Boolean(values.search || values.filter);

  return (
    <>
      <PageHeader title={tc.title} description={tc.description} />

      <form
        role="search"
        className="mb-4 grid gap-3 rounded-2xl border border-border bg-white p-4 md:grid-cols-[1fr_240px_200px_auto] md:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setParams({ search: draft.trim() });
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor={ids.search}>{tc.searchLabel}</Label>
          <Input id={ids.search} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={tc.searchPlaceholder} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.filter}>{tc.filterLabel}</Label>
          <NativeSelect id={ids.filter} value={values.filter} onChange={(e) => setParams({ filter: e.target.value })}>
            {FILTERS.map((k) => (
              <option key={k} value={k}>
                {tc.filters[k]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.sort}>{tc.sortLabel}</Label>
          <NativeSelect id={ids.sort} value={values.sort} onChange={(e) => setParams({ sort: e.target.value })}>
            <option value="">{tc.sort.recent}</option>
            <option value="points">{tc.sort.points}</option>
          </NativeSelect>
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="outline">
            <Search className="mr-2 h-4 w-4" aria-hidden="true" />
            {t.common.search}
          </Button>
          {(hasFilters || values.sort) && (
            <Button type="button" variant="ghost" onClick={() => router.replace('/admin/rewards/kunden')}>
              {t.common.reset}
            </Button>
          )}
        </div>
      </form>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton />
      ) : data.customers.length === 0 ? (
        <EmptyState icon={Users} title={tc.emptyTitle} description={hasFilters ? tc.emptyFiltered : tc.emptyAll} />
      ) : (
        <div aria-busy={loading}>
          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-white md:block">
            <table className="w-full min-w-[1000px] text-sm">
              <caption className="sr-only">{tc.caption}</caption>
              <thead>
                <tr className="border-b border-border bg-cream/60 text-left text-xs font-medium text-muted-grey">
                  <th scope="col" className="px-3 py-3">{tc.colCustomer}</th>
                  <th scope="col" className="px-3 py-3">{tc.colId}</th>
                  <th scope="col" className="px-3 py-3 text-right">{tc.colAvailable}</th>
                  <th scope="col" className="px-3 py-3 text-right">{tc.colPending}</th>
                  <th scope="col" className="px-3 py-3 text-right">{tc.colReserved}</th>
                  <th scope="col" className="px-3 py-3 text-right">{tc.colEarned}</th>
                  <th scope="col" className="px-3 py-3 text-right">{tc.colRedeemed}</th>
                  <th scope="col" className="px-3 py-3 text-right">{tc.colReferrals}</th>
                  <th scope="col" className="px-3 py-3">{tc.colStatus}</th>
                  <th scope="col" className="px-3 py-3">{tc.colLast}</th>
                  <th scope="col" className="px-3 py-3">
                    <span className="sr-only">{tc.colAction}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.customers.map((c) => (
                  <tr key={c.customer.id} className="hover:bg-cream/40">
                    <td className="max-w-[220px] px-3 py-3">
                      <Link href={`/admin/rewards/kunden/${c.customer.id}`} className="font-medium text-pine hover:underline">
                        {c.customer.name ?? t.common.unknownCustomer}
                      </Link>
                      <span className="block break-all text-xs text-muted-grey">{c.customer.email}</span>
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-muted-grey">{c.customer.id}</td>
                    <td className="px-3 py-3 text-right">
                      <PointsCell value={c.availablePoints} />
                      <span className="block text-[11px] text-muted-grey">{f.euro(c.availableValueCents)}</span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{f.number(c.pendingPoints)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{f.number(c.reservedPoints)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{f.number(c.lifetimeEarnedPoints)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{f.number(c.lifetimeRedeemedPoints)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{f.number(c.successfulReferrals)}</td>
                    <td className="px-3 py-3">
                      <AccountStatusPill status={c.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-grey">{f.dateTime(c.lastTransactionAt)}</td>
                    <td className="px-3 py-3">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/admin/rewards/kunden/${c.customer.id}`}>
                          {t.common.open}
                          <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {data.customers.map((c) => (
              <li key={c.customer.id}>
                <Link
                  href={`/admin/rewards/kunden/${c.customer.id}`}
                  className="block rounded-2xl border border-border bg-white p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-charcoal">{c.customer.name ?? t.common.unknownCustomer}</p>
                      <p className="break-all text-xs text-muted-grey">{c.customer.email}</p>
                    </div>
                    <AccountStatusPill status={c.status} />
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    {[
                      [tc.colAvailable, c.availablePoints],
                      [tc.colPending, c.pendingPoints],
                      [tc.colReserved, c.reservedPoints],
                      [tc.colEarned, c.lifetimeEarnedPoints],
                      [tc.colRedeemed, c.lifetimeRedeemedPoints],
                      [tc.colReferrals, c.successfulReferrals],
                    ].map(([label, v]) => (
                      <div key={String(label)} className="min-w-0">
                        <dt className="text-muted-grey [hyphens:auto]">{label}</dt>
                        <dd className="font-semibold tabular-nums text-charcoal">{f.number(Number(v))}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-2 text-xs text-muted-grey">
                    {tc.colLast}: {f.dateTime(c.lastTransactionAt)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>

          <PaginationBar pagination={data.pagination} disabled={loading} onPageChange={(page) => setParams({ page })} />
        </div>
      )}
    </>
  );
}

export default function RewardsCustomersPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <CustomersList />
    </Suspense>
  );
}
