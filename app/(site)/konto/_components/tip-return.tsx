'use client';

// PayPal return page for a tip: captures the order exactly once (the server
// is idempotent – repeating only re-checks) and shows the confirmation.
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CircleAlert, CircleCheck, Hourglass, LoaderCircle, RefreshCw } from 'lucide-react';

import { ApiError, api } from '@/lib/api';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import { translateApiError } from '@/lib/i18n/api-errors';
import type { CustomerTip } from '@/lib/types';
import messages from './tip-messages';

type View =
  | { kind: 'confirming' }
  | { kind: 'paid'; tip: CustomerTip | null }
  | { kind: 'pending' }
  | { kind: 'error'; error: unknown; retry: boolean }
  | { kind: 'missing' };

const OBJECT_ID = /^[a-f\d]{24}$/i;
const ORDER_ID = /^[A-Z0-9-]{5,64}$/i;

export function TipReturn({ bookingId }: { bookingId: string }) {
  const t = useMessages(messages);
  const f = useFormat();
  const { locale } = useLocale();
  const searchParams = useSearchParams();
  const orderId = searchParams?.get('token') ?? '';
  const valid = OBJECT_ID.test(bookingId) && ORDER_ID.test(orderId);
  const [view, setView] = useState<View>(valid ? { kind: 'confirming' } : { kind: 'missing' });
  // Strict mode runs effects twice in development – never capture twice
  const started = useRef(false);

  const capture = useCallback(() => {
    setView({ kind: 'confirming' });
    api
      .post<{ outcome: string; tip: CustomerTip | null }>(
        `/customer/bookings/${encodeURIComponent(bookingId)}/tip/capture`,
        { orderId },
        { idempotent: true, retries: 2, timeoutMs: 45_000 }
      )
      .then((res) => setView(res.outcome === 'pending' ? { kind: 'pending' } : { kind: 'paid', tip: res.tip }))
      .catch((error: unknown) => setView({ kind: 'error', error, retry: error instanceof ApiError && (error.transient || error.status >= 500) }));
  }, [bookingId, orderId]);

  useEffect(() => {
    if (!valid || started.current) return;
    started.current = true;
    capture();
  }, [valid, capture]);

  const bookingHref = `/konto/buchungen/${encodeURIComponent(bookingId)}`;

  return (
    <div className="mx-auto max-w-xl">
      <section className="rounded-2xl border border-border bg-white p-6 text-center sm:p-8" aria-live="polite">
        {view.kind === 'confirming' && (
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
            <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.thanksTitle}</h1>
            {view.tip && <p className="mb-0 mt-3 text-sm leading-relaxed text-charcoal">{t.thanksText(f.euro(view.tip.amountCents), '')}</p>}
            <p className="mb-0 mt-2 text-sm text-muted-grey">{t.full}</p>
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
            <div className="mt-7 flex justify-center">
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
              {view.kind === 'error' && view.retry && (
                <button type="button" className="button" onClick={capture}>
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
