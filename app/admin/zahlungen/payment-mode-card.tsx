'use client';

// Payment mode switch: LIVE (Mollie live key, real money) ↔ DEMO (Mollie test mode, no real money).
// Switching always goes through a confirmation dialog that spells out the
// consequences; the admin shell banner is told to refresh afterwards.
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/componets/ui/alert-dialog';
import { Button } from '@/componets/ui/button';
import { Switch } from '@/componets/ui/switch';
import { api, ApiError } from '@/lib/api';
import { useMessages } from '@/lib/i18n/client';
import type { PaymentMode } from '@/lib/types';
import { cn } from '@/lib/utils';

import { ErrorState } from '../_components/states';
import { useApi } from '../_components/use-api';
import messages from './_mode-messages';

export interface PaymentModeState {
  mode: PaymentMode;
  envMode: PaymentMode;
  keys: { live: boolean; sandbox: boolean };
  openOrders: number;
  sandboxWebhook: boolean;
  demoActive: boolean;
}

/** Window event: the payment mode was switched (admin shell banner refetches) */
export const PAYMENT_MODE_EVENT = 'fiduxa:payment-mode-changed';

export function PaymentModeCard() {
  const t = useMessages(messages);
  const { data, error, reload } = useApi<PaymentModeState>('/admin/payment-mode');
  const [target, setTarget] = useState<PaymentMode | null>(null);
  const [saving, setSaving] = useState(false);

  if (error && !data) {
    return (
      <div className="mb-6">
        <ErrorState message={`${t.loadError} ${error}`} onRetry={reload} />
      </div>
    );
  }
  if (!data) return null;

  const demo = data.mode === 'sandbox';
  const other: PaymentMode = demo ? 'live' : 'sandbox';
  const otherMissing = !data.keys[other];

  const confirm = async () => {
    if (!target) return;
    setSaving(true);
    try {
      const res = await api.put<{ mode: PaymentMode }>('/admin/payment-mode', { mode: target });
      toast.success(res.mode === 'sandbox' ? t.savedDemo : t.savedLive);
      setTarget(null);
      reload();
      window.dispatchEvent(new Event(PAYMENT_MODE_EVENT));
    } catch (err) {
      toast.error(err instanceof ApiError && err.code?.endsWith('KEYS_MISSING') ? t.errKeys : t.error);
    } finally {
      setSaving(false);
    }
  };

  const toDemo = target === 'sandbox';

  return (
    <section
      className={cn(
        'mb-6 flex items-start justify-between gap-6 rounded-2xl border bg-white p-5',
        demo ? 'border-amber-300' : 'border-border'
      )}
      aria-labelledby="payment-mode-title"
    >
      <div className="min-w-0">
        <h2 id="payment-mode-title" className="m-0 text-base font-bold text-pine-dark">
          {t.title}
        </h2>
        <p className="m-0 mt-2">
          <span
            className={cn(
              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide',
              demo ? 'border-amber-300 bg-amber-100 text-amber-900' : 'border-sage bg-mint text-pine'
            )}
          >
            {demo ? t.demo : t.live}
          </span>
        </p>
        <p className="m-0 mt-2 text-sm font-medium text-charcoal">{demo ? t.demoText : t.liveText}</p>
        <p className="m-0 mt-1 text-xs text-muted-grey">{t.scope}</p>
        {demo && !data.keys.live && <p className="m-0 mt-1 text-xs text-muted-grey">{t.noLiveHint}</p>}
        {demo && data.demoActive && !data.sandboxWebhook && <p className="m-0 mt-1 text-xs text-amber-800">{t.noWebhookHint}</p>}
        {data.openOrders > 0 && <p className="m-0 mt-1 text-xs font-medium text-amber-800">{t.openOrders(data.openOrders)}</p>}
        {otherMissing && <p className="m-0 mt-1 text-xs text-amber-800">{t.keysMissing[other]}</p>}
      </div>

      <Switch
        checked={demo}
        onCheckedChange={(next) => setTarget(next ? 'sandbox' : 'live')}
        disabled={saving || otherMissing}
        aria-label={t.switchLabel}
        className="data-[state=checked]:bg-amber-500"
      />

      <AlertDialog open={target !== null} onOpenChange={(open) => !open && !saving && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{toDemo ? t.toDemoTitle : t.toLiveTitle}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                <ul className="m-0 list-disc space-y-1.5 pl-5 text-left">
                  {(toDemo ? t.toDemo : t.toLive).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className="mb-0 mt-3 text-xs">{t.scope}</p>
                {data.openOrders > 0 && <p className="mb-0 mt-2 font-medium text-amber-800">{t.openOrders(data.openOrders)}</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{t.cancel}</AlertDialogCancel>
            <Button
              type="button"
              onClick={confirm}
              disabled={saving}
              className={cn(toDemo && 'bg-amber-600 text-white hover:bg-amber-700')}
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {toDemo ? t.toDemoConfirm : t.toLiveConfirm}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
