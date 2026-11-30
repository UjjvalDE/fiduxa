'use client';

// "Angebot für dich – bitte bestätigen": direct assignments (office, automatic,
// replacement, cleaner code) are only final once the cleaner accepts. Shown
// prominently on the dashboard in both assignment modes.
import { useEffect, useRef, useState } from 'react';
import { BellRing, Building2, Check, Clock, Home, Loader2, Repeat, Users, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { ApiError, api } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';
import common from '@/lib/i18n/messages/common';
import type { OpenJob } from '@/lib/types';
import { useApi } from '@/app/admin/_components/use-api';

import offerMessages from '../_offer-messages';
import { useJobTime } from './cash';
import { isConflict, useWorkerErrorText } from './job-flow';
import { OpenJobFacts } from './open-jobs';

export interface JobOffer extends OpenJob {
  offer: {
    offeredAt: string;
    expiresAt: string;
    /** admin = picked by the office; auto / fallback / replacement / code / retry = by the system */
    source: string | null;
    recurring: boolean;
    reassignment: boolean;
  };
}

interface OffersResponse {
  count: number;
  offers: JobOffer[];
}

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const berlinDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(iso));

/** Re-render every 30 s so the remaining minutes stay roughly right */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function Deadline({ expiresAt }: { expiresAt: string }) {
  const t = useMessages(offerMessages);
  const f = useFormat();
  const now = useNow();
  const mins = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 60_000));
  const sameDay = berlinDay(expiresAt) === berlinDay(new Date(now).toISOString());
  return (
    <p className="flex items-start gap-2 text-sm font-semibold text-amber-900">
      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        {sameDay ? t.deadline(berlinTime(expiresAt), mins) : t.deadlineDay(f.dateShort(expiresAt), berlinTime(expiresAt))}
        <span className="block font-normal">{t.afterDeadline}</span>
      </span>
    </p>
  );
}

function OfferCard({
  job,
  busy,
  onAccept,
  onDecline,
}: {
  job: JobOffer;
  busy: string | null;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const t = useMessages(offerMessages);
  const c = useMessages(common);
  const f = useFormat();
  const [asking, setAsking] = useState(false);
  const when = f.dateShort(job.preferredDate);
  const time = useJobTime()(job.slot, job.slotEnd, job.estimate?.durationMinutes);
  const titleId = `offer-${job._id}`;
  const disabled = busy !== null;

  return (
    <article aria-labelledby={titleId} className="rounded-2xl border-2 border-amber-300 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-3">
        <h3 id={titleId} className="flex items-center gap-2 text-lg font-semibold text-pine-dark">
          <Home className="h-5 w-5 text-pine" aria-hidden="true" />
          {c.services[job.serviceId] ?? job.serviceId}
        </h3>
        <span className="font-mono text-xs text-muted-grey">{job.reference}</span>
      </div>
      <div className="mb-3 space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
        <Deadline expiresAt={job.offer.expiresAt} />
        {job.offer.source === 'admin' && (
          <p className="flex items-start gap-2 text-sm text-amber-900">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {t.fromOffice}
          </p>
        )}
        {job.offer.recurring && (
          <p className="flex items-start gap-2 text-sm text-amber-900">
            <Repeat className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {t.recurring}
          </p>
        )}
        {job.offer.reassignment && (
          <p className="flex items-start gap-2 text-sm text-amber-900">
            <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {t.reassignment}
          </p>
        )}
      </div>
      <OpenJobFacts job={job} />
      {asking ? (
        <div className="mt-4 space-y-2" role="group" aria-label={t.declineQuestion}>
          <p className="text-sm font-medium text-charcoal">{t.declineQuestion}</p>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-14 text-base" onClick={() => setAsking(false)} disabled={disabled}>
              {t.declineCancel}
            </Button>
            <Button type="button" variant="destructive" className="h-14 text-base" onClick={onDecline} disabled={disabled}>
              {busy === `decline:${job._id}` ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> : <X className="mr-2 h-5 w-5" aria-hidden="true" />}
              {t.declineConfirm}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-14 text-base"
            onClick={() => setAsking(true)}
            disabled={disabled}
            aria-label={t.declineAria(when, time)}
          >
            <X className="mr-2 h-5 w-5" aria-hidden="true" />
            {t.decline}
          </Button>
          <Button type="button" className="h-14 text-base" onClick={onAccept} disabled={disabled} aria-label={t.acceptAria(when, time)}>
            {busy === `accept:${job._id}` ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> : <Check className="mr-2 h-5 w-5" aria-hidden="true" />}
            {t.accept}
          </Button>
        </div>
      )}
    </article>
  );
}

/** Dashboard section – renders nothing while there is no pending offer */
export function JobOffersPanel({ onChanged }: { onChanged: () => void }) {
  const t = useMessages(offerMessages);
  const workerErrorText = useWorkerErrorText();
  const { data, reload, setData } = useApi<OffersResponse>('/worker/jobs/offers');
  const [busy, setBusy] = useState<string | null>(null);
  const pendingRef = useRef(false);

  // New offers can arrive any time: refresh every 60 s while the page is visible
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = window.setInterval(refreshIfVisible, 60_000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [reload]);

  const errorText = (err: unknown) => {
    const code = err instanceof ApiError ? err.code : undefined;
    if (code === 'OFFER_EXPIRED') return t.expired;
    if (code === 'OFFER_NOT_FOUND') return t.gone;
    if (code === 'OFFER_CLOSED') return t.closed;
    return workerErrorText(err);
  };
  const removeOffer = (id: string) =>
    setData((prev) => (prev ? { ...prev, count: Math.max(0, prev.count - 1), offers: prev.offers.filter((o) => o._id !== id) } : prev));

  const run = async (job: JobOffer, kind: 'accept' | 'decline') => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setBusy(`${kind}:${job._id}`);
    try {
      await api.post(`/worker/jobs/${job._id}/offer/${kind}`, {});
      removeOffer(job._id);
      toast.success(kind === 'accept' ? t.accepted : t.declined);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
      if (isConflict(err) || (err instanceof ApiError && err.status === 404)) reload();
    } finally {
      pendingRef.current = false;
      setBusy(null);
    }
  };

  const offers = data?.offers ?? [];
  if (offers.length === 0) return null;
  return (
    <section aria-labelledby="offers-title" className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50/60 p-4">
      <h2 id="offers-title" className="flex items-center gap-2 text-lg font-semibold text-amber-950">
        <BellRing className="h-5 w-5 shrink-0" aria-hidden="true" />
        {t.title}
        <span className="inline-flex min-w-[24px] items-center justify-center rounded-full bg-amber-600 px-1.5 text-sm font-bold text-white">
          {offers.length}
        </span>
      </h2>
      <p className="text-sm text-amber-950">{t.intro(offers.length)}</p>
      <ul className="space-y-3">
        {offers.map((job) => (
          <li key={job._id}>
            <OfferCard job={job} busy={busy} onAccept={() => run(job, 'accept')} onDecline={() => run(job, 'decline')} />
          </li>
        ))}
      </ul>
    </section>
  );
}
