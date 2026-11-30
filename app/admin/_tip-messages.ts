// Admin texts for cleaner tips (payouts, payments list, finance).
import { defineMessages } from '@/lib/i18n/config';

const de = {
  badge: 'Trinkgeld',
  sumTips: (amount: string) => `davon Trinkgeld: ${amount}`,
  tipsTitle: 'Trinkgeld (100 % an die Reinigungskraft, in den Beträgen oben enthalten)',
  colReference: 'Buchung',
  colReceived: 'Erhalten',
  colAmount: 'Betrag',
  colDueAt: 'Fällig ab',
  colStatus: 'Status',
  financeTips: (amount: string, count: number) => `Trinkgeld im Zeitraum: ${amount} (${count}×) – durchgereicht an die Reinigungskräfte, kein Umsatz und keine Provision.`,
};

const en: typeof de = {
  badge: 'Tip',
  sumTips: (amount: string) => `of which tips: ${amount}`,
  tipsTitle: 'Tips (100 % to the cleaner, included in the amounts above)',
  colReference: 'Booking',
  colReceived: 'Received',
  colAmount: 'Amount',
  colDueAt: 'Due from',
  colStatus: 'Status',
  financeTips: (amount: string, count: number) => `Tips in this period: ${amount} (${count}×) – passed through to the cleaners, not revenue and no commission.`,
};

const pl: typeof de = {
  badge: 'Napiwek',
  sumTips: (amount: string) => `w tym napiwki: ${amount}`,
  tipsTitle: 'Napiwki (100 % dla osoby sprzątającej, zawarte w kwotach powyżej)',
  colReference: 'Rezerwacja',
  colReceived: 'Otrzymano',
  colAmount: 'Kwota',
  colDueAt: 'Wymagalne od',
  colStatus: 'Status',
  financeTips: (amount: string, count: number) => `Napiwki w okresie: ${amount} (${count}×) – przekazane osobom sprzątającym, nie są przychodem ani prowizją.`,
};

export default defineMessages({ de, en, pl });
