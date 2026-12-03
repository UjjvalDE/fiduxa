'use client';

// Admin "Neuigkeiten": everything new on the platform in one list (bookings,
// cancellations, sign-ups, requests, messages, applications, complaints,
// reviews, failed payouts, rewards checks). Opening the page marks the items
// as read for this admin (the menu badge goes back to 0); "Neu" stays visible
// on this visit so nothing is missed.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Banknote,
  Bell,
  Briefcase,
  Building2,
  CalendarPlus,
  CalendarX,
  ChevronRight,
  Mail,
  MessageSquare,
  ShieldAlert,
  Star,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { api } from '@/lib/api';
import { defineMessages } from '@/lib/i18n/config';
import { useFormat, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { EmptyState, ErrorState, ListSkeleton, PageHeader, SectionCard } from '../_components/states';
import { useApi } from '../_components/use-api';
import { UPDATES_SEEN_EVENT } from '../_components/updates-badge';

type Kind =
  | 'booking_new'
  | 'booking_cancelled'
  | 'customer_new'
  | 'cleaner_new'
  | 'business_request'
  | 'contact_message'
  | 'application'
  | 'complaint'
  | 'review'
  | 'review_dispute'
  | 'message'
  | 'payout_failed'
  | 'rewards_flag';

type Item = {
  kind: Kind;
  id: string;
  at: string;
  isNew: boolean;
  href: string;
  title?: string;
  name?: string;
  detail?: string;
  date?: string;
  slot?: string;
  status?: string;
  rating?: number;
  role?: 'consumer' | 'worker';
  amountCents?: number;
};
type Feed = { items: Item[]; newCount: number; newByKind: Partial<Record<Kind, number>>; kinds: Kind[]; seenAt: string | null };

const ICONS: Record<Kind, LucideIcon> = {
  booking_new: CalendarPlus,
  booking_cancelled: CalendarX,
  customer_new: UserPlus,
  cleaner_new: Users,
  business_request: Building2,
  contact_message: Mail,
  application: Briefcase,
  complaint: AlertTriangle,
  review: Star,
  review_dispute: Star,
  message: MessageSquare,
  payout_failed: Banknote,
  rewards_flag: ShieldAlert,
};
// Things that usually need someone to act get a warm accent
const URGENT: Kind[] = ['booking_cancelled', 'complaint', 'review_dispute', 'payout_failed', 'rewards_flag'];

const messages = defineMessages({
  de: {
    title: 'Neuigkeiten',
    description: 'Alles Neue auf einen Blick – Buchungen, Anfragen, Nachrichten, Bewerbungen und mehr.',
    newBadge: 'Neu',
    newSummary: (n: number) => (n === 1 ? '1 neue Meldung seit deinem letzten Besuch' : `${n} neue Meldungen seit deinem letzten Besuch`),
    noneNew: 'Seit deinem letzten Besuch ist nichts Neues passiert.',
    period: 'Zeitraum',
    days: (n: number) => `${n} Tage`,
    all: 'Alle',
    today: 'Heute',
    yesterday: 'Gestern',
    empty: 'In diesem Zeitraum gibt es keine Meldungen.',
    loading: 'Neuigkeiten werden geladen',
    open: 'Öffnen',
    kinds: {
      booking_new: 'Neue Buchungen',
      booking_cancelled: 'Stornierungen',
      customer_new: 'Neue Kundschaft',
      cleaner_new: 'Neue Reinigungskräfte',
      business_request: 'Gewerbeanfragen',
      contact_message: 'Kontaktnachrichten',
      application: 'Bewerbungen',
      complaint: 'Beschwerden',
      review: 'Bewertungen',
      review_dispute: 'Einsprüche',
      message: 'Chat-Nachrichten',
      payout_failed: 'Auszahlungen',
      rewards_flag: 'Rewards-Prüfung',
    } as Record<Kind, string>,
    text: {
      booking_new: (i: Item) => `Neue Buchung ${i.title ?? ''}${i.name ? ` von ${i.name}` : ''}`,
      booking_cancelled: (i: Item) => `Buchung ${i.title ?? ''} storniert${i.name ? ` (${i.name})` : ''}`,
      customer_new: (i: Item) => `Neues Kundenkonto: ${i.name ?? ''}`,
      cleaner_new: (i: Item) => `Neue Reinigungskraft registriert: ${i.name ?? ''}`,
      business_request: (i: Item) => `Gewerbeanfrage von ${i.name ?? ''}`,
      contact_message: (i: Item) => `Kontaktnachricht von ${i.name ?? ''}`,
      application: (i: Item) => `Neue Bewerbung von ${i.name ?? ''}`,
      complaint: (i: Item) => `Beschwerde zu ${i.title ?? 'einer Buchung'}`,
      review: (i: Item) => `Neue Bewertung (${i.rating ?? '–'} ★)${i.title ? ` zu ${i.title}` : ''}`,
      review_dispute: (i: Item) => `Einspruch gegen eine Bewertung${i.title ? ` zu ${i.title}` : ''}`,
      message: (i: Item) => `${i.role === 'worker' ? 'Reinigungskraft' : 'Kundschaft'} schreibt zu ${i.title ?? 'einer Buchung'}`,
      payout_failed: (i: Item) => `Auszahlung ${i.title ?? ''} fehlgeschlagen`,
      rewards_flag: () => 'Rewards: neuer Prüfhinweis',
    } as Record<Kind, (i: Item) => string>,
    unverified: 'E-Mail noch nicht bestätigt',
    on: (date: string) => `Termin: ${date}`,
  },
  en: {
    title: 'Updates',
    description: 'Everything new at a glance – bookings, requests, messages, applications and more.',
    newBadge: 'New',
    newSummary: (n: number) => (n === 1 ? '1 new item since your last visit' : `${n} new items since your last visit`),
    noneNew: 'Nothing new since your last visit.',
    period: 'Period',
    days: (n: number) => `${n} days`,
    all: 'All',
    today: 'Today',
    yesterday: 'Yesterday',
    empty: 'Nothing happened in this period.',
    loading: 'Loading updates',
    open: 'Open',
    kinds: {
      booking_new: 'New bookings',
      booking_cancelled: 'Cancellations',
      customer_new: 'New customers',
      cleaner_new: 'New cleaners',
      business_request: 'Business requests',
      contact_message: 'Contact messages',
      application: 'Applications',
      complaint: 'Complaints',
      review: 'Reviews',
      review_dispute: 'Disputes',
      message: 'Chat messages',
      payout_failed: 'Payouts',
      rewards_flag: 'Rewards review',
    } as Record<Kind, string>,
    text: {
      booking_new: (i: Item) => `New booking ${i.title ?? ''}${i.name ? ` from ${i.name}` : ''}`,
      booking_cancelled: (i: Item) => `Booking ${i.title ?? ''} cancelled${i.name ? ` (${i.name})` : ''}`,
      customer_new: (i: Item) => `New customer account: ${i.name ?? ''}`,
      cleaner_new: (i: Item) => `New cleaner signed up: ${i.name ?? ''}`,
      business_request: (i: Item) => `Business request from ${i.name ?? ''}`,
      contact_message: (i: Item) => `Contact message from ${i.name ?? ''}`,
      application: (i: Item) => `New application from ${i.name ?? ''}`,
      complaint: (i: Item) => `Complaint about ${i.title ?? 'a booking'}`,
      review: (i: Item) => `New review (${i.rating ?? '–'} ★)${i.title ? ` for ${i.title}` : ''}`,
      review_dispute: (i: Item) => `Review disputed${i.title ? ` for ${i.title}` : ''}`,
      message: (i: Item) => `${i.role === 'worker' ? 'Cleaner' : 'Customer'} wrote about ${i.title ?? 'a booking'}`,
      payout_failed: (i: Item) => `Payout ${i.title ?? ''} failed`,
      rewards_flag: () => 'Rewards: new review flag',
    } as Record<Kind, (i: Item) => string>,
    unverified: 'E-mail not confirmed yet',
    on: (date: string) => `Appointment: ${date}`,
  },
  pl: {
    title: 'Nowości',
    description: 'Wszystko nowe w jednym miejscu – rezerwacje, zapytania, wiadomości, aplikacje i więcej.',
    newBadge: 'Nowe',
    newSummary: (n: number) => `${n} nowych od Twojej ostatniej wizyty`,
    noneNew: 'Od Twojej ostatniej wizyty nic nowego się nie wydarzyło.',
    period: 'Okres',
    days: (n: number) => `${n} dni`,
    all: 'Wszystko',
    today: 'Dziś',
    yesterday: 'Wczoraj',
    empty: 'W tym okresie nic się nie wydarzyło.',
    loading: 'Ładowanie nowości',
    open: 'Otwórz',
    kinds: {
      booking_new: 'Nowe rezerwacje',
      booking_cancelled: 'Anulowania',
      customer_new: 'Nowi klienci',
      cleaner_new: 'Nowe osoby sprzątające',
      business_request: 'Zapytania firm',
      contact_message: 'Wiadomości kontaktowe',
      application: 'Aplikacje',
      complaint: 'Reklamacje',
      review: 'Opinie',
      review_dispute: 'Sprzeciwy',
      message: 'Wiadomości czatu',
      payout_failed: 'Wypłaty',
      rewards_flag: 'Kontrola Rewards',
    } as Record<Kind, string>,
    text: {
      booking_new: (i: Item) => `Nowa rezerwacja ${i.title ?? ''}${i.name ? ` od ${i.name}` : ''}`,
      booking_cancelled: (i: Item) => `Rezerwacja ${i.title ?? ''} anulowana${i.name ? ` (${i.name})` : ''}`,
      customer_new: (i: Item) => `Nowe konto klienta: ${i.name ?? ''}`,
      cleaner_new: (i: Item) => `Nowa osoba sprzątająca: ${i.name ?? ''}`,
      business_request: (i: Item) => `Zapytanie firmy ${i.name ?? ''}`,
      contact_message: (i: Item) => `Wiadomość od ${i.name ?? ''}`,
      application: (i: Item) => `Nowa aplikacja od ${i.name ?? ''}`,
      complaint: (i: Item) => `Reklamacja dotycząca ${i.title ?? 'rezerwacji'}`,
      review: (i: Item) => `Nowa opinia (${i.rating ?? '–'} ★)${i.title ? ` do ${i.title}` : ''}`,
      review_dispute: (i: Item) => `Sprzeciw wobec opinii${i.title ? ` do ${i.title}` : ''}`,
      message: (i: Item) => `${i.role === 'worker' ? 'Osoba sprzątająca' : 'Klient'} pisze o ${i.title ?? 'rezerwacji'}`,
      payout_failed: (i: Item) => `Wypłata ${i.title ?? ''} nieudana`,
      rewards_flag: () => 'Rewards: nowa uwaga do kontroli',
    } as Record<Kind, (i: Item) => string>,
    unverified: 'E-mail niepotwierdzony',
    on: (date: string) => `Termin: ${date}`,
  },
});

const DAY_OPTIONS = [7, 30, 90];
const berlinDay = (d: string | Date) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });

export default function AdminUpdatesPage() {
  const t = useMessages(messages);
  const f = useFormat();
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState<Kind | null>(null);
  const feed = useApi<Feed>(`/admin/updates?days=${days}`);
  const marked = useRef(false);

  // Opening the page = read: the menu badge clears, "Neu" stays for this visit
  useEffect(() => {
    if (!feed.data || marked.current) return;
    marked.current = true;
    const timer = window.setTimeout(() => {
      api
        .post('/admin/updates/seen')
        .then(() => window.dispatchEvent(new Event(UPDATES_SEEN_EVENT)))
        .catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [feed.data]);

  const items = useMemo(() => (feed.data?.items ?? []).filter((i) => !kind || i.kind === kind), [feed.data, kind]);
  const counts = useMemo(() => {
    const c: Partial<Record<Kind, number>> = {};
    for (const i of feed.data?.items ?? []) c[i.kind] = (c[i.kind] ?? 0) + 1;
    return c;
  }, [feed.data]);
  const groups = useMemo(() => {
    const out: { day: string; items: Item[] }[] = [];
    for (const i of items) {
      const day = berlinDay(i.at);
      if (out.at(-1)?.day !== day) out.push({ day, items: [] });
      out.at(-1)!.items.push(i);
    }
    return out;
  }, [items]);

  const today = berlinDay(new Date());
  const yesterday = berlinDay(new Date(Date.now() - 86400000));
  const dayLabel = (day: string) => (day === today ? t.today : day === yesterday ? t.yesterday : f.dateLong(day));

  return (
    <>
      <PageHeader title={t.title} description={t.description} />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-pine-dark" role="status">
          <Bell className="h-4 w-4 text-pine" aria-hidden="true" />
          {feed.data ? (feed.data.newCount > 0 ? t.newSummary(feed.data.newCount) : t.noneNew) : ' '}
        </p>
        <label className="flex items-center gap-2 text-sm text-muted-grey">
          {t.period}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="min-h-[40px] rounded-lg border border-border bg-white px-3 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {DAY_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {t.days(d)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Filter by kind (only kinds that occur) */}
      {feed.data && feed.data.items.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label={t.period}>
          <button
            type="button"
            onClick={() => setKind(null)}
            aria-pressed={!kind}
            className={cn('min-h-[36px] rounded-full border px-3 text-sm font-semibold', !kind ? 'border-pine bg-mint text-pine-dark' : 'border-border bg-white text-muted-grey hover:text-pine')}
          >
            {t.all} ({feed.data.items.length})
          </button>
          {feed.data.kinds
            .filter((k) => counts[k])
            .map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(kind === k ? null : k)}
                aria-pressed={kind === k}
                className={cn('min-h-[36px] rounded-full border px-3 text-sm font-semibold', kind === k ? 'border-pine bg-mint text-pine-dark' : 'border-border bg-white text-muted-grey hover:text-pine')}
              >
                {t.kinds[k]} ({counts[k]})
                {feed.data?.newByKind?.[k] ? <span className="ml-1 text-pine">· {t.newBadge} {feed.data.newByKind[k]}</span> : null}
              </button>
            ))}
        </div>
      )}

      {feed.error && !feed.data ? (
        <ErrorState message={feed.error} onRetry={feed.reload} />
      ) : !feed.data ? (
        <div role="status" aria-label={t.loading}>
          <ListSkeleton rows={6} />
        </div>
      ) : groups.length === 0 ? (
        <EmptyState icon={Bell} title={t.empty} description="" />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <SectionCard key={g.day} title={dayLabel(g.day)}>
              <ul className="divide-y divide-border">
                {g.items.map((i) => {
                  const Icon = ICONS[i.kind];
                  const urgent = URGENT.includes(i.kind);
                  return (
                    <li key={`${i.kind}-${i.id}`}>
                      <Link
                        href={i.href}
                        className={cn(
                          'flex items-start gap-3 rounded-lg px-2 py-3 transition hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          i.isNew && 'bg-mint/40'
                        )}
                      >
                        <span className={cn('mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg', urgent ? 'bg-amber-50 text-amber-700' : 'bg-mint text-pine')}>
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-charcoal">{t.text[i.kind](i)}</span>
                            {i.isNew && <span className="rounded-full bg-pine px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">{t.newBadge}</span>}
                          </span>
                          <span className="mt-0.5 block text-sm text-muted-grey">
                            {[
                              new Date(i.at).toLocaleTimeString(f.tag, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }),
                              t.kinds[i.kind],
                              i.date ? t.on(`${f.dateShort(i.date)}${i.slot ? ` ${i.slot}` : ''}`) : null,
                              i.kind === 'customer_new' && i.status === 'unverified' ? t.unverified : null,
                              i.amountCents != null ? f.euro(i.amountCents) : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          {i.detail && i.kind !== 'rewards_flag' && <span className="mt-1 block truncate text-sm text-charcoal">“{i.detail}”</span>}
                        </span>
                        <span className="sr-only">{t.open}</span>
                        <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-sage" aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </SectionCard>
          ))}
        </div>
      )}
    </>
  );
}
