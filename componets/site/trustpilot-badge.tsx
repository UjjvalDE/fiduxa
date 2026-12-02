'use client';

// Trustpilot TrustBox in the footer (free "Review Collector" by default; the
// template comes from the server: TRUSTPILOT_TEMPLATE_ID, e.g. Micro Star).
// Shown only when the API says so: real reviews on the homepage AND a
// Trustpilot company id configured (GET /home/trust → trustpilot).
import { useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { useLocale } from '@/lib/i18n/client';
import type { HomeTrust } from '@/lib/types';

const SCRIPT = 'https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js';
const TEMPLATE_REVIEW_COLLECTOR = '56278e9abfbbba0bdcd568bc';
const LOCALES: Record<string, string> = { de: 'de-DE', en: 'en-GB', pl: 'pl-PL' };

type TrustpilotGlobal = { loadFromElement: (el: HTMLElement, force?: boolean) => void };

const loadScript = () =>
  new Promise<void>((resolve, reject) => {
    if ((window as unknown as { Trustpilot?: TrustpilotGlobal }).Trustpilot) return resolve();
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
    const el = existing ?? Object.assign(document.createElement('script'), { src: SCRIPT, async: true });
    el.addEventListener('load', () => resolve(), { once: true });
    el.addEventListener('error', () => reject(new Error('trustpilot')), { once: true });
    if (!existing) document.head.appendChild(el);
  });

export function TrustpilotBadge() {
  const { locale } = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const [config, setConfig] = useState<HomeTrust['trustpilot']>(null);

  useEffect(() => {
    let active = true;
    api
      .get<HomeTrust>('/home/trust')
      .then((res) => active && setConfig(res.trustpilot ?? null))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!config || !ref.current) return;
    const el = ref.current;
    loadScript()
      .then(() => (window as unknown as { Trustpilot?: TrustpilotGlobal }).Trustpilot?.loadFromElement(el, true))
      .catch(() => {});
  }, [config, locale]);

  if (!config) return null;
  return (
    <div
      ref={ref}
      className="trustpilot-widget w-full max-w-[320px]"
      style={{ minHeight: config.height ?? 52 }}
      data-locale={LOCALES[locale] ?? 'de-DE'}
      data-template-id={config.templateId ?? TEMPLATE_REVIEW_COLLECTOR}
      data-businessunit-id={config.businessUnitId}
      data-style-height={`${config.height ?? 52}px`}
      data-style-width="100%"
      data-theme="dark"
    >
      {/* Fallback link (shown until/unless the widget script loads) */}
      <a href={config.profileUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-white/70 underline">
        Trustpilot
      </a>
    </div>
  );
}
