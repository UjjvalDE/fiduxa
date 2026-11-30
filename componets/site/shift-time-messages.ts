// Texts for the shift-time card (customer booking detail + cleaner job detail):
// booked vs. actual times, late-start recovery, paid extensions, time log.
// German "du", Polish informal.
import { defineMessages } from '@/lib/i18n/config';

const de = {
  title: 'Zeiten & Anpassungen',
  booked: 'Gebuchte Zeit',
  arrival: 'Tatsächlicher Beginn',
  late: (min: number) => `${min} Min. nach dem gebuchten Beginn`,
  onTime: 'pünktlich',
  withinGrace: (grace: number) => `bis ${grace} Min. – keine Anpassung`,
  recovered: 'Verspäteter Beginn ausgeglichen',
  recoveredValue: (min: number) => `+${min} Min. am Ende – wird nicht berechnet`,
  recoveredValueWorker: (min: number) => `+${min} Min. am Ende – gleiche Bezahlung, nicht berechnet`,
  unrecovered: (min: number) => `${min} Min. konnten wegen eines Folgetermins nicht angehängt werden.`,
  unrecoveredWorker: (min: number, ref: string) => `${min} Min. konnten wegen deines nächsten Auftrags ${ref} nicht angehängt werden.`,
  extension: 'Bezahlte Verlängerung',
  extensionValue: (min: number) => `+${min} Min.`,
  pending: 'Offene Verlängerung',
  pendingProposed: (min: number, who: 'customer' | 'worker') => `+${min} Min. – wartet auf ${who === 'customer' ? 'die Antwort der Kundschaft' : 'die Antwort der Reinigungskraft'}`,
  pendingOpen: (min: number) => `+${min} Min. – angenommen, wartet auf die Zahlung`,
  total: 'Gesamtdauer',
  expectedEnd: 'Voraussichtliches Ende',
  logTitle: 'Verlauf der Zeitänderungen',
  by: { customer: 'Kundschaft', worker: 'Reinigungskraft', admin: 'Büro', system: 'System' },
  log: {
    started: (min: number) => (min > 0 ? `Begonnen (${min} Min. später, keine Anpassung)` : 'Pünktlich begonnen'),
    late_start: (min: number, from: string, to: string) => `Später Beginn: Ende ${from} → ${to} (+${min} Min., nicht berechnet)`,
    extension_requested: (min: number) => `Verlängerung um ${min} Min. angefragt`,
    extension_accepted: (min: number) => `Verlängerung um ${min} Min. angenommen – wartet auf Zahlung`,
    extension_declined: (min: number) => `Verlängerung um ${min} Min. abgelehnt – gebuchte Zeit bleibt`,
    extension_active: (min: number, from: string, to: string) => `Bezahlt: Ende ${from} → ${to} (+${min} Min.)`,
    extension_expired: (min: number) => `Verlängerung um ${min} Min. verfallen – nichts berechnet`,
    extension_withdrawn: (min: number) => `Verlängerung um ${min} Min. zurückgezogen – nichts berechnet`,
  },
};

export type ShiftTimeMessages = typeof de;

const en: ShiftTimeMessages = {
  title: 'Times & adjustments',
  booked: 'Booked time',
  arrival: 'Actual start',
  late: (min) => `${min} min after the booked start`,
  onTime: 'on time',
  withinGrace: (grace) => `up to ${grace} min – no adjustment`,
  recovered: 'Late start made up',
  recoveredValue: (min) => `+${min} min at the end – not charged`,
  recoveredValueWorker: (min) => `+${min} min at the end – same pay, not charged`,
  unrecovered: (min) => `${min} min could not be added because of a following appointment.`,
  unrecoveredWorker: (min, ref) => `${min} min could not be added because of your next job ${ref}.`,
  extension: 'Paid extension',
  extensionValue: (min) => `+${min} min`,
  pending: 'Pending extension',
  pendingProposed: (min, who) => `+${min} min – waiting for ${who === 'customer' ? "the customer's answer" : "the cleaner's answer"}`,
  pendingOpen: (min) => `+${min} min – accepted, waiting for payment`,
  total: 'Total duration',
  expectedEnd: 'Expected end',
  logTitle: 'History of time changes',
  by: { customer: 'Customer', worker: 'Cleaner', admin: 'Office', system: 'System' },
  log: {
    started: (min) => (min > 0 ? `Started (${min} min later, no adjustment)` : 'Started on time'),
    late_start: (min, from, to) => `Late start: end ${from} → ${to} (+${min} min, not charged)`,
    extension_requested: (min) => `Extension of ${min} min requested`,
    extension_accepted: (min) => `Extension of ${min} min accepted – waiting for payment`,
    extension_declined: (min) => `Extension of ${min} min declined – booked time stays`,
    extension_active: (min, from, to) => `Paid: end ${from} → ${to} (+${min} min)`,
    extension_expired: (min) => `Extension of ${min} min lapsed – nothing charged`,
    extension_withdrawn: (min) => `Extension of ${min} min withdrawn – nothing charged`,
  },
};

const pl: ShiftTimeMessages = {
  title: 'Godziny i zmiany',
  booked: 'Zarezerwowany czas',
  arrival: 'Faktyczny początek',
  late: (min) => `${min} min po zarezerwowanym początku`,
  onTime: 'punktualnie',
  withinGrace: (grace) => `do ${grace} min – bez zmian`,
  recovered: 'Spóźniony początek wyrównany',
  recoveredValue: (min) => `+${min} min na końcu – bez opłaty`,
  recoveredValueWorker: (min) => `+${min} min na końcu – to samo wynagrodzenie, bez opłaty`,
  unrecovered: (min) => `${min} min nie można było dodać z powodu kolejnego terminu.`,
  unrecoveredWorker: (min, ref) => `${min} min nie można było dodać z powodu Twojego kolejnego zlecenia ${ref}.`,
  extension: 'Opłacone przedłużenie',
  extensionValue: (min) => `+${min} min`,
  pending: 'Oczekujące przedłużenie',
  pendingProposed: (min, who) => `+${min} min – czeka na odpowiedź ${who === 'customer' ? 'klienta' : 'osoby sprzątającej'}`,
  pendingOpen: (min) => `+${min} min – zaakceptowane, czeka na płatność`,
  total: 'Łączny czas',
  expectedEnd: 'Przewidywane zakończenie',
  logTitle: 'Historia zmian czasu',
  by: { customer: 'Klient', worker: 'Osoba sprzątająca', admin: 'Biuro', system: 'System' },
  log: {
    started: (min) => (min > 0 ? `Rozpoczęto (${min} min później, bez zmian)` : 'Rozpoczęto punktualnie'),
    late_start: (min, from, to) => `Późny początek: koniec ${from} → ${to} (+${min} min, bez opłaty)`,
    extension_requested: (min) => `Poproszono o przedłużenie o ${min} min`,
    extension_accepted: (min) => `Przedłużenie o ${min} min zaakceptowane – czeka na płatność`,
    extension_declined: (min) => `Przedłużenie o ${min} min odrzucone – czas bez zmian`,
    extension_active: (min, from, to) => `Opłacone: koniec ${from} → ${to} (+${min} min)`,
    extension_expired: (min) => `Przedłużenie o ${min} min wygasło – nic nie naliczono`,
    extension_withdrawn: (min) => `Przedłużenie o ${min} min wycofane – nic nie naliczono`,
  },
};

const shiftTimeMessages = defineMessages({ de, en, pl });
export default shiftTimeMessages;
