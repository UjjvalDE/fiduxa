'use client';

// Amber notice while online payments run in demo mode (PayPal sandbox, test
// money). `paymentDemo` comes from the public pricing config and is only true
// in production when the owner switched payments to demo.
import { FlaskConical } from 'lucide-react';

import { defineMessages } from '@/lib/i18n/config';
import { useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import { usePricing } from './use-pricing';

const messages = defineMessages({
  de: {
    title: 'Testmodus:',
    text: 'Es wird kein echtes Geld abgebucht. Bezahlen ist nur mit einem PayPal-Testkonto (Sandbox) möglich.',
  },
  en: {
    title: 'Test mode:',
    text: 'No real money will be charged. Payment is only possible with a PayPal test account (sandbox).',
  },
  pl: {
    title: 'Tryb testowy:',
    text: 'Żadne prawdziwe pieniądze nie zostaną pobrane. Płatność jest możliwa tylko za pomocą testowego konta PayPal (sandbox).',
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
