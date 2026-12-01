'use client';

// Tip confirmation: /konto/buchungen/[id]/trinkgeld?provider=mollie
// The Mollie return page (/zahlung/mollie) has already settled the tip, so this
// page only loads the booking and shows the tip's state (polling briefly while
// it is still being processed) – no payment call here.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CircleAlert, CircleCheck, Hourglass, LoaderCircle, RefreshCw } from 'lucide-react';

import { ApiError, api } from '@/lib/api';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import { translateApiError } from '@/lib/i18n/api-errors';
import type { CustomerTip } from '@/lib/types';
import messages from './tip-messages';

type View =
  | { kind: 'loading' }
  | { kind: 'paid'; tip: CustomerTip }
  | { kind: 'pending' }
  | { kind: 'error'; error: unknown }
  | { kind: 'missing' };

const OBJECT_ID = /^[a-f\d]{24}$/i;
const POLL_MS = 2_000;
const POLL_MAX = 15; // ≈ 30 s

export function TipReturn({ bookingId }: { bookingId: string }) {
  const t = useMessages(messages);
  const f = useFormat();
  const { locale } = useLocale();
  const valid = OBJECT_ID.test(bookingId);
  const [view, setView] = useState<View>(valid ? { kind: 'loading' } : { kind: 'missing' });
  const [round, setRound] = useState(0);
  const attempts = useRef(0);

  useEffect(() => {
    if (!valid) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await api.get<{ tip?: CustomerTip | null }>(`/customer/bookings/${encodeURIComponent(bookingId)}`);
        if (stopped) return;
        const tip = res.tip ?? null;
        if (tip && tip.status !== 'pending_payment') {
          setView({ kind: 'paid', tip });
          return;
        }
      } catch (error) {
        if (stopped) return;
        if (!(error instanceof ApiError && error.transient)) {
          setView({ kind: 'error', error });
          return;
        }
      }
      attempts.current += 1;
      if (attempts.current >= POLL_MAX) {
        setView({ kind: 'pending' });
        return;
      }
      timer = setTimeout(load, POLL_MS);
    };
    attempts.current = 0;
    setView({ kind: 'loading' });
    void load();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [bookingId, valid, round]);

  const bookingHref = `/konto/buchungen/${encodeURIComponent(bookingId)}`;

  return (
    <div className="mx-auto max-w-xl">
      <section className="rounded-2xl border border-border bg-white p-6 text-center sm:p-8" aria-live="polite">
        {view.kind === 'loading' && (
          <div role="status">
            <LoaderCircle className="mx-auto h-10 w-10 animate-spin text-pine" aria-hidden="true" />
            <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.confirmingTitle}</h1>
            <p className="mb-0 mt-3 text-sm text-muted-grey">{t.confirmingText}</p>
          </div>
        )}

        {view.kind === 'paid' && (
          <>
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-mint text-pine">
              <CircleCheck className="h-8 w-8" aria-hidden="true" />
            </span>
            {view.tip.status === 'paid' ? (
              <>
                <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.thanksTitle}</h1>
                <p className="mb-0 mt-3 text-sm leading-relaxed text-charcoal">{t.thanksText(f.euro(view.tip.amountCents), '')}</p>
                <p className="mb-0 mt-2 text-sm text-muted-grey">{t.full}</p>
              </>
            ) : (
              <p className="mb-0 mt-4 text-sm text-muted-grey">{t.refunded(f.euro(view.tip.amountCents))}</p>
            )}
            <div className="mt-7 flex justify-center">
              <Link href={bookingHref} className="button">
                {t.toBooking}
              </Link>
            </div>
          </>
        )}

        {view.kind === 'pending' && (
          <>
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-50 text-amber-700">
              <Hourglass className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.pendingTitle}</h1>
            <p className="mb-0 mt-3 text-sm text-muted-grey">{t.pendingText}</p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link href={bookingHref} className="button button-quiet">
                {t.toBooking}
              </Link>
            </div>
          </>
        )}

        {(view.kind === 'error' || view.kind === 'missing') && (
          <>
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-50 text-amber-700">
              <CircleAlert className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.errorTitle}</h1>
            <p className="mb-0 mt-3 text-sm text-red-700" role="alert">
              {view.kind === 'missing' ? t.missing : translateApiError(view.error, locale)}
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              {view.kind === 'error' && (
                <button type="button" className="button" onClick={() => setRound((n) => n + 1)}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t.retry}
                </button>
              )}
              <Link href={`${bookingHref}#trinkgeld`} className="button button-quiet">
                {t.toBooking}
              </Link>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
