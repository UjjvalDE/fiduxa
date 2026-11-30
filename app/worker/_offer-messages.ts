// Texts for job offers: direct assignments the cleaner has to confirm
// ("Angebot für dich – bitte bestätigen").
import { defineMessages } from '@/lib/i18n/config';

const de = {
  title: 'Angebot für dich – bitte bestätigen',
  intro: (n: number) =>
    n === 1
      ? 'Wir möchten dir diesen Auftrag geben. Er ist erst fest, wenn du ihn annimmst.'
      : `Wir möchten dir ${n} Aufträge geben. Sie sind erst fest, wenn du sie annimmst.`,
  deadline: (time: string, mins: number) =>
    mins < 120 ? `Bitte bis ${time} Uhr antworten (noch ${mins} Min.)` : `Bitte bis ${time} Uhr antworten`,
  deadlineDay: (day: string, time: string) => `Bitte bis ${day}, ${time} Uhr antworten`,
  afterDeadline: 'Ohne Antwort geben wir den Auftrag an jemand anderen weiter.',
  fromOffice: 'Vom Büro für dich ausgewählt',
  recurring: 'Regelmäßiger Putzplan: Wenn du annimmst und die Kundin / der Kunde dich wieder möchte, bekommst du die Folgetermine direkt – ohne neue Bestätigung.',
  reassignment: 'Eine andere Reinigungskraft ist noch eingeplant, bis du annimmst.',
  accept: 'Annehmen',
  decline: 'Ablehnen',
  acceptAria: (when: string, time: string) => `Angebot am ${when}, ${time} annehmen`,
  declineAria: (when: string, time: string) => `Angebot am ${when}, ${time} ablehnen`,
  declineQuestion: 'Wirklich ablehnen? Der Auftrag geht dann sofort an jemand anderen.',
  declineConfirm: 'Ja, ablehnen',
  declineCancel: 'Zurück',
  accepted: 'Angenommen – der Auftrag steht jetzt in deinem Kalender.',
  declined: 'Abgelehnt. Danke für die schnelle Antwort!',
  expired: 'Die Zeit zum Bestätigen ist abgelaufen – der Auftrag wurde weitergegeben.',
  gone: 'Dieses Angebot gibt es nicht mehr.',
  closed: 'Dieser Auftrag kann nicht mehr angenommen werden.',
};

type Messages = typeof de;

const en: Messages = {
  title: 'Job offer for you – please confirm',
  intro: (n) =>
    n === 1
      ? 'We would like to give you this job. It is only fixed once you accept it.'
      : `We would like to give you ${n} jobs. They are only fixed once you accept them.`,
  deadline: (time, mins) => (mins < 120 ? `Please answer by ${time} (${mins} min left)` : `Please answer by ${time}`),
  deadlineDay: (day, time) => `Please answer by ${day}, ${time}`,
  afterDeadline: 'Without an answer we pass the job on to someone else.',
  fromOffice: 'Picked for you by the office',
  recurring: 'Regular cleaning plan: if you accept and the customer wants you again, you get the next appointments directly – no new confirmation.',
  reassignment: 'Another cleaner stays planned until you accept.',
  accept: 'Accept',
  decline: 'Decline',
  acceptAria: (when, time) => `Accept the offer on ${when}, ${time}`,
  declineAria: (when, time) => `Decline the offer on ${when}, ${time}`,
  declineQuestion: 'Really decline? The job then goes to someone else right away.',
  declineConfirm: 'Yes, decline',
  declineCancel: 'Back',
  accepted: 'Accepted – the job is now in your calendar.',
  declined: 'Declined. Thanks for the quick answer!',
  expired: 'The time to confirm has run out – the job was passed on.',
  gone: 'This offer no longer exists.',
  closed: 'This job can no longer be accepted.',
};

const pl: Messages = {
  title: 'Oferta dla Ciebie – prosimy o potwierdzenie',
  intro: (n) =>
    n === 1
      ? 'Chcemy przekazać Ci to zlecenie. Będzie ostateczne dopiero, gdy je przyjmiesz.'
      : `Chcemy przekazać Ci ${n} ${n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "zlecenia" : "zleceń"}. Będą ostateczne dopiero, gdy je przyjmiesz.`,
  deadline: (time, mins) => (mins < 120 ? `Odpowiedz do ${time} (zostało ${mins} min)` : `Odpowiedz do ${time}`),
  deadlineDay: (day, time) => `Odpowiedz do ${day}, ${time}`,
  afterDeadline: 'Bez odpowiedzi przekażemy zlecenie komuś innemu.',
  fromOffice: 'Wybrane dla Ciebie przez biuro',
  recurring: 'Regularny plan sprzątania: jeśli przyjmiesz, a klient będzie chciał Cię ponownie, kolejne terminy dostaniesz bezpośrednio – bez nowego potwierdzenia.',
  reassignment: 'Inna osoba pozostaje zaplanowana, dopóki nie przyjmiesz.',
  accept: 'Przyjmij',
  decline: 'Odrzuć',
  acceptAria: (when, time) => `Przyjmij ofertę ${when}, ${time}`,
  declineAria: (when, time) => `Odrzuć ofertę ${when}, ${time}`,
  declineQuestion: 'Na pewno odrzucić? Zlecenie od razu trafi do kogoś innego.',
  declineConfirm: 'Tak, odrzuć',
  declineCancel: 'Wróć',
  accepted: 'Przyjęte – zlecenie jest teraz w Twoim kalendarzu.',
  declined: 'Odrzucone. Dziękujemy za szybką odpowiedź!',
  expired: 'Czas na potwierdzenie minął – zlecenie zostało przekazane dalej.',
  gone: 'Ta oferta już nie istnieje.',
  closed: 'Tego zlecenia nie można już przyjąć.',
};

const offerMessages = defineMessages({ de, en, pl });
export default offerMessages;
