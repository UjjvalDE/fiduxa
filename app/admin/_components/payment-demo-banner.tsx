'use client';

// Slim amber bar on every admin page while payments run with demo money.
// One light request; refreshed on window focus, every 5 minutes and right
// after the mode was switched on Admin → Zahlungen.
import { useEffect } from 'react';
import Link from 'next/link';
import { FlaskConical } from 'lucide-react';

import { useMessages } from '@/lib/i18n/client';

import messages from '../zahlungen/_mode-messages';
import { PAYMENT_MODE_EVENT, type PaymentModeState } from '../zahlungen/payment-mode-card';
import { useApi } from './use-api';

const REFRESH_MS = 5 * 60 * 1000;

export function PaymentDemoBanner() {
  const t = useMessages(messages);
  const { data, reload } = useApi<Pick<PaymentModeState, 'demoActive'>>('/admin/payment-mode');

  useEffect(() => {
    window.addEventListener('focus', reload);
    window.addEventListener(PAYMENT_MODE_EVENT, reload);
    const timer = window.setInterval(reload, REFRESH_MS);
    return () => {
      window.removeEventListener('focus', reload);
      window.removeEventListener(PAYMENT_MODE_EVENT, reload);
      window.clearInterval(timer);
    };
  }, [reload]);

  if (!data?.demoActive) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-950 sm:text-sm"
    >
      <span className="inline-flex items-center gap-1.5">
        <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" /> {t.banner}
      </span>
      <Link href="/admin/zahlungen" className="underline underline-offset-2 hover:text-amber-800">
        {t.bannerLink}
      </Link>
    </div>
  );
}
