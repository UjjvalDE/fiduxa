// Cleaner portal: "Kundschaft bewerten" card on a completed job (internal
// rating of the customer). German "du", Polish informal "Ty".
import { defineMessages } from '@/lib/i18n/config';

const de = {
  title: 'Kundschaft bewerten',
  intro: 'Wie lief die Zusammenarbeit mit der Kundschaft? Deine Bewertung ist intern – die Kundschaft sieht sie nicht.',
  stars: 'Deine Bewertung (1 bis 5 Sterne)',
  comment: 'Kommentar (optional)',
  commentHint: (max: number) => `Höchstens ${max} Zeichen. Nur für unser Team sichtbar.`,
  ratingRequired: 'Bitte wähle 1 bis 5 Sterne.',
  submit: 'Bewertung senden',
  sending: 'Wird gesendet …',
  saved: 'Danke! Deine Bewertung wurde gespeichert.',
  savedAt: (date: string) => `Bewertet am ${date}`,
  alreadyRated: 'Du hast diese Kundschaft für diesen Einsatz bereits bewertet.',
  internal: 'Intern – wird der Kundschaft nicht angezeigt.',
};

const en: typeof de = {
  title: 'Rate the customer',
  intro: 'How did it go with the customer? Your rating is internal – the customer does not see it.',
  stars: 'Your rating (1 to 5 stars)',
  comment: 'Comment (optional)',
  commentHint: (max) => `At most ${max} characters. Only visible to our team.`,
  ratingRequired: 'Please choose 1 to 5 stars.',
  submit: 'Send rating',
  sending: 'Sending …',
  saved: 'Thank you! Your rating has been saved.',
  savedAt: (date) => `Rated on ${date}`,
  alreadyRated: 'You have already rated this customer for this job.',
  internal: 'Internal – not shown to the customer.',
};

const pl: typeof de = {
  title: 'Oceń klienta',
  intro: 'Jak przebiegła współpraca z klientem? Twoja ocena jest wewnętrzna – klient jej nie widzi.',
  stars: 'Twoja ocena (od 1 do 5 gwiazdek)',
  comment: 'Komentarz (opcjonalnie)',
  commentHint: (max) => `Maksymalnie ${max} znaków. Widoczny tylko dla naszego zespołu.`,
  ratingRequired: 'Wybierz od 1 do 5 gwiazdek.',
  submit: 'Wyślij ocenę',
  sending: 'Wysyłanie …',
  saved: 'Dziękujemy! Twoja ocena została zapisana.',
  savedAt: (date) => `Oceniono ${date}`,
  alreadyRated: 'Ten klient został już przez Ciebie oceniony za to zlecenie.',
  internal: 'Wewnętrzne – klient tego nie widzi.',
};

export default defineMessages({ de, en, pl });
