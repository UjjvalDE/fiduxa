'use client';

// "Auszahlungsart": payouts are bank transfers only (owner decision) – to the
// IBAN saved under "Bankverbindung". Nothing to choose here, just the facts.
import { Info, Landmark } from 'lucide-react';

import { useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import portalMessages from '../_portal-messages';

export function PayoutMethodInfo({ hasBank, payoutDayOfMonth }: { hasBank: boolean; payoutDayOfMonth: number }) {
  const t = useMessages(portalMessages).earnings.method;
  return (
    <div className="space-y-4">
      <div className={cn('flex gap-3 rounded-xl border p-3', hasBank ? 'border-pine bg-mint' : 'border-amber-200 bg-amber-50')}>
        <Landmark className={cn('mt-0.5 h-5 w-5 shrink-0', hasBank ? 'text-pine' : 'text-amber-800')} aria-hidden="true" />
        <span>
          <span className="block font-semibold text-pine-dark">{t.bank}</span>
          <span className={cn('block text-sm', hasBank ? 'text-muted-grey' : 'text-amber-900')}>{hasBank ? t.bankHint : t.bankDisabled}</span>
        </span>
      </div>
      <p className="flex items-start gap-2 text-xs text-muted-grey">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {t.explainer(payoutDayOfMonth)}
      </p>
    </div>
  );
}
