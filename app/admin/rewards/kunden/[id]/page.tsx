'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Ban, Calculator, CheckCircle2, ExternalLink, PlusCircle } from 'lucide-react';

import { StatusBadge } from '@/componets/site/status-badge';
import { Button } from '@/componets/ui/button';
import { qs } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';
import type { BookingStatus } from '@/lib/types';

import { DetailSkeleton, EmptyState, ErrorState, InfoList, ListSkeleton, PageHeader, PaginationBar, SectionCard } from '../../../_components/states';
import { useApi } from '../../../_components/use-api';
import { AuditChange, auditReason } from '../../_components/audit-change';
import { AdjustPointsDialog, RecalcDialog, SuspendDialog } from '../../_components/customer-actions';
import { NoteForm } from '../../_components/note-form';
import { AccountStatusPill, FlagStatusPill, PointsCell, ReferralStatusPill, ReviewPill, TxStatusPill, useDay, usePoints } from '../../_components/rewards-ui';
import { TransactionList } from '../../_components/tx-table';
import rewardsMessages from '../../_messages';
import type { CustomerDetail, Pagination, RewardTx } from '../../_types';

function LedgerSection({ customerId, nonce, onChanged }: { customerId: string; nonce: number; onChanged: () => void }) {
  const t = useMessages(rewardsMessages);
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ transactions: RewardTx[]; pagination: Pagination }>(
    `/admin/rewards/transactions${qs({ search: customerId, page, limit: 20, n: nonce })}`
  );
  return (
    <SectionCard title={t.customer.txTitle} description={t.customer.txDescription}>
      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={4} />
      ) : (
        <div aria-busy={loading}>
          <TransactionList items={data.transactions} showCustomer={false} onChanged={onChanged} />
          <PaginationBar pagination={data.pagination} disabled={loading} onPageChange={setPage} />
        </div>
      )}
    </SectionCard>
  );
}

export default function RewardsCustomerPage({ params }: { params: { id: string } }) {
  const t = useMessages(rewardsMessages);
  const tc = t.customer;
  const f = useFormat();
  const day = useDay();
  const pts = usePoints();
  const [nonce, setNonce] = useState(0);
  const { data, error, errorStatus, reload } = useApi<CustomerDetail>(`/admin/rewards/customers/${params.id}?n=${nonce}`);
  const [dialog, setDialog] = useState<null | 'adjust' | 'suspend' | 'restore' | 'recalc'>(null);
  const refresh = () => setNonce((n) => n + 1);

  if (error && !data) {
    return (
      <>
        <PageHeader title={t.customers.title} backHref="/admin/rewards/kunden" backLabel={tc.back} />
        <ErrorState message={errorStatus === 404 ? tc.notFound : error} onRetry={errorStatus === 404 ? undefined : reload} />
      </>
    );
  }
  if (!data) return <DetailSkeleton />;

  const { customer, account } = data;
  const name = customer.name ?? t.common.unknownCustomer;
  const pointValue = account.availablePoints > 0 ? Math.round(account.availableValueCents / account.availablePoints) : undefined;
  const suspended = account.status === 'suspended';

  return (
    <>
      <PageHeader
        title={name}
        description={customer.email}
        backHref="/admin/rewards/kunden"
        backLabel={tc.back}
        actions={
          <>
            <Button type="button" onClick={() => setDialog('adjust')}>
              <PlusCircle className="mr-2 h-4 w-4" aria-hidden="true" />
              {tc.adjust}
            </Button>
            {suspended ? (
              <Button type="button" variant="outline" onClick={() => setDialog('restore')}>
                <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                {tc.restore}
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => setDialog('suspend')}>
                <Ban className="mr-2 h-4 w-4" aria-hidden="true" />
                {tc.suspend}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={() => setDialog('recalc')}>
              <Calculator className="mr-2 h-4 w-4" aria-hidden="true" />
              {tc.recalc}
            </Button>
          </>
        }
      />

      {suspended && (
        <p role="status" className="mb-4 flex gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {tc.suspendedBanner(account.suspendedReason ?? '')}
        </p>
      )}

      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-5">
          <SectionCard title={tc.balancesTitle} className="lg:col-span-3" actions={<AccountStatusPill status={account.status} />}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-pine/30 bg-mint/40 p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-grey">{tc.available}</p>
                <p className="text-2xl font-bold tabular-nums text-pine-dark">{pts(account.availablePoints)}</p>
                <p className="text-xs text-muted-grey">{t.common.worth(f.euro(account.availableValueCents))}</p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-grey">{tc.pending}</p>
                <p className="text-2xl font-bold tabular-nums text-charcoal">{pts(account.pendingPoints)}</p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-grey">{tc.reserved}</p>
                <p className="text-2xl font-bold tabular-nums text-charcoal">{pts(account.reservedPoints)}</p>
              </div>
            </div>
            <InfoList
              className="mt-4 sm:grid-cols-4"
              items={[
                [tc.lifetimeEarned, pts(account.lifetimeEarnedPoints)],
                [tc.lifetimeRedeemed, pts(account.lifetimeRedeemedPoints)],
                [tc.lifetimeExpired, pts(account.lifetimeExpiredPoints)],
                [tc.lifetimeReversed, pts(account.lifetimeReversedPoints)],
              ]}
            />
          </SectionCard>

          <SectionCard title={tc.infoTitle} className="lg:col-span-2">
            <InfoList
              className="sm:grid-cols-1"
              items={[
                [tc.email, customer.email ? <span className="break-all">{customer.email}{' '}<span className="text-xs text-muted-grey">({customer.emailVerified ? t.common.emailVerified : t.common.emailNotVerified})</span></span> : '–'],
                [tc.id, <span key="id" className="break-all font-mono text-xs">{customer.id}</span>],
                [tc.since, day(customer.createdAt)],
                [tc.account, customer.isActive === false ? tc.accountInactive : tc.accountActive],
                [tc.referralCode, account.referralCode ? <span className="font-mono">{account.referralCode}</span> : '–'],
                [
                  tc.referredBy,
                  data.referredBy ? (
                    <span>
                      <Link href={`/admin/rewards/kunden/${data.referredBy.referrer?.id}`} className="text-pine hover:underline">
                        {data.referredBy.referrer?.name ?? t.common.unknownCustomer}
                      </Link>{' '}
                      ·{' '}
                      <Link href={`/admin/rewards/empfehlungen/${data.referredBy.id}`} className="text-pine hover:underline">
                        {t.referralStatus[data.referredBy.status] ?? data.referredBy.status}
                      </Link>
                    </span>
                  ) : (
                    '–'
                  ),
                ],
                [tc.lastTx, f.dateTime(account.lastTransactionAt)],
              ]}
            />
            <Link href={`/admin/kunden/${customer.id}`} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-pine hover:underline">
              {tc.openCustomerFile}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </SectionCard>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title={tc.expiryTitle} description={tc.expiryDescription}>
            {data.expirySchedule.length === 0 ? (
              <p className="text-sm text-muted-grey">{tc.expiryEmpty}</p>
            ) : (
              <ul className="max-h-96 divide-y divide-border overflow-y-auto pr-1">
                {data.expirySchedule.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-charcoal">
                        {t.txType[l.type] ?? l.type}
                        {l.bookingRef && <span className="ml-1 font-mono text-xs text-muted-grey">{l.bookingRef}</span>}
                      </p>
                      <p className="text-xs text-muted-grey">
                        {tc.colExpires}: {l.expiresAt ? day(l.expiresAt) : tc.noExpiry}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <TxStatusPill status={l.status} holdReason={l.holdReason} />
                      <PointsCell value={l.points} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={tc.reservationsTitle} description={tc.reservationsDescription}>
            {data.reservations.length === 0 ? (
              <p className="text-sm text-muted-grey">{tc.reservationsEmpty}</p>
            ) : (
              <ul className="max-h-96 divide-y divide-border overflow-y-auto pr-1">
                {data.reservations.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      {r.booking ? (
                        <Link href={`/admin/buchungen/${r.booking._id}`} className="font-mono text-sm text-pine hover:underline">
                          {r.booking.reference ?? r.booking._id}
                        </Link>
                      ) : (
                        '–'
                      )}
                      {r.booking?.status && (
                        <span className="ml-2">
                          <StatusBadge kind="booking" status={r.booking.status as BookingStatus} />
                        </span>
                      )}
                      <p className="text-xs text-muted-grey">
                        {tc.colSince}: {f.dateTime(r.createdAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <PointsCell value={r.points} />
                      <p className="text-xs text-muted-grey">
                        {tc.colDiscount}: {f.euro(r.discountCents)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <LedgerSection customerId={customer.id} nonce={nonce} onChanged={refresh} />

        <SectionCard title={tc.referralsTitle}>
          {data.referrals.length === 0 ? (
            <p className="text-sm text-muted-grey">{tc.referralsEmpty}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.referrals.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/admin/rewards/empfehlungen/${r.id}`} className="font-medium text-pine hover:underline">
                      {r.referred?.name ?? t.common.unknownCustomer}
                    </Link>
                    {r.referred?.email && <span className="block break-all text-xs text-muted-grey">{r.referred.email}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ReferralStatusPill status={r.status} />
                    <ReviewPill status={r.review?.status} />
                    {r.referrerRewardPoints > 0 && <PointsCell value={r.referrerRewardPoints} signed />}
                    {r.rewardedAt && <span className="text-xs text-muted-grey">{day(r.rewardedAt)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard
            title={tc.flagsTitle}
            actions={
              data.flags.length > 0 ? (
                <Link href="/admin/rewards/pruefung" className="text-sm font-semibold text-pine hover:underline">
                  {t.review.title}
                </Link>
              ) : undefined
            }
          >
            {data.flags.length === 0 ? (
              <p className="text-sm text-muted-grey">{tc.flagsEmpty}</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.flags.map((fl) => (
                  <li key={fl._id} className="space-y-1 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-charcoal">{t.flagKind[fl.kind] ?? fl.kind}</span>
                      <FlagStatusPill status={fl.status} />
                    </div>
                    {fl.details && <p className="break-words text-xs text-muted-grey">{fl.details}</p>}
                    <p className="text-xs text-muted-grey">{f.dateTime(fl.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={tc.notesTitle}>
            <NoteForm path={`/admin/rewards/customers/${customer.id}/notes`} onSaved={refresh} />
            {account.notes.length === 0 ? (
              <p className="mt-4 text-sm text-muted-grey">{tc.notesEmpty}</p>
            ) : (
              <ul className="mt-4 divide-y divide-border">
                {[...account.notes].reverse().map((n, i) => (
                  <li key={n._id ?? i} className="py-2.5">
                    <p className="whitespace-pre-wrap break-words text-sm text-charcoal">{n.text}</p>
                    <p className="text-xs text-muted-grey">{f.dateTime(n.at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <SectionCard title={tc.historyTitle}>
          {data.adminHistory.length === 0 ? (
            <EmptyState title={tc.historyEmpty} />
          ) : (
            <ul className="divide-y divide-border">
              {data.adminHistory.map((h) => {
                const reason = auditReason(h.after);
                return (
                  <li key={h.id} className="grid gap-1 py-3 sm:grid-cols-[180px_1fr_1fr] sm:gap-4">
                    <div>
                      <p className="text-sm font-medium text-charcoal">{t.audit.actions[h.action] ?? h.action}</p>
                      <p className="text-xs text-muted-grey">
                        {f.dateTime(h.at)} · {h.actor?.name ?? t.common.system}
                      </p>
                    </div>
                    <AuditChange before={h.before} after={h.after} />
                    <p className="break-words text-sm text-charcoal">{reason || <span className="text-muted-grey">–</span>}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      <AdjustPointsDialog
        customerId={customer.id}
        customerName={name}
        available={account.availablePoints}
        pointValueCents={pointValue}
        open={dialog === 'adjust'}
        onOpenChange={(o) => !o && setDialog(null)}
        onDone={refresh}
      />
      <SuspendDialog
        customerId={customer.id}
        customerName={name}
        mode={dialog === 'restore' ? 'restore' : 'suspend'}
        open={dialog === 'suspend' || dialog === 'restore'}
        onOpenChange={(o) => !o && setDialog(null)}
        onDone={refresh}
      />
      <RecalcDialog customerId={customer.id} open={dialog === 'recalc'} onOpenChange={(o) => !o && setDialog(null)} onDone={refresh} />
    </>
  );
}
