'use client';

import type { ShiftTime, WorkerExtraTimeRequest } from '@/lib/types';
import Link from 'next/link';
import { ChevronRight, ClipboardList, MapPin, MessageSquare, PawPrint, UserRound } from 'lucide-react';

import { useFormat, useMessages } from '@/lib/i18n/client';
import common from '@/lib/i18n/messages/common';
import type { BookingStatus, WorkerJob } from '@/lib/types';
import { cn } from '@/lib/utils';

import messages from '../_messages';
import confirmMessages from '../_confirm-messages';
import autoMessages from '../_auto-messages';
import portalMessages from '../_portal-messages';
import { CashBadge, useJobTime } from './cash';
import { JOB_STATUS_CLASSES } from './labels';

type WorkerPayout = NonNullable<WorkerJob['workerPayout']>;

/** The API also returns the slot end time ("HH:MM"), when the job was assigned and the cash kept from the customer */
export type WorkerJobWithSlot = Omit<WorkerJob, 'workerPayout'> & {
  slotEnd?: string;
  assignedAt?: string;
  workerPayout?: (WorkerPayout & { cashHeldCents?: number }) | null;
  extraTimeRequests?: WorkerExtraTimeRequest[];
  /** Booked vs. actual times (late start, extensions) */
  shiftTime?: ShiftTime;
  /** Past job still open: late confirmation ("Job erledigt bestätigen") */
  confirmation?: JobConfirmationInfo | null;
  /** Auto assignment: assigned and not opened yet / "can't make it" possible */
  isNew?: boolean;
  canReportEmergency?: boolean;
  /** No strike when reported more than this many hours ahead (null = never a strike) */
  emergencyNoStrikeHours?: number | null;
  /** Completed job: the cleaner's own internal rating of the customer (null = not rated yet) */
  customerRating?: { rating: number; comment?: string; createdAt?: string } | null;
};

export type JobConfirmationInfo = {
  needed: boolean;
  possible: boolean;
  deadline: string;
  graceDays: number;
  defaults: { startTime: string; endTime: string };
};

export function JobStatusBadge({ status }: { status: BookingStatus }) {
  const t = useMessages(messages);
  const c = useMessages(common);
  const label =
    (t.jobStatus as Partial<Record<BookingStatus, string>>)[status] ?? c.bookingStatus[status]?.label ?? status;
  const className = JOB_STATUS_CLASSES[status] ?? 'bg-gray-100 text-gray-700 border-gray-200';
  return (
    <span className={cn('inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold', className)}>
      {label}
    </span>
  );
}

export function JobCard({ job, unread = 0 }: { job: WorkerJobWithSlot; unread?: number }) {
  const t = useMessages(messages);
  const p = useMessages(portalMessages).jobExtra;
  const c = useMessages(common);
  const f = useFormat();
  const jobTime = useJobTime();
  const tc = useMessages(confirmMessages);
  const ta = useMessages(autoMessages);
  const service = c.services[job.serviceId] ?? job.serviceId;

  return (
    <Link
      href={`/worker/jobs/${job._id}`}
      className="block rounded-2xl border border-border bg-white p-4 shadow-sm transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-3">
        {/* When first – that is what a cleaner scans a list for */}
        <div className="min-w-0">
          <p className="text-sm font-semibold text-pine">{f.dateLong(job.preferredDate)}</p>
          <p className="text-lg font-bold leading-snug text-pine-dark">
            {jobTime(job.slot, job.slotEnd, job.estimate?.durationMinutes)}
          </p>
        </div>
        {job.confirmation?.needed ? (
          <span className="inline-flex whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
            {tc.badge}
          </span>
        ) : (
          <span className="flex items-center gap-1.5">
            {job.isNew && <span className="rounded-full bg-pine px-2 py-0.5 text-xs font-bold text-white">{ta.newBadge}</span>}
            <JobStatusBadge status={job.status} />
          </span>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-4">
      <ul className="min-w-0 space-y-1.5 text-sm text-charcoal">
        {job.customerDetails.name && (
          <li className="flex items-center gap-2">
            <UserRound className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
            <span className="truncate font-medium">{job.customerDetails.name}</span>
          </li>
        )}
        <li className="flex items-center gap-2">
          <MapPin className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
          <span className="truncate">
            {job.customerDetails.address}, {job.customerDetails.postcode}
          </span>
        </li>
        <li className="flex items-center gap-2 text-muted-grey">
          <ClipboardList className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
          <span className="truncate">
            {service} · <span className="font-mono text-xs">{job.reference}</span>
          </span>
        </li>
      </ul>
      {job.pay && (
        // What the cleaner earns for this shift (after commission) – final once the job is done
        <div className="shrink-0 text-right">
          <p className="text-xs font-medium text-muted-grey">{t.card.earnLabel}</p>
          <p className="text-xl font-bold text-pine-dark">{f.euro(job.pay.amountCents)}</p>
          <p className="text-xs text-muted-grey">
            {job.pay.final
              ? t.card.earnFinal
              : job.pay.basis === 'commission' && job.pay.commissionPct != null
                ? t.open.payAfterCommission(job.pay.commissionPct)
                : t.card.earnPreview}
          </p>
        </div>
      )}
      </div>
      {(job.pets || unread > 0 || job.cash) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {job.cash && <CashBadge amount={job.cash.collected ? undefined : f.euro(job.cash.amountCents)} />}
          {unread > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-pine px-2.5 py-0.5 text-xs font-semibold text-white">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              {p.unread(unread)}
            </span>
          )}
          {job.pets && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
              <PawPrint className="h-3.5 w-3.5" aria-hidden="true" />
              {p.petsShort}
            </span>
          )}
        </div>
      )}
      <span className="mt-3 flex items-center justify-end text-sm font-semibold text-pine">
        {t.card.details} <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
