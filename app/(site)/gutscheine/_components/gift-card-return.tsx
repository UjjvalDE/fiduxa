'use client';

// Success page after paying a gift card: /gutscheine/bezahlt?card=<id>&provider=mollie
// The Mollie return page (/zahlung/mollie) has already settled the payment, so
// this page only loads GET /gift-cards/:id and shows the card (polling briefly
// while it is still being processed). Cancelled → purchase expired (not charged).
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CircleCheck, Copy, Gift, LoaderCircle, RefreshCw, TimerOff } from 'lucide-react';

import { ApiError, api } from '@/lib/api';
import { useLocale, useMessages } from '@/lib/i18n/client';
import type { CustomerGiftCard } from '@/lib/types';
import { useErrorText } from '@/app/admin/_components/use-api';
import { formatBerlinDate } from '../../_shared/promotions';
import messages from '../_messages';
import { GiftCardVisual } from './gift-card-visual';

const OBJECT_ID = /^[a-f\d]{24}$/i;
const POLL_MS = 2000;
const POLL_MAX = 30; // ≈ 1 minute

type View =
  | { kind: 'confirming' }
  | { kind: 'waiting'; slow: boolean }
  | { kind: 'success'; card: CustomerGiftCard }
  | { kind: 'error'; error: unknown }
  | { kind: 'expired' }
  | { kind: 'missing' };

const isPaid = (card: CustomerGiftCard) => ['active', 'redeemed', 'expired'].includes(card.status);

export function GiftCardReturn() {
  const t = useMessages(messages).paid;
  const { locale } = useLocale();
  const errorText = useErrorText();
  const params = useSearchParams();
  const cardId = params?.get('card') ?? '';
  const valid = OBJECT_ID.test(cardId);

  const [view, setView] = useState<View>(valid ? { kind: 'confirming' } : { kind: 'missing' });
  const [retrying, setRetrying] = useState(false);
  const [copied, setCopied] = useState(false);
  // Strict mode runs effects twice in development – start polling only once
  const started = useRef(false);
  // Polling stops when the page is left (survives the strict-mode remount)
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!valid || started.current) return;
    started.current = true;
    const path = `/gift-cards/${encodeURIComponent(cardId)}`;

    // Paid cards are active right away; a payment still processing at Mollie is polled for a while
    let attempts = 0;
    const poll = async () => {
      if (!mounted.current) return;
      attempts += 1;
      try {
        const { giftCard } = await api.get<{ giftCard: CustomerGiftCard }>(path);
        if (isPaid(giftCard)) {
          setView({ kind: 'success', card: giftCard });
          return;
        }
        if (giftCard.status === 'cancelled') {
          setView({ kind: 'expired' });
          return;
        }
      } catch (error) {
        if (error instanceof ApiError && !error.transient) {
          setView({ kind: 'error', error });
          return;
        }
      }
      setView({ kind: 'waiting', slow: attempts >= POLL_MAX });
      if (attempts < POLL_MAX && mounted.current) window.setTimeout(poll, POLL_MS);
    };
    void poll();
    // Runs once per mount (guarded) – the URL does not change on this page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retry = useCallback(async () => {
    setRetrying(true);
    try {
      const res = await api.post<{ checkoutUrl: string }>(`/gift-cards/${encodeURIComponent(cardId)}/pay`, { method: 'mollie' });
      window.location.assign(res.checkoutUrl);
    } catch (error) {
      setRetrying(false);
      if (error instanceof ApiError && error.status === 409) setView({ kind: 'expired' });
      else setView({ kind: 'error', error });
    }
  }, [cardId]);

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable – the code is visible and selectable */
    }
  };

  return (
    <section className="bg-cream py-12 sm:py-16">
      <div className="shell">
        <div className="mx-auto max-w-2xl" aria-live="polite">
          {(view.kind === 'confirming' || view.kind === 'waiting') && (
            <div className="rounded-2xl border border-border bg-white p-6 text-center sm:p-10" role="status">
              <LoaderCircle className="mx-auto h-10 w-10 animate-spin text-pine" aria-hidden="true" />
              <h1 className="!mx-auto !mb-0 !mt-4 !text-2xl !leading-tight">{t.confirming}</h1>
              <p className="mx-auto mb-0 mt-3 max-w-md text-sm leading-relaxed text-muted-grey">
                {view.kind === 'waiting' && view.slow ? t.stillWaiting : t.waiting}
              </p>
              {view.kind === 'waiting' && view.slow && (
                <Link href="/konto/gutscheine" className="button button-quiet mt-6">
                  {t.toAccount}
                </Link>
              )}
            </div>
          )}

          {view.kind === 'success' && (
            <div className="grid gap-6">
              <div className="rounded-2xl border border-border bg-white p-6 text-center sm:p-8">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-mint text-pine">
                  <CircleCheck className="h-7 w-7" aria-hidden="true" />
                </span>
                <h1 className="!mx-auto !mb-0 !mt-4 !text-2xl !leading-tight sm:!text-3xl">{t.successTitle}</h1>
                <p className="mx-auto mb-0 mt-3 max-w-md text-[15px] leading-relaxed text-muted-grey">
                  {view.card.deliverAt && view.card.deliveryStatus !== 'sent' && new Date(view.card.deliverAt) > new Date()
                    ? t.scheduled(view.card.recipientEmail, formatBerlinDate(view.card.deliverAt, locale, true))
                    : t.sentNow(view.card.recipientEmail)}
                </p>
              </div>
              <GiftCardVisual
                design={view.card.design}
                amountCents={view.card.amountCents}
                recipientName={view.card.recipientName}
                senderName={view.card.senderName}
                message={view.card.message}
                code={view.card.code}
                validUntil={view.card.expiresAt ? t.validUntil(formatBerlinDate(view.card.expiresAt, locale)) : null}
              />
              {view.card.code && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-white p-5">
                  <div>
                    <p className="m-0 text-xs font-bold uppercase tracking-wider text-muted-grey">{t.code}</p>
                    <p className="m-0 select-all font-mono text-lg font-bold tracking-wider text-pine-dark">{view.card.code}</p>
                  </div>
                  <button type="button" onClick={() => copy(view.card.code!)} className="button button-quiet min-h-[44px]">
                    <Copy className="h-4 w-4" aria-hidden="true" /> {copied ? t.copied : t.copy}
                  </button>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-3">
                <Link href="/konto/gutscheine" className="button">
                  <Gift className="h-4 w-4" aria-hidden="true" /> {t.toAccount}
                </Link>
                <Link href="/gutscheine" className="button button-quiet">
                  {t.another}
                </Link>
              </div>
            </div>
          )}

          {view.kind === 'expired' && (
            <div className="rounded-2xl border border-border bg-white p-6 text-center sm:p-10">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-cream text-muted-grey">
                <TimerOff className="h-7 w-7" aria-hidden="true" />
              </span>
              <h1 className="!mx-auto !mb-0 !mt-4 !text-2xl !leading-tight">{t.expiredTitle}</h1>
              <p className="mx-auto mb-0 mt-3 max-w-md text-sm leading-relaxed text-muted-grey" role="alert">
                {t.expiredText}
              </p>
              <Link href="/gutscheine" className="button mt-7">
                <Gift className="h-4 w-4" aria-hidden="true" /> {t.another}
              </Link>
            </div>
          )}

          {(view.kind === 'error' || view.kind === 'missing') && (
            <div className="rounded-2xl border border-border bg-white p-6 text-center sm:p-10">
              <h1 className="!mx-auto !m-0 !text-2xl !leading-tight">{t.errorTitle}</h1>
              <p className="mx-auto mb-0 mt-3 max-w-md text-sm text-red-700" role="alert">
                {view.kind === 'missing' ? t.missing : errorText(view.error)}
              </p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                {view.kind === 'error' && OBJECT_ID.test(cardId) && (
                  <button type="button" onClick={retry} disabled={retrying} className="button">
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> {t.retry}
                  </button>
                )}
                <Link href="/konto/gutscheine" className="button button-quiet">
                  {t.toAccount}
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
