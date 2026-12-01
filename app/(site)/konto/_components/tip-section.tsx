'use client';

// Optional tip for the cleaner of a completed booking (#trinkgeld).
// 5 / 10 / 15 € or an own amount → separate Mollie payment → /zahlung/mollie
// → /konto/buchungen/[id]/trinkgeld shows the result. 100 % goes to the cleaner.
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, HandHeart, Info, LoaderCircle } from 'lucide-react';

import { api } from '@/lib/api';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import { translateApiError } from '@/lib/i18n/api-errors';
import type { CustomerTip, TipOptions } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ErrorBox, FieldError, inputClass } from '../../buchung/_components/form-field';
import messages from './tip-messages';

/** "12,50" / "12.5" / "12" → cents, NaN when not a valid euro amount */
const parseEuro = (value: string) => {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  return /^\d{1,4}(\.\d{1,2})?$/.test(normalized) ? Math.round(Number(normalized) * 100) : NaN;
};

export function TipSection({
  bookingId,
  cleanerName,
  tip,
  canTip,
  options,
}: {
  bookingId: string;
  cleanerName: string;
  tip: CustomerTip | null;
  canTip: boolean;
  options: TipOptions | null;
}) {
  const t = useMessages(messages);
  const f = useFormat();
  const { locale } = useLocale();
  const [preset, setPreset] = useState<number | 'own' | null>(null);
  const [own, setOwn] = useState('');
  const [ownError, setOwnError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // Back from Mollie without paying (?trinkgeld=abgebrochen)
  const [cancelled, setCancelled] = useState(false);
  useEffect(() => {
    setCancelled(new URLSearchParams(window.location.search).get('trinkgeld') === 'abgebrochen');
  }, []);

  if (tip && tip.status !== 'pending_payment') {
    return (
      <section id="trinkgeld" aria-labelledby="tip-title" className="scroll-mt-28 rounded-2xl border border-border bg-white p-5 sm:p-6">
        <h2 id="tip-title" className="m-0 flex items-center gap-2 text-lg font-bold tracking-tight text-pine-dark">
          <HandHeart className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
        </h2>
        {tip.status === 'paid' ? (
          <div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-sage bg-mint p-4 text-sm text-pine-dark">
            <CircleCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="m-0 font-bold">{t.thanksTitle}</p>
              <p className="m-0 mt-1">{t.thanksText(f.euro(tip.amountCents), cleanerName)}</p>
              {tip.paidAt && <p className="m-0 mt-1 text-xs text-muted-grey">{f.dateTime(tip.paidAt)}</p>}
            </div>
          </div>
        ) : (
          <p className="mb-0 mt-3 text-sm text-muted-grey">{t.refunded(f.euro(tip.amountCents))}</p>
        )}
      </section>
    );
  }

  if (!canTip || !options?.enabled) return null;

  const min = f.euro(options.minCents);
  const max = f.euro(options.maxCents);
  const ownCents = parseEuro(own);
  const amountCents = preset === 'own' ? (Number.isFinite(ownCents) ? ownCents : null) : preset;
  const validAmount = amountCents != null && amountCents >= options.minCents && amountCents <= options.maxCents;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    if (preset == null) {
      setError(t.choose);
      return;
    }
    if (!validAmount || amountCents == null) {
      setOwnError(t.invalid(min, max));
      document.getElementById('tip-own')?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ checkoutUrl: string }>(`/customer/bookings/${encodeURIComponent(bookingId)}/tip`, { amountCents });
      window.location.assign(res.checkoutUrl);
    } catch (e) {
      setError(translateApiError(e, locale));
      busyRef.current = false;
      setBusy(false);
    }
  };

  const choice = (value: number | 'own', label: string) => {
    const active = preset === value;
    return (
      <button
        key={String(value)}
        type="button"
        aria-pressed={active}
        onClick={() => {
          setPreset(value);
          setError(null);
          setOwnError(null);
          if (value === 'own') window.requestAnimationFrame(() => document.getElementById('tip-own')?.focus());
        }}
        className={cn(
          'min-h-[44px] rounded-full border px-5 text-sm font-bold tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine',
          active ? 'border-pine bg-pine text-white' : 'border-border bg-white text-pine-dark hover:border-sage hover:bg-mint'
        )}
      >
        {label}
      </button>
    );
  };

  return (
    <section id="trinkgeld" aria-labelledby="tip-title" className="scroll-mt-28 rounded-2xl border border-border bg-white p-5 sm:p-6">
      <h2 id="tip-title" className="m-0 flex items-center gap-2 text-lg font-bold tracking-tight text-pine-dark">
        <HandHeart className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      <p className="mb-0 mt-2 text-sm leading-relaxed text-muted-grey">{t.intro(cleanerName)}</p>
      <p className="mb-0 mt-1 text-sm font-semibold text-pine-dark">{t.full}</p>

      {cancelled && (
        <p role="status" className="mb-0 mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {t.cancelled}
        </p>
      )}

      <form onSubmit={submit} noValidate className="mt-4 grid gap-4">
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="mb-2 p-0 text-sm font-semibold text-charcoal">{t.amountLegend}</legend>
          <div className="flex flex-wrap gap-2">
            {options.presetAmountsCents.map((cents) => choice(cents, f.euro(cents)))}
            {choice('own', t.own)}
          </div>
        </fieldset>

        {preset === 'own' && (
          <div className="grid gap-1.5">
            <label htmlFor="tip-own" className="text-sm font-semibold text-charcoal">
              {t.ownLabel}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="tip-own"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={own}
                onChange={(e) => {
                  setOwn(e.target.value);
                  setOwnError(null);
                }}
                aria-invalid={ownError ? true : undefined}
                aria-describedby={ownError ? 'tip-own-error tip-own-hint' : 'tip-own-hint'}
                className={cn(inputClass, 'w-32 border px-3 text-right tabular-nums')}
              />
              <span className="text-sm text-muted-grey">€</span>
            </div>
            <p id="tip-own-hint" className="m-0 text-xs text-muted-grey">
              {t.ownHint(min, max)}
            </p>
            {ownError && <FieldError id="tip-own-error">{ownError}</FieldError>}
          </div>
        )}

        {error && <ErrorBox message={error} />}

        <div className="grid gap-2">
          <button type="submit" disabled={busy} className="button w-full justify-center disabled:cursor-wait disabled:opacity-70 sm:w-auto sm:justify-self-start">
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? t.redirecting : validAmount && amountCents != null ? t.pay(f.euro(amountCents)) : t.payNoAmount}
          </button>
          <p className="m-0 text-xs text-muted-grey">{t.paymentNote}</p>
        </div>
      </form>
    </section>
  );
}
