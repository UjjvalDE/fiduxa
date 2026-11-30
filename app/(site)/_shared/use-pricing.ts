'use client';

import { createContext, createElement, useContext, useEffect, useState } from 'react';

import { api } from '@/lib/api';
import { useLocale } from '@/lib/i18n/client';
import { translateApiError } from '@/lib/i18n/api-errors';
import type { Formatter } from '@/lib/i18n/format';
import type { Frequency, PublicPricing } from '@/lib/types';

// Shared in-memory promise so several components on one page fetch only once.
let pricingPromise: Promise<PublicPricing> | null = null;

const loadPricing = () => {
  if (!pricingPromise) {
    pricingPromise = api
      .get<{ success: boolean; pricing: PublicPricing }>('/pricing')
      .then((res) => res.pricing)
      .catch((error) => {
        pricingPromise = null; // allow a retry on the next mount
        throw error;
      });
  }
  return pricingPromise;
};

// Server-rendered pages pass the pricing they already loaded (PricingSeed), so the
// first HTML shows real prices instead of "Preise werden geladen…" (search engines,
// link previews, slow devices) – the browser then reuses it without a second request.
const PricingSeedContext = createContext<PublicPricing | null>(null);

export function PricingSeed({ value, children }: { value: PublicPricing | null; children: React.ReactNode }) {
  if (value && !pricingPromise) pricingPromise = Promise.resolve(value);
  return createElement(PricingSeedContext.Provider, { value }, children);
}

export function usePricing() {
  const { locale } = useLocale();
  const seed = useContext(PricingSeedContext);
  const [pricing, setPricing] = useState<PublicPricing | null>(seed);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (seed) return;
    let active = true;
    loadPricing()
      .then((data) => active && setPricing(data))
      .catch((err) => active && setError(translateApiError(err, locale)));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once; the message language is not a reason to refetch
  }, [seed]);

  return { pricing, error, loading: !pricing && !error };
}

/**
 * Frequencies a NEW booking may use: the service's options narrowed by the
 * admin setting "Buchungsarten" (GET /pricing → offeredFrequencies).
 */
export const offeredFrequencies = (serviceFrequencies: Frequency[], pricing: PublicPricing | null | undefined): Frequency[] => {
  const offered = pricing?.offeredFrequencies;
  return offered ? serviceFrequencies.filter((fq) => offered.includes(fq)) : serviceFrequencies;
};

/** false when only one-time cleanings are offered → hide recurring-discount advertising */
export const recurringOffered = (pricing: PublicPricing | null | undefined) => pricing?.bookingTypes !== 'one-time';

/** 0.1 → "10 %" (de) / "10%" (en, pl) */
export const formatPercent = (rate: number, f: Formatter) => f.number(rate, { style: 'percent', maximumFractionDigits: 1 });
