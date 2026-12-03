'use client';

import Link from 'next/link';
import { CalendarCheck, ChevronRight, MapPin, PawPrint, UserRound } from 'lucide-react';

import { Skeleton } from '@/componets/ui/skeleton';
import { useFormat, useMessages } from '@/lib/i18n/client';
import common from '@/lib/i18n/messages/common';
import type { ApiState } from '@/app/admin/_components/use-api';

import portalMessages from '../_portal-messages';
import { CashBadge, useJobTime } from './cash';
import { JobStatusBadge, type WorkerJobWithSlot } from './job-card';
import { berlinToday, calendarDay } from './job-flow';

const nextDay = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * First thing on the cleaner's home screen: the next assigned job (today or later),
 * with time, customer, address and one clear button. Uses the "upcoming" job list
 * (sorted by date and start time) – no extra request.
 */
export function NextJobCard({ state }: { state: ApiState<{ jobs: WorkerJobWithSlot[] }> }) {
  const t = useMessages(portalMessages).dashboard;
  const extra = useMessages(portalMessages).jobExtra;
  const c = useMessages(common);
  const f = useFormat();
  const jobTime = useJobTime();
  const job = state.data?.jobs[0];

  // Loading or failed: the job list further down shows the error with "retry"
  if (!state.data) {
    if (state.error) return null;
    return <Skeleton className="h-44 rounded-2xl" role="status" aria-label={t.nextLoading} />;
  }

  if (!job) {
    return (
      <section aria-labelledby="next-title" className="rounded-2xl border border-dashed border-border bg-white p-5">
        <h2 id="next-title" className="text-sm font-semibold text-pine-dark">
          {t.nextTitle}
        </h2>
        <p className="mt-2 flex items-start gap-2 text-sm text-muted-grey">
          <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0 text-sage" aria-hidden="true" />
          {t.nextEmpty}
        </p>
      </section>
    );
  }

  const day = calendarDay(job.preferredDate);
  const today = berlinToday();
  const relative = day === today ? t.nextToday : day === nextDay(today) ? t.nextTomorrow : null;
  const service = c.services[job.serviceId] ?? job.serviceId;

  return (
    <section aria-labelledby="next-title" className="rounded-2xl border border-sage bg-white shadow-sm">
      <Link
        href={`/worker/jobs/${job._id}`}
        className="block rounded-2xl p-5 transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="next-title" className="text-sm font-semibold text-muted-grey">
            {t.nextTitle}
          </h2>
          <JobStatusBadge status={job.status} />
        </div>
        <p className="mt-2 text-sm font-semibold text-pine">
          {relative ? `${relative} · ` : ''}
          {f.dateLong(job.preferredDate)}
        </p>
        <p className="text-2xl font-bold tracking-tight text-pine-dark">{jobTime(job.slot, job.slotEnd, job.estimate?.durationMinutes)}</p>
        <p className="text-sm text-muted-grey">{service}</p>

        <ul className="mt-3 space-y-1.5 text-base text-charcoal">
          {job.customerDetails.name && (
            <li className="flex items-center gap-2">
              <UserRound className="h-5 w-5 shrink-0 text-pine" aria-hidden="true" />
              <span className="min-w-0 truncate">{job.customerDetails.name}</span>
            </li>
          )}
          <li className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-pine" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {job.customerDetails.address}, {job.customerDetails.postcode}
            </span>
          </li>
        </ul>

        {(job.cash || job.pets) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {job.cash && <CashBadge amount={job.cash.collected ? undefined : f.euro(job.cash.amountCents)} />}
            {job.pets && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                <PawPrint className="h-3.5 w-3.5" aria-hidden="true" />
                {extra.petsShort}
              </span>
            )}
          </div>
        )}

        <span className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-1 rounded-lg bg-pine px-5 text-base font-semibold text-white">
          {t.nextOpen}
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </span>
      </Link>
    </section>
  );
}
