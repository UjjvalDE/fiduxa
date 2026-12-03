'use client';

// Cleaning plan: the customer picks the next appointment from free times around
// the plan date – with the same cleaner first (other cleaners only when they
// have nothing free, clearly marked) – and pays right away. The appointment is
// confirmed only once paid. Used on "Mein Putzplan" (also to move the next
// appointment) and after rating a plan cleaning.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, CalendarClock, CreditCard, LoaderCircle, UserRound, Users } from 'lucide-react';

import { api, ApiError } from '@/lib/api';
import { defineMessages } from '@/lib/i18n/config';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import { translateApiError } from '@/lib/i18n/api-errors';
import { cn } from '@/lib/utils';
import { paymentHref } from './booking-helpers';

type Time = { startTime: string; sameCleaner: boolean };
type Options = {
  planDate: string;
  planStartTime: string;
  cleaner: { _id: string; firstName: string } | null;
  priceCents: number | null;
  durationMinutes: number;
  paymentMethod: 'online' | 'cash' | 'invoice';
  days: { date: string; times: Time[] }[];
  next: { _id: string; reference: string; preferredDate: string; slot: string; status: 'payment_pending' | 'confirmed'; paymentStatus: string } | null;
};

const messages = defineMessages({
  de: {
    title: 'Nächsten Termin wählen',
    intro: (name: string | null) =>
      name ? `Freie Zeiten von ${name} rund um deinen nächsten Plan-Termin.` : 'Freie Zeiten rund um deinen nächsten Plan-Termin.',
    otherCleaners: (name: string | null) =>
      name ? `${name} hat rund um deinen Plan-Termin leider keine freie Zeit. Diese Zeiten sind mit einer anderen geprüften Reinigungskraft.` : 'Diese Zeiten sind mit einer anderen geprüften Reinigungskraft.',
    planDay: 'Plan-Termin',
    other: 'andere Reinigungskraft',
    price: (p: string, h: string) => `${p} · ${h}`,
    book: (p: string) => `Termin buchen & bezahlen (${p})`,
    bookCash: 'Termin buchen',
    paidOnly: 'Der Termin ist erst bestätigt, wenn er bezahlt ist.',
    none: 'Rund um deinen Plan-Termin ist gerade nichts frei. Schau später noch einmal vorbei – oder wir reservieren dir 5 Tage vorher automatisch den Plan-Termin.',
    confirmedTitle: 'Dein nächster Termin steht',
    confirmed: (d: string, t: string) => `${d}, ${t} Uhr – bezahlt und bestätigt.`,
    move: 'Termin verschieben',
    pendingTitle: 'Nächster Termin reserviert – noch nicht bezahlt',
    pending: (d: string, t: string) => `${d}, ${t} Uhr. Erst mit der Zahlung ist er bestätigt.`,
    payNow: 'Jetzt bezahlen',
    otherTime: 'Andere Zeit wählen',
    loading: 'Freie Zeiten werden geladen…',
    booked: 'Termin gebucht.',
  },
  en: {
    title: 'Choose your next appointment',
    intro: (name: string | null) => (name ? `${name}'s free times around your next plan date.` : 'Free times around your next plan date.'),
    otherCleaners: (name: string | null) =>
      name ? `Unfortunately ${name} has no free time around your plan date. These times are with another vetted cleaner.` : 'These times are with another vetted cleaner.',
    planDay: 'Plan date',
    other: 'other cleaner',
    price: (p: string, h: string) => `${p} · ${h}`,
    book: (p: string) => `Book & pay (${p})`,
    bookCash: 'Book appointment',
    paidOnly: 'The appointment is confirmed once it is paid.',
    none: 'Nothing is free around your plan date right now. Check again later – or we reserve your plan date automatically 5 days before.',
    confirmedTitle: 'Your next appointment is booked',
    confirmed: (d: string, t: string) => `${d}, ${t} – paid and confirmed.`,
    move: 'Move appointment',
    pendingTitle: 'Next appointment reserved – not paid yet',
    pending: (d: string, t: string) => `${d}, ${t}. It is confirmed once paid.`,
    payNow: 'Pay now',
    otherTime: 'Choose another time',
    loading: 'Loading free times…',
    booked: 'Appointment booked.',
  },
  pl: {
    title: 'Wybierz następny termin',
    intro: (name: string | null) => (name ? `Wolne terminy ${name} wokół Twojego następnego terminu z planu.` : 'Wolne terminy wokół następnego terminu z planu.'),
    otherCleaners: (name: string | null) =>
      name ? `${name} niestety nie ma wolnego czasu wokół terminu z planu. Te terminy są z inną sprawdzoną osobą sprzątającą.` : 'Te terminy są z inną sprawdzoną osobą sprzątającą.',
    planDay: 'Termin z planu',
    other: 'inna osoba sprzątająca',
    price: (p: string, h: string) => `${p} · ${h}`,
    book: (p: string) => `Zarezerwuj i zapłać (${p})`,
    bookCash: 'Zarezerwuj termin',
    paidOnly: 'Termin jest potwierdzony dopiero po opłaceniu.',
    none: 'Wokół terminu z planu nic nie jest teraz wolne. Sprawdź później – albo zarezerwujemy termin z planu automatycznie 5 dni wcześniej.',
    confirmedTitle: 'Twój następny termin jest zarezerwowany',
    confirmed: (d: string, t: string) => `${d}, ${t} – opłacony i potwierdzony.`,
    move: 'Przesuń termin',
    pendingTitle: 'Następny termin zarezerwowany – nieopłacony',
    pending: (d: string, t: string) => `${d}, ${t}. Potwierdzimy go po opłaceniu.`,
    payNow: 'Zapłać teraz',
    otherTime: 'Wybierz inny termin',
    loading: 'Ładowanie wolnych terminów…',
    booked: 'Termin zarezerwowany.',
  },
});

const ymd = (d: string) => d.slice(0, 10);

export function NextAppointmentPicker({ seriesId, className }: { seriesId: string; className?: string }) {
  const t = useMessages(messages);
  const f = useFormat();
  const { locale } = useLocale();
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<Time | null>(null);
  const [pending, setPending] = useState(false);
  const [repick, setRepick] = useState(false);

  const load = () => {
    setError(null);
    api
      .get<{ options: Options }>(`/customer/series/${encodeURIComponent(seriesId)}/next-options`)
      .then((res) => {
        setOptions(res.options);
        const first = res.options.days.find((d) => ymd(d.date) === ymd(res.options.planDate)) ?? res.options.days[0];
        setDay(first ? ymd(first.date) : null);
        setTime(first?.times[0] ?? null);
      })
      .catch((e) => setError(translateApiError(e, locale)));
  };
  useEffect(load, [seriesId]); // eslint-disable-line react-hooks/exhaustive-deps

  const book = async () => {
    if (!day || !time || pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await api.post<{ payUrl: string | null }>(`/customer/series/${encodeURIComponent(seriesId)}/next`, {
        date: day,
        startTime: time.startTime,
        sameCleaner: time.sameCleaner,
      });
      if (res.payUrl) window.location.assign(res.payUrl);
      else load();
    } catch (e) {
      setError(translateApiError(e, locale));
      if (e instanceof ApiError && e.status === 409) load();
    } finally {
      setPending(false);
    }
  };

  const box = cn('min-w-0 rounded-2xl border border-sage bg-white p-5', className);
  if (!options) {
    return (
      <section className={box} aria-busy="true">
        {error ? <p className="m-0 text-sm text-red-700">{error}</p> : (
          <p className="m-0 flex items-center gap-2 text-sm text-muted-grey">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> {t.loading}
          </p>
        )}
      </section>
    );
  }

  const next = options.next;
  // Paid next appointment → show it, moving happens on its booking page
  if (next?.status === 'confirmed') {
    return (
      <section className={box}>
        <h3 className="m-0 flex items-center gap-2 text-base font-bold text-pine-dark">
          <CalendarCheck className="h-5 w-5 text-pine" aria-hidden="true" /> {t.confirmedTitle}
        </h3>
        <p className="mb-3 mt-1 text-sm text-charcoal">{t.confirmed(f.dateLong(next.preferredDate), next.slot)}</p>
        <Link href={`/konto/buchungen/${next._id}`} className="button button-small min-h-[44px]">
          <CalendarClock className="h-4 w-4" aria-hidden="true" /> {t.move}
        </Link>
      </section>
    );
  }
  if (next?.status === 'payment_pending' && !repick) {
    return (
      <section className={cn(box, 'border-amber-300')}>
        <h3 className="m-0 text-base font-bold text-amber-900">{t.pendingTitle}</h3>
        <p className="mb-3 mt-1 text-sm text-charcoal">{t.pending(f.dateLong(next.preferredDate), next.slot)}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={paymentHref(next._id)} className="button button-small min-h-[44px]">
            <CreditCard className="h-4 w-4" aria-hidden="true" /> {t.payNow}
          </Link>
          <button type="button" onClick={() => setRepick(true)} className="button button-quiet button-small min-h-[44px]">
            {t.otherTime}
          </button>
        </div>
      </section>
    );
  }

  const name = options.cleaner?.firstName ?? null;
  const onlyOthers = options.days.length > 0 && options.days.every((d) => d.times.every((x) => !x.sameCleaner));
  const current = options.days.find((d) => ymd(d.date) === day);
  const price = options.priceCents != null ? f.euro(options.priceCents) : '';
  return (
    <section className={box} aria-labelledby={`next-${seriesId}`}>
      <h3 id={`next-${seriesId}`} className="m-0 flex items-center gap-2 text-base font-bold text-pine-dark">
        <CalendarClock className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h3>
      <p className="mb-3 mt-1 flex items-start gap-2 text-sm text-charcoal">
        {onlyOthers ? <Users className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" /> : <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-pine" aria-hidden="true" />}
        {onlyOthers ? t.otherCleaners(name) : t.intro(name)}
      </p>

      {options.days.length === 0 ? (
        <p className="m-0 text-sm text-muted-grey">{t.none}</p>
      ) : (
        <>
          {/* Days */}
          <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]" role="radiogroup" aria-label={t.title}>
            {options.days.map((d) => {
              const key = ymd(d.date);
              const active = key === day;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setDay(key);
                    setTime(d.times[0] ?? null);
                  }}
                  className={cn('min-h-[56px] shrink-0 rounded-xl border px-3 py-2 text-left text-sm', active ? 'border-pine bg-mint text-pine-dark' : 'border-border bg-white text-charcoal hover:border-sage')}
                >
                  <span className="block font-bold">{f.dateShort(d.date)}</span>
                  {key === ymd(options.planDate) && <span className="block text-[11px] font-semibold text-pine">{t.planDay}</span>}
                </button>
              );
            })}
          </div>
          {/* Times of the day */}
          {current && (
            <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={f.dateLong(current.date)}>
              {current.times.map((x) => {
                const active = time?.startTime === x.startTime && time.sameCleaner === x.sameCleaner;
                return (
                  <button
                    key={`${x.startTime}-${x.sameCleaner}`}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setTime(x)}
                    className={cn('min-h-[44px] rounded-lg border px-3 text-sm font-semibold tabular-nums', active ? 'border-pine bg-pine text-white' : 'border-border bg-white text-charcoal hover:border-sage')}
                  >
                    {x.startTime}
                    {!x.sameCleaner && <span className={cn('ml-1 text-[11px] font-medium', active ? 'text-white/85' : 'text-amber-800')}>· {t.other}</span>}
                  </button>
                );
              })}
            </div>
          )}
          <p className="mb-0 mt-3 text-xs text-muted-grey">
            {t.price(price, f.hours(options.durationMinutes))} · {t.paidOnly}
          </p>
          <button type="button" onClick={book} disabled={!time || pending} className="button mt-3 min-h-[48px] w-full justify-center sm:w-auto">
            {pending ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CreditCard className="h-4 w-4" aria-hidden="true" />}
            {options.paymentMethod === 'cash' ? t.bookCash : t.book(price)}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="mb-0 mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
