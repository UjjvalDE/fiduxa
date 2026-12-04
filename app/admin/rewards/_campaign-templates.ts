// Ready-made reward campaigns (Rewards → Kampagnen → "Vorlagen"). A template
// only prefills the campaign form: the admin can change everything, saving
// creates a DRAFT and nothing reaches customers before "Aktivieren".
// Values are relative to the standard rules (1 point per €, 1 point = 5 ct,
// referral 200 / 100 points) and always come with a budget cap.
import { defineMessages } from '@/lib/i18n/config';
import type { Locale } from '@/lib/i18n/config';

import type { CampaignType } from './_types';

type L = Record<Locale, string>;

export type CampaignTemplateKey =
  | 'doubleWeek'
  | 'advent'
  | 'newYear'
  | 'springDeep'
  | 'bigBooking'
  | 'moving'
  | 'referralBoost'
  | 'friendsWelcome'
  | 'summerReferral';

export interface CampaignTemplate {
  key: CampaignTemplateKey;
  type: CampaignType;
  name: L;
  /** For the admin: goal + cost reasoning */
  internal: L;
  /** Shown to customers */
  publicText: L;
  pointsMultiplier?: number;
  bonusPoints?: number;
  /** null = standard referral points */
  referrerPoints?: number | null;
  friendPoints?: number | null;
  eligibleServices?: string[];
  minBookingCents?: number;
  /** Fixed season ([month, day], end inclusive) or a number of days from now */
  period: { start: [number, number]; end: [number, number] } | { days: number };
  budgetPoints: number;
  maxPerCustomerPoints?: number;
  maxUses?: number;
}

export const CAMPAIGN_TEMPLATES: CampaignTemplate[] = [
  // ---------------------------------------------------------------- earning
  {
    key: 'doubleWeek',
    type: 'multiplier',
    name: { de: 'Doppelte Punkte – 1 Woche', en: 'Double points – 1 week', pl: 'Podwójne punkty – 1 tydzień' },
    internal: {
      de: 'Kurzer Schub für Buchungen in ruhigen Wochen. Doppelte Punkte = 10 % statt 5 % zurück. Budget 20.000 P ≈ 1.000 €, max. 300 P pro Kunde.',
      en: 'Short boost for bookings in quiet weeks. Double points = 10% back instead of 5%. Budget 20,000 pts ≈ €1,000, max. 300 pts per customer.',
      pl: 'Krótki impuls dla rezerwacji w spokojne tygodnie. Podwójne punkty = 10% zamiast 5%. Budżet 20 000 pkt ≈ 1000 €, maks. 300 pkt na klienta.',
    },
    publicText: {
      de: 'Nur diese Woche: doppelte Punkte auf jede Reinigung. Jetzt buchen und schneller zur nächsten Prämie.',
      en: 'This week only: double points on every cleaning. Book now and reach your next reward faster.',
      pl: 'Tylko w tym tygodniu: podwójne punkty za każde sprzątanie. Zarezerwuj teraz i szybciej zdobądź nagrodę.',
    },
    pointsMultiplier: 2,
    period: { days: 7 },
    budgetPoints: 20000,
    maxPerCustomerPoints: 300,
  },
  {
    key: 'advent',
    type: 'bonus',
    name: { de: 'Advents-Bonus: +100 Punkte', en: 'Advent bonus: +100 points', pl: 'Bonus adwentowy: +100 punktów' },
    internal: {
      de: '+100 P (= 5 €) pro Reinigung ab 50 € im Advent – Anreiz für die Reinigung vor den Feiertagen. Budget 25.000 P ≈ 1.250 €, max. 250 Reinigungen.',
      en: '+100 pts (= €5) per cleaning from €50 during Advent – a reason to clean before the holidays. Budget 25,000 pts ≈ €1,250, max. 250 cleanings.',
      pl: '+100 pkt (= 5 €) za sprzątanie od 50 € w adwencie – zachęta przed świętami. Budżet 25 000 pkt ≈ 1250 €, maks. 250 sprzątań.',
    },
    publicText: {
      de: 'Strahlend sauber zum Fest: Für jede Reinigung im Advent bekommst du 100 Bonuspunkte extra.',
      en: 'Sparkling clean for the holidays: get 100 extra bonus points for every cleaning during Advent.',
      pl: 'Lśniąco czysto na święta: za każde sprzątanie w adwencie otrzymasz 100 dodatkowych punktów.',
    },
    bonusPoints: 100,
    minBookingCents: 5000,
    period: { start: [12, 1], end: [12, 24] },
    budgetPoints: 25000,
    maxUses: 250,
  },
  {
    key: 'newYear',
    type: 'multiplier',
    name: { de: 'Neujahrsputz: 1,5-fache Punkte', en: 'New Year clean: 1.5× points', pl: 'Noworoczne sprzątanie: 1,5× punktów' },
    internal: {
      de: 'Belebt den ruhigen Januar. 1,5-fache Punkte = 7,5 % zurück. Budget 20.000 P ≈ 1.000 €, max. 250 P pro Kunde.',
      en: 'Livens up quiet January. 1.5× points = 7.5% back. Budget 20,000 pts ≈ €1,000, max. 250 pts per customer.',
      pl: 'Ożywia spokojny styczeń. 1,5× punktów = 7,5% zwrotu. Budżet 20 000 pkt ≈ 1000 €, maks. 250 pkt na klienta.',
    },
    publicText: {
      de: 'Frisch ins neue Jahr: Im Januar sammelst du 1,5-fache Punkte auf jede Reinigung.',
      en: 'A fresh start to the year: collect 1.5× points on every cleaning in January.',
      pl: 'Świeży start w nowy rok: w styczniu zbierasz 1,5× punktów za każde sprzątanie.',
    },
    pointsMultiplier: 1.5,
    period: { start: [1, 2], end: [1, 31] },
    budgetPoints: 20000,
    maxPerCustomerPoints: 250,
  },
  {
    key: 'springDeep',
    type: 'multiplier',
    name: { de: 'Frühjahrsputz: 3-fache Punkte auf Grundreinigung', en: 'Spring clean: 3× points on deep cleaning', pl: 'Wiosenne porządki: 3× punktów za gruntowne sprzątanie' },
    internal: {
      de: 'Pusht die Grundreinigung in der Frühjahrssaison (nur dieser Service). 3-fache Punkte = 15 % zurück. Budget 30.000 P ≈ 1.500 €, max. 600 P pro Kunde.',
      en: 'Pushes deep cleaning in spring (this service only). 3× points = 15% back. Budget 30,000 pts ≈ €1,500, max. 600 pts per customer.',
      pl: 'Promuje gruntowne sprzątanie wiosną (tylko ta usługa). 3× punktów = 15% zwrotu. Budżet 30 000 pkt ≈ 1500 €, maks. 600 pkt na klienta.',
    },
    publicText: {
      de: 'Zeit für den Frühjahrsputz: Auf jede Grundreinigung bekommst du jetzt die dreifachen Punkte.',
      en: 'Time for a spring clean: get triple points on every deep cleaning now.',
      pl: 'Czas na wiosenne porządki: za każde gruntowne sprzątanie otrzymasz teraz potrójne punkty.',
    },
    pointsMultiplier: 3,
    eligibleServices: ['deep-cleaning'],
    period: { start: [3, 1], end: [4, 30] },
    budgetPoints: 30000,
    maxPerCustomerPoints: 600,
  },
  {
    key: 'bigBooking',
    type: 'bonus',
    name: { de: 'Große Reinigung: +150 Punkte ab 150 €', en: 'Big cleaning: +150 points from €150', pl: 'Duże sprzątanie: +150 punktów od 150 €' },
    internal: {
      de: 'Belohnt größere Aufträge: +150 P (= 7,50 €) pro Reinigung ab 150 €. 30 Tage, Budget 15.000 P ≈ 750 €, max. 100 Reinigungen.',
      en: 'Rewards bigger jobs: +150 pts (= €7.50) per cleaning from €150. 30 days, budget 15,000 pts ≈ €750, max. 100 cleanings.',
      pl: 'Nagradza większe zlecenia: +150 pkt (= 7,50 €) za sprzątanie od 150 €. 30 dni, budżet 15 000 pkt ≈ 750 €, maks. 100 sprzątań.',
    },
    publicText: {
      de: 'Mehr Fläche, mehr Punkte: Für jede Reinigung ab 150 € gibt es 150 Bonuspunkte obendrauf.',
      en: 'More space, more points: every cleaning from €150 earns 150 bonus points on top.',
      pl: 'Więcej metrów, więcej punktów: za każde sprzątanie od 150 € dostajesz 150 punktów ekstra.',
    },
    bonusPoints: 150,
    minBookingCents: 15000,
    period: { days: 30 },
    budgetPoints: 15000,
    maxUses: 100,
  },
  {
    key: 'moving',
    type: 'bonus',
    name: { de: 'Umzugs-Bonus: +250 Punkte', en: 'Moving bonus: +250 points', pl: 'Bonus przeprowadzkowy: +250 punktów' },
    internal: {
      de: '+250 P (= 12,50 €) pro Endreinigung beim Auszug – bringt Kunden, die nach dem Umzug wiederkommen. 60 Tage, Budget 12.500 P ≈ 625 €, max. 50 Reinigungen.',
      en: '+250 pts (= €12.50) per end-of-tenancy cleaning – wins customers who come back after the move. 60 days, budget 12,500 pts ≈ €625, max. 50 cleanings.',
      pl: '+250 pkt (= 12,50 €) za sprzątanie końcowe przy wyprowadzce – klienci wracają po przeprowadzce. 60 dni, budżet 12 500 pkt ≈ 625 €, maks. 50 sprzątań.',
    },
    publicText: {
      de: 'Du ziehst um? Für jede Endreinigung bekommst du 250 Bonuspunkte – einzulösen in deiner neuen Wohnung.',
      en: 'Moving out? Get 250 bonus points for every end-of-tenancy cleaning – to use in your new home.',
      pl: 'Przeprowadzasz się? Za każde sprzątanie końcowe dostajesz 250 punktów – do wykorzystania w nowym mieszkaniu.',
    },
    bonusPoints: 250,
    eligibleServices: ['end-of-tenancy'],
    period: { days: 60 },
    budgetPoints: 12500,
    maxUses: 50,
  },
  // ---------------------------------------------------------------- referrals
  {
    key: 'referralBoost',
    type: 'referral',
    name: { de: 'Empfehlungs-Booster: doppelte Prämie', en: 'Referral booster: double reward', pl: 'Booster poleceń: podwójna nagroda' },
    internal: {
      de: 'Doppelte Empfehlungsprämie für 30 Tage: 400 P für den Werbenden, 200 P für den Freund (Standard 200 / 100). Max. 100 Empfehlungen, Budget 60.000 P ≈ 3.000 €.',
      en: 'Double referral reward for 30 days: 400 pts for the referrer, 200 pts for the friend (standard 200 / 100). Max. 100 referrals, budget 60,000 pts ≈ €3,000.',
      pl: 'Podwójna nagroda za polecenie przez 30 dni: 400 pkt dla polecającego, 200 pkt dla znajomego (standard 200 / 100). Maks. 100 poleceń, budżet 60 000 pkt ≈ 3000 €.',
    },
    publicText: {
      de: 'Jetzt doppelt belohnt: Empfiehl Fiduxa weiter – du bekommst 400 Punkte, deine Freundin oder dein Freund 200 Punkte.',
      en: 'Double rewards now: recommend Fiduxa – you get 400 points and your friend gets 200 points.',
      pl: 'Teraz podwójna nagroda: poleć Fiduxa – dostajesz 400 punktów, a Twój znajomy 200 punktów.',
    },
    referrerPoints: 400,
    friendPoints: 200,
    period: { days: 30 },
    budgetPoints: 60000,
    maxPerCustomerPoints: 2000,
    maxUses: 100,
  },
  {
    key: 'friendsWelcome',
    type: 'referral',
    name: { de: 'Freunde-Willkommen: 300 Punkte für Neue', en: 'Friends welcome: 300 points for newcomers', pl: 'Powitanie znajomych: 300 punktów dla nowych' },
    internal: {
      de: 'Mehr für die geworbenen Neukunden (300 statt 100 P = 15 €), Werbende erhalten die Standardprämie. 30 Tage, max. 100 Empfehlungen, Budget 50.000 P ≈ 2.500 €.',
      en: 'More for referred new customers (300 instead of 100 pts = €15), referrers get the standard reward. 30 days, max. 100 referrals, budget 50,000 pts ≈ €2,500.',
      pl: 'Więcej dla nowych klientów z polecenia (300 zamiast 100 pkt = 15 €), polecający dostają standard. 30 dni, maks. 100 poleceń, budżet 50 000 pkt ≈ 2500 €.',
    },
    publicText: {
      de: 'Lade Freunde ein: Wer über deinen Link zum ersten Mal bucht, bekommt jetzt 300 Willkommenspunkte.',
      en: 'Invite your friends: anyone who books for the first time through your link now gets 300 welcome points.',
      pl: 'Zaproś znajomych: kto pierwszy raz zarezerwuje przez Twój link, dostaje teraz 300 punktów powitalnych.',
    },
    referrerPoints: null,
    friendPoints: 300,
    period: { days: 30 },
    budgetPoints: 50000,
    maxUses: 100,
  },
  {
    key: 'summerReferral',
    type: 'referral',
    name: { de: 'Sommer-Empfehlungen: 300 / 150 Punkte', en: 'Summer referrals: 300 / 150 points', pl: 'Letnie polecenia: 300 / 150 punktów' },
    internal: {
      de: 'Empfehlungen über den Sommer: 300 P für Werbende, 150 P für Freunde (Standard 200 / 100). Max. 150 Empfehlungen, Budget 67.500 P ≈ 3.375 €.',
      en: 'Referrals over the summer: 300 pts for referrers, 150 pts for friends (standard 200 / 100). Max. 150 referrals, budget 67,500 pts ≈ €3,375.',
      pl: 'Polecenia latem: 300 pkt dla polecających, 150 pkt dla znajomych (standard 200 / 100). Maks. 150 poleceń, budżet 67 500 pkt ≈ 3375 €.',
    },
    publicText: {
      de: 'Sommer, Sonne, saubere Wohnung: Für jede erfolgreiche Empfehlung gibt es 300 Punkte – und 150 Punkte für deine Freunde.',
      en: 'Summer, sun, a clean home: get 300 points for every successful referral – and 150 points for your friends.',
      pl: 'Lato, słońce, czyste mieszkanie: 300 punktów za każde udane polecenie – i 150 punktów dla znajomych.',
    },
    referrerPoints: 300,
    friendPoints: 150,
    period: { start: [6, 1], end: [8, 31] },
    budgetPoints: 67500,
    maxPerCustomerPoints: 1500,
    maxUses: 150,
  },
];

/**
 * Start/end for a template, as Date objects. Seasonal periods: the running or
 * next occurrence (a running one starts at the next full hour). Rolling
 * periods: from the next full hour for `days` days.
 */
export function templateDates(tpl: CampaignTemplate, now = new Date()): { start: Date; end: Date } {
  const nextHour = new Date(now);
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  if ('days' in tpl.period) return { start: nextHour, end: new Date(nextHour.getTime() + tpl.period.days * 86400000) };
  const [sm, sd] = tpl.period.start;
  const [em, ed] = tpl.period.end;
  const crosses = em < sm || (em === sm && ed < sd);
  const occurrence = (year: number) => ({
    start: new Date(year, sm - 1, sd, 0, 0),
    end: new Date(crosses ? year + 1 : year, em - 1, ed, 23, 59),
  });
  let o = occurrence(now.getFullYear() - (crosses ? 1 : 0));
  while (o.end < now) o = occurrence(o.start.getFullYear() + 1);
  return o.start < nextHour ? { start: nextHour, end: o.end } : o;
}

export const templateMessages = defineMessages({
  de: {
    title: 'Vorlagen',
    description: 'Fertige Kampagnen zum Anpassen – „Verwenden“ füllt das Formular aus. Gespeichert wird als Entwurf; Kunden sehen nichts, bis du die Kampagne aktivierst.',
    groupEarning: 'Punkte sammeln',
    groupReferral: 'Empfehlungen',
    use: 'Verwenden',
    useLabel: (name: string) => `Vorlage „${name}“ verwenden`,
    period: (from: string, to: string) => `${from} – ${to}`,
    budget: (points: string, euro: string) => `Budget ${points} P ≈ ${euro}`,
    referralsOff: 'Empfehlungen sind ausgeschaltet – wirkt erst, wenn sie unter Einstellungen eingeschaltet sind.',
    rewardsOff: 'Das Punkteprogramm ist ausgeschaltet – wirkt erst nach dem Einschalten.',
    fromTemplate: (name: string) => `Neue Kampagne aus Vorlage: ${name}`,
    show: 'Vorlagen anzeigen',
    hide: 'Vorlagen ausblenden',
  },
  en: {
    title: 'Templates',
    description: 'Ready-made campaigns to adapt – "Use" fills in the form. It is saved as a draft; customers see nothing until you activate the campaign.',
    groupEarning: 'Earning points',
    groupReferral: 'Referrals',
    use: 'Use',
    useLabel: (name: string) => `Use template "${name}"`,
    period: (from: string, to: string) => `${from} – ${to}`,
    budget: (points: string, euro: string) => `Budget ${points} pts ≈ ${euro}`,
    referralsOff: 'Referrals are switched off – this only works once they are switched on in the settings.',
    rewardsOff: 'The points programme is switched off – this only works once it is on.',
    fromTemplate: (name: string) => `New campaign from template: ${name}`,
    show: 'Show templates',
    hide: 'Hide templates',
  },
  pl: {
    title: 'Szablony',
    description: 'Gotowe kampanie do dopasowania – „Użyj” wypełnia formularz. Zapis jako szkic; klienci nic nie widzą, dopóki nie aktywujesz kampanii.',
    groupEarning: 'Zbieranie punktów',
    groupReferral: 'Polecenia',
    use: 'Użyj',
    useLabel: (name: string) => `Użyj szablonu „${name}”`,
    period: (from: string, to: string) => `${from} – ${to}`,
    budget: (points: string, euro: string) => `Budżet ${points} pkt ≈ ${euro}`,
    referralsOff: 'Polecenia są wyłączone – zadziała dopiero po ich włączeniu w ustawieniach.',
    rewardsOff: 'Program punktowy jest wyłączony – zadziała dopiero po włączeniu.',
    fromTemplate: (name: string) => `Nowa kampania z szablonu: ${name}`,
    show: 'Pokaż szablony',
    hide: 'Ukryj szablony',
  },
});
