'use client';

// Payment method choice (Mollie hosted checkout · cash after the cleaning),
// used by the booking checkout (/buchung, `bookingMethods` incl. cash), the
// payment page (/zahlung/[id], online `methods` only) and the gift card shop.
// Which payment options Mollie shows is configured in the Mollie dashboard –
// we never list them here.
//
//   const config = usePaymentConfig();
//   <PaymentMethodPicker methods={config.bookingMethods} value={method} onChange={setMethod} />
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, Check, LoaderCircle, ShieldCheck } from 'lucide-react';

import { api } from '@/lib/api';
import { translateApiError } from '@/lib/i18n/api-errors';
import { defineMessages } from '@/lib/i18n/config';
import { useLocale, useMessages } from '@/lib/i18n/client';
import type { PaymentMethod } from '@/lib/types';
import { cn } from '@/lib/utils';

const messages = defineMessages({
  de: {
    legend: 'Wie möchtest du bezahlen?',
    single: 'Zahlungsart',
    loading: 'Zahlungsarten werden geladen…',
    mollie: {
      title: 'Online bezahlen',
      provider: 'über Mollie',
      text: 'Du bezahlst online über Mollie: Du wirst zur sicheren Bezahlseite weitergeleitet und kommst danach automatisch zurück.',
    },
    cash: {
      title: 'Bar bei der Reinigung',
      provider: 'Keine Vorauszahlung',
      text: 'Bezahle bequem nach der Reinigung bar bei deiner Reinigungskraft. Bitte halte den Betrag passend bereit.',
    },
    secure: {
      mollie: 'Sichere Zahlung online über Mollie – deine Zahlungsdaten sehen wir nie.',
      cash: 'Keine Vorauszahlung – du bezahlst erst nach der Reinigung.',
    } as Record<PaymentMethod, string>,
    payWith: {
      mollie: (total: string | null) => (total ? `Jetzt bezahlen · ${total}` : 'Jetzt bezahlen'),
      cash: (total: string | null) => (total ? `Verbindlich buchen – bar bezahlen · ${total}` : 'Verbindlich buchen – bar bezahlen'),
    },
    redirecting: {
      mollie: 'Weiterleitung zu Mollie…',
      cash: 'Termin wird gebucht…',
    } as Record<PaymentMethod, string>,
  },
  en: {
    legend: 'How would you like to pay?',
    single: 'Payment method',
    loading: 'Loading payment methods…',
    mollie: {
      title: 'Pay online',
      provider: 'via Mollie',
      text: 'You pay online via Mollie: you are redirected to the secure payment page and brought back automatically.',
    },
    cash: {
      title: 'Cash at the cleaning',
      provider: 'No prepayment',
      text: 'Simply pay your cleaner in cash after the cleaning. Please have the exact amount ready.',
    },
    secure: {
      mollie: 'Secure online payment via Mollie – we never see your payment details.',
      cash: 'No prepayment – you only pay after the cleaning.',
    },
    payWith: {
      mollie: (total) => (total ? `Pay now · ${total}` : 'Pay now'),
      cash: (total) => (total ? `Book now – pay in cash · ${total}` : 'Book now – pay in cash'),
    },
    redirecting: {
      mollie: 'Redirecting to Mollie…',
      cash: 'Booking your appointment…',
    },
  },
  pl: {
    legend: 'Jak chcesz zapłacić?',
    single: 'Metoda płatności',
    loading: 'Ładowanie metod płatności…',
    mollie: {
      title: 'Płatność online',
      provider: 'przez Mollie',
      text: 'Płacisz online przez Mollie: zostaniesz przekierowany na bezpieczną stronę płatności, a potem automatycznie wrócisz.',
    },
    cash: {
      title: 'Gotówka przy sprzątaniu',
      provider: 'Bez przedpłaty',
      text: 'Zapłać wygodnie gotówką osobie sprzątającej po sprzątaniu. Przygotuj proszę odliczoną kwotę.',
    },
    secure: {
      mollie: 'Bezpieczna płatność online przez Mollie – nigdy nie widzimy Twoich danych płatności.',
      cash: 'Bez przedpłaty – płacisz dopiero po sprzątaniu.',
    },
    payWith: {
      mollie: (total) => (total ? `Zapłać teraz · ${total}` : 'Zapłać teraz'),
      cash: (total) => (total ? `Rezerwuję wiążąco – płacę gotówką · ${total}` : 'Rezerwuję wiążąco – płacę gotówką'),
    },
    redirecting: {
      mollie: 'Przekierowanie do Mollie…',
      cash: 'Rezerwujemy termin…',
    },
  },
});

export const paymentMethodMessages = messages;

const ONLINE: PaymentMethod[] = ['mollie'];
const ALL: PaymentMethod[] = ['mollie', 'cash'];

/** Online methods redirect to Mollie; cash is settled with the cleaner */
export const isOnlineMethod = (method: PaymentMethod | null | undefined) => method === 'mollie';

/** Keep only methods this frontend can offer (old servers may still list legacy providers) */
export const onlineMethods = (methods: readonly string[] | null | undefined): PaymentMethod[] =>
  (methods ?? []).filter((m): m is PaymentMethod => ONLINE.includes(m as PaymentMethod));

interface PaymentConfigResponse {
  onlinePaymentAvailable: boolean;
  methods?: string[];
  bookingMethods?: string[];
  cashEnabled?: boolean;
}

export interface PaymentConfigState {
  /** Online methods (redirect) – null while loading (or after an error) */
  methods: PaymentMethod[] | null;
  /** Everything selectable at checkout, incl. `cash` – null while loading */
  bookingMethods: PaymentMethod[] | null;
  cashEnabled: boolean;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** GET /payments/config → methods the customer can choose */
export function usePaymentConfig(): PaymentConfigState {
  const { locale } = useLocale();
  const [data, setData] = useState<PaymentConfigResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .get<PaymentConfigResponse>('/payments/config')
      .then((res) => active && setData(res))
      .catch((err: unknown) => active && setError(err ?? new Error('unknown')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  // Stable arrays (only change with the response) – safe as effect dependencies
  const { methods, bookingMethods, cashEnabled } = useMemo(() => {
    if (!data) return { methods: null, bookingMethods: null, cashEnabled: false };
    const online = data.methods ? onlineMethods(data.methods) : data.onlinePaymentAvailable ? ONLINE : [];
    const cash = Boolean(data.cashEnabled ?? data.bookingMethods?.includes('cash'));
    const all = (data.bookingMethods ?? [...online, ...(cash ? ['cash'] : [])]).filter((m): m is PaymentMethod => ALL.includes(m as PaymentMethod));
    return { methods: online, bookingMethods: all, cashEnabled: cash };
  }, [data]);
  return { methods, bookingMethods, cashEnabled, loading, error: error == null ? null : translateApiError(error, locale), reload };
}

/** Radio cards for the available payment methods */
export function PaymentMethodPicker({
  methods,
  value,
  onChange,
  name = 'payment-method',
  error,
  errorId,
  disabled,
}: {
  methods: PaymentMethod[];
  value: PaymentMethod | null;
  onChange: (method: PaymentMethod) => void;
  name?: string;
  error?: string;
  errorId?: string;
  disabled?: boolean;
}) {
  const t = useMessages(messages);
  // Only one method offered: no picker, just a clear, preselected summary –
  // the pay button below starts the payment.
  if (methods.length === 1) {
    const only = methods[0];
    const Icon = only === 'cash' ? Banknote : ShieldCheck;
    return (
      <div className="m-0" aria-describedby={error && errorId ? errorId : undefined}>
        <p className="mb-3 mt-0 text-sm font-bold text-pine-dark">{t.single}</p>
        <div className="flex items-center gap-3 rounded-[14px] border-2 border-pine bg-mint p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-cream text-pine" aria-hidden="true">
            <Icon className="h-5 w-5" />
          </span>
          <span className="grid min-w-0">
            <span className="text-[15px] font-bold leading-tight text-pine-dark">
              {t[only].title} <span className="font-semibold text-muted-grey">· {t[only].provider}</span>
            </span>
            <span className="text-xs leading-relaxed text-muted-grey">{t[only].text}</span>
          </span>
        </div>
      </div>
    );
  }
  return (
    <fieldset
      className="m-0 min-w-0 border-0 p-0"
      aria-invalid={error ? true : undefined}
      aria-describedby={error && errorId ? errorId : undefined}
      disabled={disabled}
    >
      <legend className="mb-3 p-0 text-sm font-bold text-pine-dark">{t.legend}</legend>
      <div className={cn('grid gap-3', methods.length > 1 && 'sm:grid-cols-2')}>
        {methods.map((method, index) => {
          const checked = value === method;
          const text = t[method];
          const Icon = method === 'cash' ? Banknote : ShieldCheck;
          return (
            <label
              key={method}
              className={cn('relative block h-full cursor-pointer', methods.length % 2 === 1 && methods.length > 1 && index === methods.length - 1 && 'sm:col-span-2')}
            >
              <input
                type="radio"
                name={name}
                value={method}
                checked={checked}
                onChange={() => onChange(method)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  'flex h-full flex-col gap-2 rounded-[14px] border-2 bg-white p-4 text-left transition-colors',
                  'peer-focus-visible:ring-2 peer-focus-visible:ring-pine peer-focus-visible:ring-offset-2',
                  checked ? 'border-pine bg-mint' : 'border-border hover:border-sage'
                )}
              >
                <span className="flex items-center gap-3 pr-8">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-cream text-pine" aria-hidden="true">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="grid min-w-0">
                    <span className="text-[15px] font-bold leading-tight text-pine-dark">{text.title}</span>
                    <span className="text-xs text-muted-grey">{text.provider}</span>
                  </span>
                </span>
                <span className="text-xs leading-relaxed text-muted-grey">{text.text}</span>
              </span>
              {checked && (
                <span
                  className="pointer-events-none absolute right-3 top-3 grid h-6 w-6 place-items-center rounded-full bg-pine text-white"
                  aria-hidden="true"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function PaymentMethodsLoading() {
  const t = useMessages(messages);
  return (
    <p className="m-0 flex items-center gap-2 text-sm text-muted-grey" role="status">
      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> {t.loading}
    </p>
  );
}
