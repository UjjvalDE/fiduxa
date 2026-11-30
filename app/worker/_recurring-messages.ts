// Texts for recurring plans in the cleaner portal (job page + calendar)
import { defineMessages } from '@/lib/i18n/config';

const de = {
  title: 'Wiederkehrender Einsatz',
  rhythm: {
    weekly: 'Jede Woche',
    biweekly: 'Alle 2 Wochen',
    monthly: 'Alle 4 Wochen',
  } as Record<string, string>,
  regular: 'Du bist die feste Reinigungskraft: Die nächsten Termine bekommst du direkt.',
  notRegular: 'Die nächsten Termine sind geplant, aber noch nicht fest. Sie werden etwa 2 Wochen vorher als Aufträge freigegeben.',
  paused: (until: string | null) => (until ? `Pausiert bis ${until}.` : 'Von der Kundin / dem Kunden pausiert.'),
  ended: 'Dieser Putzplan ist beendet.',
  pending: 'Der Putzplan startet, sobald dieser Termin bestätigt und bezahlt ist.',
  upcoming: 'Nächste Termine',
  none: 'Keine weiteren Termine geplant.',
  kind: {
    mine: 'Dein Auftrag',
    planned: 'Geplant',
    open: 'Noch offen',
    other: 'Andere Reinigungskraft',
  } as Record<string, string>,
  planned: 'Geplant',
  plannedHint: 'Gestrichelt: geplante Termine aus deinen Putzplänen – noch nicht fest.',
  plannedTitle: (rhythm: string) => `Geplant · ${rhythm}`,
};

const en: typeof de = {
  title: 'Recurring job',
  rhythm: {
    weekly: 'Every week',
    biweekly: 'Every 2 weeks',
    monthly: 'Every 4 weeks',
  },
  regular: 'You are the regular cleaner: the next dates come to you directly.',
  notRegular: 'The next dates are planned but not fixed yet. They are released as jobs about 2 weeks ahead.',
  paused: (until) => (until ? `Paused until ${until}.` : 'Paused by the customer.'),
  ended: 'This cleaning plan has ended.',
  pending: 'The cleaning plan starts once this appointment is confirmed and paid.',
  upcoming: 'Next dates',
  none: 'No further dates planned.',
  kind: {
    mine: 'Your job',
    planned: 'Planned',
    open: 'Still open',
    other: 'Another cleaner',
  },
  planned: 'Planned',
  plannedHint: 'Dashed: planned dates from your cleaning plans – not fixed yet.',
  plannedTitle: (rhythm) => `Planned · ${rhythm}`,
};

const pl: typeof de = {
  title: 'Zlecenie cykliczne',
  rhythm: {
    weekly: 'Co tydzień',
    biweekly: 'Co 2 tygodnie',
    monthly: 'Co 4 tygodnie',
  },
  regular: 'Jesteś stałą osobą sprzątającą: kolejne terminy dostaniesz bezpośrednio.',
  notRegular: 'Kolejne terminy są zaplanowane, ale jeszcze nie stałe. Zostaną udostępnione jako zlecenia ok. 2 tygodnie wcześniej.',
  paused: (until) => (until ? `Wstrzymane do ${until}.` : 'Wstrzymane przez klienta.'),
  ended: 'Ten plan sprzątania został zakończony.',
  pending: 'Plan sprzątania zacznie się, gdy ten termin zostanie potwierdzony i opłacony.',
  upcoming: 'Kolejne terminy',
  none: 'Brak kolejnych zaplanowanych terminów.',
  kind: {
    mine: 'Twoje zlecenie',
    planned: 'Zaplanowane',
    open: 'Jeszcze otwarte',
    other: 'Inna osoba sprzątająca',
  },
  planned: 'Zaplanowane',
  plannedHint: 'Przerywana linia: zaplanowane terminy z Twoich planów sprzątania – jeszcze nie stałe.',
  plannedTitle: (rhythm) => `Zaplanowane · ${rhythm}`,
};

const recurringMessages = defineMessages({ de, en, pl });
export default recurringMessages;
