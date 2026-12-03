'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, CircleDot, Info, RefreshCw, ShieldAlert, ShieldCheck, StickyNote, XCircle } from 'lucide-react';
import { toast } from 'sonner';

import { StatusBadge } from '@/componets/site/status-badge';
import { Button } from '@/componets/ui/button';
import { api } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';
import type { BookingPaymentStatus, BookingStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

import { DetailSkeleton, ErrorState, InfoList, PageHeader, SectionCard } from '../../../_components/states';
import { useApi } from '../../../_components/use-api';
import { ActionDialog } from '../../_components/action-dialog';
import { NoteForm } from '../../_components/note-form';
import { FlagStatusPill, PersonLabel, ReferralStatusPill, ReviewPill, useDay, usePoints } from '../../_components/rewards-ui';
import { TransactionList } from '../../_components/tx-table';
import rewardsMessages from '../../_messages';
import type { ReferralDetail } from '../../_types';

type DialogKind = 'review' | 'approve' | 'reject' | 'recheck';

const HISTORY_ICON: Record<string, typeof CircleDot> = {
  rewarded: CheckCircle2,
  rejected: XCircle,
  review_opened: ShieldAlert,
  review_cleared: ShieldCheck,
  note: StickyNote,
};

export default function RewardsReferralPage({ params }: { params: { id: string } }) {
  const t = useMessages(rewardsMessages);
  const tr = t.referral;
  const f = useFormat();
  const day = useDay();
  const pts = usePoints();
  const [nonce, setNonce] = useState(0);
  const { data, error, errorStatus, reload } = useApi<ReferralDetail>(`/admin/rewards/referrals/${params.id}?n=${nonce}`);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const refresh = () => setNonce((n) => n + 1);

  if (error && !data) {
    return (
      <>
        <PageHeader title={t.referrals.title} backHref="/admin/rewards/empfehlungen" backLabel={tr.back} />
        <ErrorState message={errorStatus === 404 ? tr.notFound : error} onRetry={errorStatus === 404 ? undefined : reload} />
      </>
    );
  }
  if (!data) return <DetailSkeleton />;

  const r = data.referral;
  const reviewOpen = r.review?.status === 'open';
  const rejected = r.status === 'rejected';
  const rewarded = r.status === 'rewarded';
  const baseRows: [string, React.ReactNode][] = [
    [tr.code, r.code],
    [tr.referrer, r.referrer?.name ?? t.common.unknownCustomer],
    [tr.referred, r.referred?.name ?? t.common.unknownCustomer],
  ];
  const blockerText = (b: string) => tr.blockers[b] ?? tr.unknownBlocker(b);

  return (
    <>
      <PageHeader
        title={tr.title(r.code)}
        backHref="/admin/rewards/empfehlungen"
        backLabel={tr.back}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <ReferralStatusPill status={r.status} />
            <ReviewPill status={r.review?.status} />
          </span>
        }
        actions={
          <>
            {!rejected && !rewarded && (
              <Button type="button" variant="outline" onClick={() => setDialog('recheck')}>
                <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
                {tr.recheck}
              </Button>
            )}
            {!rejected && !reviewOpen && (
              <Button type="button" variant="outline" onClick={() => setDialog('review')}>
                <ShieldAlert className="mr-2 h-4 w-4" aria-hidden="true" />
                {tr.markReview}
              </Button>
            )}
            {!rejected && reviewOpen && (
              <Button type="button" onClick={() => setDialog('approve')}>
                <ShieldCheck className="mr-2 h-4 w-4" aria-hidden="true" />
                {tr.approve}
              </Button>
            )}
            {!rejected && (
              <Button type="button" variant="destructive" onClick={() => setDialog('reject')}>
                <XCircle className="mr-2 h-4 w-4" aria-hidden="true" />
                {tr.reject}
              </Button>
            )}
          </>
        }
      />

      <div className="space-y-6">
        <section
          aria-labelledby="blockers-title"
          className={cn('rounded-2xl border p-5', rewarded ? 'border-sage bg-mint/50' : data.blockers.length ? 'border-amber-200 bg-amber-50' : 'border-border bg-white')}
        >
          <h2 id="blockers-title" className="flex items-center gap-2 text-base font-semibold text-pine-dark">
            <Info className="h-4 w-4" aria-hidden="true" />
            {tr.blockersTitle}
          </h2>
          {rewarded && data.blockers.length === 0 ? (
            <p className="mt-2 flex items-center gap-2 text-sm text-pine">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {tr.blockersRewarded}
            </p>
          ) : data.blockers.length === 0 ? (
            <p className="mt-2 text-sm text-charcoal">{tr.blockersNone}</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {data.blockers.map((b) => (
                <li key={b} className="flex gap-2 text-sm text-amber-900">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{blockerText(b)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid gap-6 lg:grid-cols-5">
          <SectionCard title={tr.summaryTitle} className="lg:col-span-3">
            <InfoList
              items={[
                [tr.code, <span key="c" className="font-mono">{r.code}</span>],
                [tr.source, t.source[r.source] ?? r.source],
                [tr.referrer, <PersonLabel key="a" person={r.referrer} href={r.referrer ? `/admin/rewards/kunden/${r.referrer.id}` : undefined} />],
                [
                  tr.referred,
                  <span key="b" className="block">
                    <PersonLabel person={r.referred} href={r.referred ? `/admin/rewards/kunden/${r.referred.id}` : undefined} />
                    <span className="text-xs text-muted-grey">{r.referred?.emailVerified ? t.common.emailVerified : t.common.emailNotVerified}</span>
                  </span>,
                ],
                [tr.registeredAt, f.dateTime(r.registeredAt)],
                [tr.rewardedAt, f.dateTime(r.rewardedAt)],
                [tr.referrerReward, pts(r.referrerRewardPoints)],
                [tr.friendReward, pts(r.friendRewardPoints)],
                [tr.review, <ReviewPill key="rv" status={r.review?.status} />],
                [tr.reviewReasons, (r.review?.reasons ?? []).map((x) => t.reviewReasons[x] ?? x).join(', ')],
                [tr.reviewNote, r.review?.note ?? ''],
                [tr.rejectionReason, r.rejectionReason ? tr.blockers[r.rejectionReason] ?? r.rejectionReason : ''],
                [
                  tr.qualifyingBooking,
                  r.qualifyingBooking ? (
                    <Link key="qb" href={`/admin/buchungen/${r.qualifyingBooking.id}`} className="font-mono text-pine hover:underline">
                      {r.qualifyingBooking.reference ?? r.qualifyingBooking.id}
                    </Link>
                  ) : (
                    ''
                  ),
                ],
              ]}
            />
          </SectionCard>

          <div className="space-y-6 lg:col-span-2">
            <SectionCard title={tr.firstBookingTitle}>
              {data.firstBooking ? (
                <div className="space-y-2 text-sm">
                  <Link href={`/admin/buchungen/${data.firstBooking._id}`} className="font-mono font-semibold text-pine hover:underline">
                    {data.firstBooking.reference ?? data.firstBooking._id}
                  </Link>
                  <div className="flex flex-wrap gap-2">
                    {data.firstBooking.status && <StatusBadge kind="booking" status={data.firstBooking.status as BookingStatus} />}
                    {data.firstBooking.payment?.status && <StatusBadge kind="payment" status={data.firstBooking.payment.status as BookingPaymentStatus} />}
                  </div>
                  <p className="text-xs text-muted-grey">{f.dateTime(data.firstBooking.createdAt)}</p>
                </div>
              ) : (
                <p className="text-sm text-muted-grey">{tr.firstBookingEmpty}</p>
              )}
            </SectionCard>

            <SectionCard title={tr.notesTitle}>
              <NoteForm path={`/admin/rewards/referrals/${r.id}/notes`} onSaved={refresh} />
            </SectionCard>
          </div>
        </div>

        <SectionCard title={tr.timelineTitle}>
          {r.history.length === 0 ? (
            <p className="text-sm text-muted-grey">{tr.timelineEmpty}</p>
          ) : (
            <ol className="relative space-y-4 border-l border-border pl-5">
              {r.history.map((h, i) => {
                const Icon = HISTORY_ICON[h.status] ?? CircleDot;
                const by = h.by && typeof h.by === 'object' ? h.by.name : null;
                return (
                  <li key={`${h.status}-${h.at}-${i}`} className="relative">
                    <span className="absolute -left-[29px] top-0.5 grid h-4 w-4 place-items-center rounded-full bg-white text-pine">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <p className="text-sm font-medium text-charcoal">{tr.history[h.status] ?? h.status}</p>
                    <p className="text-xs text-muted-grey">
                      {f.dateTime(h.at)}
                      {by ? ` · ${t.common.by(by)}` : ''}
                    </p>
                    {h.note && <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-charcoal">{h.status === 'registered' ? t.source[h.note] ?? h.note : h.note}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </SectionCard>

        <SectionCard title={tr.txTitle}>
          <TransactionList items={data.transactions} onChanged={refresh} />
        </SectionCard>

        {data.flags.length > 0 && (
          <SectionCard
            title={tr.flagsTitle}
            actions={
              <Link href="/admin/rewards/pruefung" className="text-sm font-semibold text-pine hover:underline">
                {t.review.title}
              </Link>
            }
          >
            <ul className="divide-y divide-border">
              {data.flags.map((fl) => (
                <li key={fl._id} className="space-y-1 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-charcoal">{t.flagKind[fl.kind] ?? fl.kind}</span>
                    <FlagStatusPill status={fl.status} />
                  </div>
                  {fl.details && <p className="break-words text-xs text-muted-grey">{fl.details}</p>}
                  <p className="text-xs text-muted-grey">{day(fl.createdAt)}</p>
                </li>
              ))}
            </ul>
          </SectionCard>
        )}
      </div>

      <ActionDialog
        open={dialog === 'review'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={tr.reviewDialog.title}
        description={tr.reviewDialog.description}
        preview={[...baseRows, [tr.review, `${t.reviewStatus[r.review?.status ?? 'none']} → ${t.reviewStatus.open}`]]}
        onConfirm={async ({ reason }) => {
          await api.post(`/admin/rewards/referrals/${r.id}/review`, { reason });
          toast.success(tr.reviewDialog.done);
          refresh();
        }}
      />
      <ActionDialog
        open={dialog === 'approve'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={tr.approveDialog.title}
        description={tr.approveDialog.description}
        preview={[...baseRows, [tr.review, `${t.reviewStatus.open} → ${t.reviewStatus.cleared}`]]}
        onConfirm={async ({ reason }) => {
          const res = await api.post<{ rewarded: boolean }>(`/admin/rewards/referrals/${r.id}/approve`, { reason });
          toast.success(res.rewarded ? tr.approveDialog.rewarded : tr.approveDialog.waiting);
          refresh();
        }}
      />
      <ActionDialog
        open={dialog === 'reject'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={tr.rejectDialog.title}
        description={tr.rejectDialog.description}
        destructive
        preview={[...baseRows, [t.common.status, `${t.referralStatus[r.status]} → ${t.referralStatus.rejected}`]]}
        previewNote={
          <p className={cn('rounded-md border px-3 py-2 text-sm', rewarded ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-border text-muted-grey')}>
            {rewarded ? tr.rejectDialog.reverseWarning(pts(r.referrerRewardPoints), pts(r.friendRewardPoints)) : tr.rejectDialog.noReverse}
          </p>
        }
        onConfirm={async ({ reason }) => {
          const res = await api.post<{ reversed: number }>(`/admin/rewards/referrals/${r.id}/reject`, { reason });
          toast.success(tr.rejectDialog.done(res.reversed ?? 0));
          refresh();
        }}
      />
      <ActionDialog
        open={dialog === 'recheck'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={tr.recheckDialog.title}
        description={tr.recheckDialog.description}
        withReason={false}
        confirmStep={false}
        confirmLabel={tr.recheckDialog.confirm}
        onConfirm={async () => {
          const res = await api.post<{ rewarded: boolean }>(`/admin/rewards/referrals/${r.id}/recheck`, {});
          if (res.rewarded) toast.success(tr.recheckDialog.rewarded);
          else toast.info(tr.recheckDialog.notYet);
          refresh();
        }}
      />
    </>
  );
}
