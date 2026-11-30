'use client';

import { useState } from 'react';
import { toast } from 'sonner';

import { Switch } from '@/componets/ui/switch';
import { api } from '@/lib/api';
import { useLocale } from '@/lib/i18n/client';
import { useApi } from '../_components/use-api';

const TEXT = {
  de: {
    title: 'Bewertungen auf der Startseite',
    on: 'Echte Kundenbewertungen werden angezeigt',
    off: 'Beispielbewertungen werden angezeigt',
    hint: (n: number) => `Veröffentlichte echte Bewertungen: ${n}. Schalten Sie um, sobald genug echte Bewertungen vorliegen.`,
    trustpilot: 'Eingeschaltet (echte Bewertungen) erscheint zusätzlich die Trustpilot-Bewertung unten auf jeder Seite, und Kunden werden nach der Reinigung zu Trustpilot eingeladen. Ausgeschaltet: kein Trustpilot.',
    saved: 'Gespeichert – die Startseite ist aktualisiert.',
    error: 'Speichern fehlgeschlagen.',
  },
  en: {
    title: 'Reviews on the homepage',
    on: 'Real customer reviews are shown',
    off: 'Sample reviews are shown',
    hint: (n: number) => `Published real reviews: ${n}. Switch over once you have enough real reviews.`,
    trustpilot: 'On (real reviews): the Trustpilot rating also appears at the bottom of every page, and customers are invited to Trustpilot after the cleaning. Off: no Trustpilot.',
    saved: 'Saved – the homepage is updated.',
    error: 'Saving failed.',
  },
  pl: {
    title: 'Opinie na stronie głównej',
    on: 'Wyświetlane są prawdziwe opinie klientów',
    off: 'Wyświetlane są przykładowe opinie',
    hint: (n: number) => `Opublikowane prawdziwe opinie: ${n}. Przełącz, gdy będzie ich wystarczająco dużo.`,
    trustpilot: 'Włączone (prawdziwe opinie): na dole każdej strony pojawia się też ocena Trustpilot, a klienci po sprzątaniu dostają zaproszenie do Trustpilot. Wyłączone: bez Trustpilot.',
    saved: 'Zapisano – strona główna została zaktualizowana.',
    error: 'Zapis nie powiódł się.',
  },
} as const;

export function HomeReviewsToggle() {
  const { locale } = useLocale();
  const t = TEXT[(locale as keyof typeof TEXT) ?? 'de'] ?? TEXT.de;
  const { data, setData } = useApi<{ mode: 'showcase' | 'real'; realCount: number }>('/admin/home-reviews');
  const [saving, setSaving] = useState(false);
  if (!data) return null;
  const real = data.mode === 'real';

  const change = async (next: boolean) => {
    setSaving(true);
    try {
      const res = await api.put<{ mode: 'showcase' | 'real' }>('/admin/home-reviews', { mode: next ? 'real' : 'showcase' });
      setData({ ...data, mode: res.mode });
      toast.success(t.saved);
    } catch {
      toast.error(t.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mb-6 flex items-start justify-between gap-6 rounded-2xl border border-border bg-white p-5">
      <div>
        <h2 className="m-0 text-base font-bold text-pine-dark">{t.title}</h2>
        <p className="m-0 mt-1 text-sm font-medium text-charcoal">{real ? t.on : t.off}</p>
        <p className="m-0 mt-1 text-xs text-muted-grey">{t.hint(data.realCount)}</p>
        <p className="m-0 mt-1 text-xs text-muted-grey">{t.trustpilot}</p>
      </div>
      <Switch checked={real} onCheckedChange={change} disabled={saving} aria-label={t.title} />
    </section>
  );
}
