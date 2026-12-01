'use client';

// Return page after Mollie's hosted checkout – one page for every purpose
// (booking, gift card, tip, price adjustment). The redirect itself is NOT proof
// of payment: POST /payments/mollie/return re-reads the payment from Mollie and
// settles it once (repeating only re-checks). Mollie's webhook can lag, so
// "open"/"pending" is polled for ~30 s before we show "still processing".
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarPlus, CircleAlert, Clock, LoaderCircle, RefreshCw, TimerOff } from 'lucide-react';

import { ApiError, api } from '@/lib/api';
import { useLocale, useMessages } from '@/lib/i18n/client';
import { translateApiError } from '@/lib/i18n/api-errors';
import { useOnRecovered } from '@/componets/resilience/network-status';
import messages from '../_messages';

type MollieStatus = 'paid' | 'pending' | 'open' | 'failed' | 'canceled' | 'expired';
type Purpose = 'booking' | 'gift_card' | 'tip' | 'adjustment';

interface MollieReturnResponse {
  success: boolean;
  status: MollieStatus;
  purpose: Purpose;
  bookingId?: string;
  giftCardId?: string;
  next: string;
}

type View =
  | { kind: 'checking'; connection: boolean }
  | { kind: 'pending' }
  | { kind: 'failed'; result: MollieReturnResponse }
  | { kind: 'expired'; error: unknown }
  | { kind: 'error'; error: unknown }
  | { kind: 'missing' };

const OBJECT_ID = /^[a-f\d]{24}$/i;
const POLL_INTERVAL_MS = 2_000;
const MAX_POLLS = 15; // ≈ 30 s
// After a dropped connection: re-check with a growing delay
const RECONNECT_DELAYS_MS = [3_000, 5_000, 8_000, 12_000, 20_000, 30_000];
const MAX_RECONNECTS = 20;

/** Only same-site paths – never follow an absolute or protocol-relative URL */
const safePath = (path: string | undefined | null) => (path && path.startsWith('/') && !path.startsWith('//') ? path : null);

/** Where "try again" leads for a payment that was not completed */
function retryHref(result: MollieReturnResponse): string {
  const booking = result.bookingId && OBJECT_ID.test(result.bookingId) ? encodeURIComponent(result.bookingId) : null;
  switch (result.purpose) {
    case 'booking':
      return booking ? `/zahlung/${booking}` : '/konto';
    case 'gift_card':
      return '/konto/gutscheine';
    case 'tip':
      return booking ? `/konto/buchungen/${booking}#trinkgeld` : '/konto';
    case 'adjustment':
      return booking ? `/konto/buchungen/${booking}` : '/konto';
    default:
      return '/konto';
  }
}

export function MollieReturn() {
  const t = useMessages(messages);
  const { locale } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const paymentId = searchParams?.get('payment') ?? '';
  const valid = OBJECT_ID.test(paymentId);

  const [view, setView] = useState<View>(valid ? { kind: 'checking', connection: false } : { kind: 'missing' });
  // Strict mode runs effects twice in development – start only once
  const started = useRef(false);
  const inFlight = useRef(false);
  const polls = useRef(0);
  const reconnects = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const check = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (timer.current) clearTimeout(timer.current);
    api
      .post<MollieReturnResponse>('/payments/mollie/return', { paymentId }, { idempotent: true, retries: 2, timeoutMs: 30_000 })
      .then((result) => {
        reconnects.current = 0;
        if (result.status === 'paid') {
          router.replace(safePath(result.next) ?? '/konto');
          return;
        }
        if (result.status === 'open' || result.status === 'pending') {
          polls.current += 1;
          if (polls.current >= MAX_POLLS) {
            setView({ kind: 'pending' });
            return;
          }
          setView({ kind: 'checking', connection: false });
          timer.current = setTimeout(check, POLL_INTERVAL_MS);
          return;
        }
        setView({ kind: 'failed', result });
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.transient && reconnects.current < MAX_RECONNECTS) {
          // Connection / server problem or Mollie unreachable (502): the outcome is unknown, not failed – keep checking
          setView({ kind: 'checking', connection: true });
          const delay = RECONNECT_DELAYS_MS[Math.min(reconnects.current, RECONNECT_DELAYS_MS.length - 1)];
          reconnects.current += 1;
          timer.current = setTimeout(check, delay);
          return;
        }
        const status = error instanceof ApiError ? error.status : 0;
        setView(status === 409 ? { kind: 'expired', error } : { kind: 'error', error });
      })
      .finally(() => {
        inFlight.current = false;
      });
  }, [paymentId, router]);

  useEffect(() => {
    if (!valid || started.current) return;
    started.current = true;
    check();
  }, [valid, check]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  // Connection back → check right away instead of waiting for the next tick
  useOnRecovered(() => {
    if (view.kind === 'checking' && view.connection) check();
  });

  const checkAgain = () => {
    polls.current = 0;
    reconnects.current = 0;
    setView({ kind: 'checking', connection: false });
    check();
  };

  const accountLink = (
    <Link href="/konto" className="button button-quiet">
      {t.mollie.toAccount}
    </Link>
  );

  return (
    <div className="shell py-12 lg:py-16">
      <div className="mx-auto max-w-xl">
        <section className="rounded-2xl border border-border bg-white p-6 text-center sm:p-8" aria-live="polite">
          {view.kind === 'checking' && (
            <div role="status">
              <LoaderCircle className="mx-auto h-10 w-10 animate-spin text-pine" aria-hidden="true" />
              <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.mollie.checkingTitle}</h1>
              <p className="mb-0 mt-3 text-sm text-muted-grey">{view.connection ? t.mollie.connectionText : t.mollie.checkingText}</p>
              {view.connection && (
                <button type="button" className="button button-quiet mt-6" onClick={checkAgain}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t.mollie.checkNow}
                </button>
              )}
            </div>
          )}

          {view.kind === 'pending' && (
            <>
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-50 text-amber-700">
                <Clock className="h-8 w-8" aria-hidden="true" />
              </span>
              <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.mollie.pendingTitle}</h1>
              <p className="mb-0 mt-3 text-sm leading-relaxed text-muted-grey">{t.mollie.pendingText}</p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <Link href="/konto" className="button">
                  {t.mollie.toAccount}
                </Link>
                <button type="button" className="button button-quiet" onClick={checkAgain}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t.mollie.checkNow}
                </button>
              </div>
            </>
          )}

          {view.kind === 'failed' && (
            <>
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-50 text-amber-700">
                <CircleAlert className="h-8 w-8" aria-hidden="true" />
              </span>
              <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.mollie.failedTitle}</h1>
              <p className="mb-0 mt-3 text-sm leading-relaxed text-muted-grey" role="alert">
                {t.mollie.failedText}
              </p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <Link href={retryHref(view.result)} className="button">
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t.mollie.retry}
                </Link>
                {accountLink}
              </div>
            </>
          )}

          {view.kind === 'expired' && (
            <>
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-cream text-muted-grey">
                <TimerOff className="h-8 w-8" aria-hidden="true" />
              </span>
              <h1 className="mb-0 mt-4 text-2xl font-extrabold text-pine-dark">{t.mollie.expiredTitle}</h1>
              <p className="mb-0 mt-3 text-sm leading-relaxed text-muted-grey" role="alert">
                {translateApiError(view.error, locale) || t.mollie.expiredText}
              </p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                {view.error instanceof ApiError && view.error.code === 'RESERVATION_EXPIRED' && (
                  <Link href="/buchung" className="button">
                    <CalendarPlus className="h-4 w-4" aria-hidden="true" /> {t.mollie.newSlot}
                  </Link>
                )}
                {accountLink}
              </div>
            </>
          )}

          {(view.kind === 'error' || view.kind === 'missing') && (
            <>
              <h1 className="m-0 text-2xl font-extrabold text-pine-dark">{t.mollie.errorTitle}</h1>
              <p className="mb-0 mt-3 text-sm text-red-700" role="alert">
                {view.kind === 'missing' ? t.mollie.missing : translateApiError(view.error, locale)}
              </p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                {view.kind === 'error' && (
                  <button type="button" className="button" onClick={checkAgain}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t.mollie.checkNow}
                  </button>
                )}
                {accountLink}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
