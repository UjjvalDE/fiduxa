// Texts for the "Trinkgeld" section on /worker/verdienst (tip statistics)
// and the tip hints in the earnings tiles / payout history.
import { defineMessages } from '@/lib/i18n/config';

const de = {
  title: 'Trinkgeld',
  description: 'Trinkgeld gehört zu 100 % dir – ohne Provision und ohne Gebühren. Es wird mit deiner nächsten regulären Auszahlung überwiesen und getrennt von deinem Verdienst aus Reinigungen gezeigt.',
  thisMonth: 'Trinkgeld diesen Monat',
  customers: 'Kund:innen mit Trinkgeld',
  customersValue: (n: number) => (n === 1 ? '1 Kund:in' : `${n} Kund:innen`),
  last12: 'Letzte 12 Monate',
  open: 'Wartet auf Auszahlung',
  historyTitle: 'Verlauf (12 Monate)',
  month: 'Monat',
  count: 'Anzahl',
  amount: 'Betrag',
  recentTitle: 'Letzte Trinkgelder',
  none: 'Noch kein Trinkgeld erhalten. Kund:innen können dir nach einer abgeschlossenen Reinigung Trinkgeld geben.',
  loading: 'Trinkgeld wird geladen…',
  error: 'Die Trinkgeld-Statistik konnte nicht geladen werden.',
  inclTips: (amount: string) => `inkl. ${amount} Trinkgeld`,
  payoutTips: (amount: string) => `davon ${amount} Trinkgeld`,
};

const en: typeof de = {
  title: 'Tips',
  description: '100 % of every tip is yours – no commission, no fees. Tips are paid with your next regular payout and shown separately from your cleaning earnings.',
  thisMonth: 'Tips this month',
  customers: 'Customers who tipped',
  customersValue: (n: number) => (n === 1 ? '1 customer' : `${n} customers`),
  last12: 'Last 12 months',
  open: 'Waiting for payout',
  historyTitle: 'History (12 months)',
  month: 'Month',
  count: 'Tips',
  amount: 'Amount',
  recentTitle: 'Latest tips',
  none: 'No tips yet. Customers can give you a tip after a completed cleaning.',
  loading: 'Loading tips…',
  error: 'The tip statistics could not be loaded.',
  inclTips: (amount: string) => `incl. ${amount} tips`,
  payoutTips: (amount: string) => `of which ${amount} tips`,
};

const pl: typeof de = {
  title: 'Napiwki',
  description: 'Każdy napiwek w 100 % należy do Ciebie – bez prowizji i bez opłat. Napiwki są wypłacane z najbliższą regularną wypłatą i pokazywane osobno od zarobków ze sprzątania.',
  thisMonth: 'Napiwki w tym miesiącu',
  customers: 'Klienci, którzy dali napiwek',
  customersValue: (n: number) =>
    n === 1 ? '1 klient' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? `${n} klienci` : `${n} klientów`,
  last12: 'Ostatnie 12 miesięcy',
  open: 'Czeka na wypłatę',
  historyTitle: 'Historia (12 miesięcy)',
  month: 'Miesiąc',
  count: 'Liczba',
  amount: 'Kwota',
  recentTitle: 'Ostatnie napiwki',
  none: 'Nie otrzymałeś/-aś jeszcze napiwku. Klienci mogą dać napiwek po zakończonym sprzątaniu.',
  loading: 'Ładowanie napiwków…',
  error: 'Nie udało się wczytać statystyk napiwków.',
  inclTips: (amount: string) => `w tym ${amount} napiwków`,
  payoutTips: (amount: string) => `w tym ${amount} napiwków`,
};

export default defineMessages({ de, en, pl });
