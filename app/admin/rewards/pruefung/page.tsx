'use client';

import { Suspense, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, ClipboardCheck, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Label } from '@/componets/ui/lable';
import { api, qs } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';

import { EmptyState, ErrorState, ListSkeleton, NativeSelect, PageHeader, PaginationBar } from '../../_components/states';
import { useApi, useQueryParams } from '../../_components/use-api';
import { ActionDialog } from '../_components/action-dialog';
import { SuspendDialog } from '../_components/customer-actions';
import { FlagStatusPill } from '../_components/rewards-ui';
import rewardsMessages from '../_messages';
import { FLAG_KINDS, FLAG_STATUSES, type FlagStatus, type Pagination, type RewardFlag } from '../_types';

const KEYS = ['status', 'kind', 'page'] as const;

const refObj = <T extends { _id: string }>(v: string | T | null): T | null => (v && typeof v === 'object' ? v : null);

function useFlagRefs(flag: RewardFlag) {
  const t = useMessages(rewardsMessages);
  const customer = refObj(flag.customer);
  const referral = refObj(flag.referral);
  const booking = refObj(flag.booking);
  return { customer, referral, booking, t };
}

function CustomerCell({ flag }: { flag: RewardFlag }) {
  const { customer, t } = useFlagRefs(flag);
  if (!customer) return <span className="text-muted-grey">–</span>;
  return (
    <span className="block min-w-0">
      <Link href={`/admin/rewards/kunden/${customer._id}`} className="font-medium text-pine hover:underline">
        {customer.name ?? t.common.unknownCustomer}
      </Link>
      {customer.email && <span className="block break-all text-xs text-muted-grey">{customer.email}</span>}
    </span>
  );
}

function ReferralCell({ flag }: { flag: RewardFlag }) {
  const { referral, t } = useFlagRefs(flag);
  if (!referral) return <span className="text-muted-grey">–</span>;
  return (
    <Link href={`/admin/rewards/empfehlungen/${referral._id}`} className="font-mono text-xs text-pine hover:underline">
      {referral.code ?? referral._id.slice(-8)}
      {referral.status && <span className="ml-1 font-sans text-muted-grey">({t.referralStatus[referral.status] ?? referral.status})</span>}
    </Link>
  );
}

function BookingCell({ flag }: { flag: RewardFlag }) {
  const { booking } = useFlagRefs(flag);
  if (!booking) return <span className="text-muted-grey">–</span>;
  return (
    <Link href={`/admin/buchungen/${booking._id}`} className="font-mono text-xs text-pine hover:underline">
      {booking.reference ?? booking._id.slice(-8)}
    </Link>
  );
}

function NotesCell({ flag }: { flag: RewardFlag }) {
  const t = useMessages(rewardsMessages);
  const f = useFormat();
  if (!flag.notes?.length) return <span className="text-muted-grey">–</span>;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-pine hover:underline">{t.review.notesCount(flag.notes.length)}</summary>
      <ul className="mt-1 space-y-1.5">
        {flag.notes.map((n, i) => (
          <li key={i} className="rounded bg-cream px-2 py-1">
            <p className="whitespace-pre-wrap break-words text-charcoal">{n.text}</p>
            <p className="text-muted-grey">
              {f.dateTime(n.at)}
              {n.by && typeof n.by === 'object' && n.by.name ? ` · ${n.by.name}` : ''}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

function FlagActions({ flag, onChanged }: { flag: RewardFlag; onChanged: () => void }) {
  const t = useMessages(rewardsMessages);
  const tr = t.review;
  const id = useId();
  const [dialog, setDialog] = useState<null | 'status' | 'suspend'>(null);
  const [status, setStatus] = useState<FlagStatus>(flag.status);
  const customer = refObj(flag.customer);
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          setStatus(flag.status === 'open' ? 'investigating' : flag.status);
          setDialog('status');
        }}
      >
        <ShieldCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        {tr.changeStatus}
      </Button>
      {customer && (
        <Button type="button" size="sm" variant="outline" className="text-red-700" onClick={() => setDialog('suspend')}>
          <Ban className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {tr.suspend}
        </Button>
      )}

      <ActionDialog
        open={dialog === 'status'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={tr.statusDialogTitle}
        description={tr.statusDialogDescription}
        reasonLabel={tr.noteLabel}
        confirmStep={false}
        confirmLabel={tr.saveStatus}
        onConfirm={async ({ reason }) => {
          await api.patch(`/admin/rewards/flags/${flag._id}`, { status, note: reason });
          toast.success(tr.updated);
          onChanged();
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor={id}>{tr.newStatus}</Label>
          <NativeSelect id={id} value={status} onChange={(e) => setStatus(e.target.value as FlagStatus)}>
            {FLAG_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.flagStatus[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </ActionDialog>

      {customer && (
        <SuspendDialog
          customerId={customer._id}
          customerName={customer.name ?? t.common.unknownCustomer}
          mode="suspend"
          open={dialog === 'suspend'}
          onOpenChange={(o) => !o && setDialog(null)}
          onDone={onChanged}
        />
      )}
    </div>
  );
}

function ReviewList() {
  const t = useMessages(rewardsMessages);
  const tr = t.review;
  const f = useFormat();
  const router = useRouter();
  const { values, setParams } = useQueryParams(KEYS);
  const ids = { status: useId(), kind: useId() };
  const { data, error, loading, reload } = useApi<{ flags: RewardFlag[]; pagination: Pagination }>(`/admin/rewards/flags${qs({ ...values, limit: 25 })}`);
  const hasFilters = Boolean(values.status || values.kind);

  return (
    <>
      <PageHeader title={tr.title} description={tr.description} />

      <div className="mb-4 grid gap-3 rounded-2xl border border-border bg-white p-4 sm:grid-cols-[260px_260px_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor={ids.status}>{tr.statusLabel}</Label>
          <NativeSelect id={ids.status} value={values.status} onChange={(e) => setParams({ status: e.target.value })}>
            <option value="">{tr.statusOpen}</option>
            {FLAG_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.flagStatus[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.kind}>{tr.kindLabel}</Label>
          <NativeSelect id={ids.kind} value={values.kind} onChange={(e) => setParams({ kind: e.target.value })}>
            <option value="">{tr.kindAll}</option>
            {FLAG_KINDS.map((k) => (
              <option key={k} value={k}>
                {t.flagKind[k]}
              </option>
            ))}
          </NativeSelect>
        </div>
        {hasFilters && (
          <Button type="button" variant="ghost" onClick={() => router.replace('/admin/rewards/pruefung')}>
            {t.common.reset}
          </Button>
        )}
      </div>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton />
      ) : data.flags.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title={tr.emptyTitle} description={tr.emptyText} />
      ) : (
        <div aria-busy={loading}>
          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-white lg:block">
            <table className="w-full min-w-[1100px] text-sm">
              <caption className="sr-only">{tr.caption}</caption>
              <thead>
                <tr className="border-b border-border bg-cream/60 text-left text-xs font-medium text-muted-grey">
                  <th scope="col" className="px-3 py-3">{tr.colKind}</th>
                  <th scope="col" className="px-3 py-3">{tr.colCustomer}</th>
                  <th scope="col" className="px-3 py-3">{tr.colReferral}</th>
                  <th scope="col" className="px-3 py-3">{tr.colBooking}</th>
                  <th scope="col" className="px-3 py-3">{tr.colReason}</th>
                  <th scope="col" className="px-3 py-3">{tr.colDate}</th>
                  <th scope="col" className="px-3 py-3">{tr.colStatus}</th>
                  <th scope="col" className="px-3 py-3">{tr.colNotes}</th>
                  <th scope="col" className="px-3 py-3">{tr.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border align-top">
                {data.flags.map((fl) => (
                  <tr key={fl._id}>
                    <td className="px-3 py-3 font-medium text-charcoal">{t.flagKind[fl.kind] ?? fl.kind}</td>
                    <td className="max-w-[180px] px-3 py-3">
                      <CustomerCell flag={fl} />
                    </td>
                    <td className="px-3 py-3">
                      <ReferralCell flag={fl} />
                    </td>
                    <td className="px-3 py-3">
                      <BookingCell flag={fl} />
                    </td>
                    <td className="max-w-[260px] break-words px-3 py-3 text-xs text-charcoal">{fl.details || '–'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-grey">{f.dateTime(fl.createdAt)}</td>
                    <td className="px-3 py-3">
                      <FlagStatusPill status={fl.status} />
                    </td>
                    <td className="max-w-[220px] px-3 py-3">
                      <NotesCell flag={fl} />
                    </td>
                    <td className="px-3 py-3">
                      <FlagActions flag={fl} onChanged={reload} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 lg:hidden">
            {data.flags.map((fl) => (
              <li key={fl._id} className="rounded-2xl border border-border bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-charcoal">{t.flagKind[fl.kind] ?? fl.kind}</p>
                    <p className="text-xs text-muted-grey">{f.dateTime(fl.createdAt)}</p>
                  </div>
                  <FlagStatusPill status={fl.status} />
                </div>
                {fl.details && <p className="mt-2 break-words text-sm text-charcoal">{fl.details}</p>}
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div className="col-span-2 min-w-0">
                    <dt className="text-xs text-muted-grey">{tr.colCustomer}</dt>
                    <dd>
                      <CustomerCell flag={fl} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-grey">{tr.colReferral}</dt>
                    <dd>
                      <ReferralCell flag={fl} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-grey">{tr.colBooking}</dt>
                    <dd>
                      <BookingCell flag={fl} />
                    </dd>
                  </div>
                </dl>
                <div className="mt-2">
                  <NotesCell flag={fl} />
                </div>
                <div className="mt-3">
                  <FlagActions flag={fl} onChanged={reload} />
                </div>
              </li>
            ))}
          </ul>

          <PaginationBar pagination={data.pagination} disabled={loading} onPageChange={(page) => setParams({ page })} />
        </div>
      )}
    </>
  );
}

export default function RewardsReviewPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <ReviewList />
    </Suspense>
  );
}
