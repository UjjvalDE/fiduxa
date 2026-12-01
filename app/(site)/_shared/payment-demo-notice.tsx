'use client';

// Amber notice while online payments run in demo mode (Mollie test mode, no
// real money). `paymentDemo` comes from the public pricing config and is only true
// in production when the owner switched payments to demo.
import { FlaskConical } from 'lucide-react';

import { defineMessages } from '@/lib/i18n/config';
import { useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import { usePricing } from './use-pricing';

const messages = defineMessages({
  de: {
    title: 'Testmodus:',
    text: 'Die Zahlung läuft im Testmodus von Mollie. Es wird kein echtes Geld abgebucht.',
  },
  en: {
    title: 'Test mode:',
    text: 'The payment runs in Mollie’s test mode. No real money will be charged.',
  },
  pl: {
    title: 'Tryb testowy:',
    text: 'Płatność odbywa się w trybie testowym Mollie. Żadne prawdziwe pieniądze nie zostaną pobrane.',
  },
});

export function PaymentDemoNotice({ className }: { className?: string }) {
  const t = useMessages(messages);
  const { pricing } = usePricing();
  if (!pricing?.paymentDemo) return null;
  return (
    <p
      className={cn('m-0 flex items-start gap-2 rounded-[12px] border border-amber-300 bg-amber-50 p-3 text-sm leading-relaxed text-amber-950', className)}
      role="note"
    >
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        <strong>{t.title}</strong> {t.text}
      </span>
    </p>
  );
}
