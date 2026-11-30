'use client';

// "Mehr Zeit buchen": the customer asks the assigned cleaner for 15/30/45/60
// more minutes and sees the cost + new end first. The cleaner accepts or
// declines; after acceptance the customer pays (price-adjustments.tsx) and
// only then the appointment is extended.
import { useId, useRef, useState } from 'react';
import { Clock, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import { translateApiError } from '@/lib/i18n/api-errors';
import type { ExtensionOptions } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ErrorBox } from '../../buchung/_components/form-field';
import serviceMessages from '../_service-messages';

export function ExtensionRequest({ bookingId, extension, onChanged }: { bookingId: string; extension: ExtensionOptions | null | undefined; onChanged: () => void }) {
  const t = useMessages(serviceMessages).extraTime;
  const f = useFormat();
  const { locale } = useLocale();
  const id = useId();
  const firstAvailable = extension?.options.find((o) => o.available)?.minutes ?? null;
  const [minutes, setMinutes] = useState<number | null>(firstAvailable);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  if (!extension?.possible) return null;
  const anyAvailable = firstAvailable !== null;
  const selected = minutes ?? firstAvailable;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy.current || selected === null) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await api.post(`/customer/bookings/${encodeURIComponent(bookingId)}/extensions`, { minutes: selected, ...(reason.trim() && { reason: reason.trim() }) });
      toast.success(t.sentToast);
      setReason('');
      onChanged();
    } catch (err) {
      setError(translateApiError(err, locale));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-border bg-white p-5 sm:p-6">
      <h2 id={`${id}-title`} className="m-0 flex items-center gap-2 text-lg font-bold tracking-tight text-pine-dark">
        <Clock className="h-5 w-5 text-pine" aria-hidden="true" /> {t.requestTitle}
      </h2>
      <p className="mb-0 mt-2 text-sm text-charcoal">{t.requestIntro}</p>
      {!anyAvailable ? (
        <p className="mb-0 mt-3 text-sm text-muted-grey">{t.noneFits}</p>
      ) : (
        <form onSubmit={submit} className="mt-4 grid gap-3" noValidate>
          <fieldset className="m-0 grid gap-2 border-0 p-0">
            {extension.options.map((o) => (
              <label
                key={o.minutes}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm',
                  !o.available && 'cursor-not-allowed opacity-60',
                  selected === o.minutes ? 'border-pine bg-mint' : 'border-border bg-white'
                )}
              >
                <input type="radio" name={`${id}-min`} value={o.minutes} checked={selected === o.minutes} disabled={!o.available} onChange={() => setMinutes(o.minutes)} />
                <span className="tabular-nums">
                  {t.option(o.minutes, f.euro(o.priceCents), o.newEnd)}
                  {!o.available && <span className="block text-xs text-muted-grey">{t.unavailable}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <label className="grid gap-1 text-sm">
            <span className="font-semibold text-charcoal">{t.reasonLabel}</span>
            <textarea value={reason} maxLength={500} rows={2} onChange={(e) => setReason(e.target.value)} className="rounded-md border border-border bg-white px-3 py-2 text-base" />
          </label>
          {error && <ErrorBox message={error} />}
          <div>
            <button type="submit" disabled={pending || selected === null} className="button button-small">
              {pending && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t.submit}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
