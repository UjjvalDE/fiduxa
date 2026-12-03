// Fiduxa Rewards texts used outside the rewards page: checkout choice,
// referral landing (/ref/[code]) and the invitation code at sign-up.
import { defineMessages } from '@/lib/i18n/config';

const num = (tag: string) => (n: number) => n.toLocaleString(tag);
const deN = num('de-DE');
const enN = num('en-GB');
const plN = num('pl-PL');

/** Polish plural: 1 punkt, 2–4 punkty, 5+ punktów (12–14 punktów) */
export const plPoints = (n: number) => {
  const abs = Math.abs(n);
  const word =
    abs === 1 ? 'punkt' : abs % 10 >= 2 && abs % 10 <= 4 && (abs % 100 < 12 || abs % 100 > 14) ? 'punkty' : 'punktów';
  return `${plN(n)} ${word}`;
};

const de = {
  /** "1 Punkt" / "1.200 Punkte" */
  points: (n: number) => `${deN(n)} ${Math.abs(n) === 1 ? 'Punkt' : 'Punkte'}`,
  checkout: {
    title: 'Fiduxa Rewards',
    balance: (points: string) => `Dein Guthaben: ${points}`,
    use: 'Punkte einlösen',
    useDetail: (points: string, euro: string) => `${points} einlösen – du sparst ${euro}`,
    remaining: (points: string) => `Danach noch übrig: ${points}`,
    chooseTitle: 'Wähle deinen Rabatt',
    chooseHint: 'Punkte und Angebot lassen sich nicht kombinieren – du entscheidest.',
    optionPromotion: (label: string) => label,
    optionPromotionGeneric: 'Aktuelles Angebot',
    optionPoints: 'Treuepunkte',
    optionPointsDetail: (points: string) => `${points} einlösen`,
    better: 'Mehr Rabatt',
    equal: 'Gleich viel Rabatt',
    applied: (points: string, euro: string) => `${points} eingelöst: −${euro}`,
    reservedNote: 'Die Punkte werden mit der Buchung reserviert. Wird die Buchung storniert, bekommst du sie zurück.',
    loginHint: 'Melde dich an, um deine Fiduxa-Rewards-Punkte einzulösen.',
    reasons: {
      no_points: 'Du hast noch keine Punkte. Mit jeder abgeschlossenen Reinigung sammelst du automatisch.',
      below_minimum: (min: string, have: string) => `Ab ${min.replace(/Punkte$/, 'Punkten')} einlösbar – du hast ${have}.`,
      price_too_low: (min: string, pct: string) => `Für diesen Preis lohnt sich das Einlösen noch nicht: mindestens ${min}, höchstens ${pct} % des Reinigungspreises.`,
      service: 'Für diese Leistung können keine Punkte eingelöst werden.',
      suspended: 'Dein Rewards-Konto ist gerade pausiert. Bei Fragen melde dich gern bei uns.',
    },
    maxNote: (pct: string) => `Höchstens ${pct} % des Reinigungspreises`,
    updating: 'Preis wird aktualisiert…',
  },
  landing: {
    metaTitle: 'Du wurdest eingeladen',
    checking: 'Einladung wird geprüft…',
    eyebrow: 'Fiduxa Rewards',
    title: 'Du wurdest eingeladen!',
    bonus: (n: number) => `${deN(n)} Bonuspunkte nach deiner ersten Reinigung`,
    text: 'Erstelle dein Konto und buche deine erste Reinigung in Berlin – Festpreis, geprüfte Reinigungskräfte, online in wenigen Minuten. Schau dir auch das aktuelle Willkommensangebot an.',
    steps: ['Konto erstellen', 'Erste Reinigung buchen', 'Bonuspunkte erhalten, sobald die Reinigung abgeschlossen und bezahlt ist'],
    saved: (days: number) => `Deine Einladung ist gespeichert – sie gilt ${days} Tage für eine Registrierung auf diesem Gerät.`,
    register: 'Konto erstellen',
    book: 'Reinigung buchen',
    invalidTitle: 'Diese Einladung ist leider nicht gültig',
    invalidText: 'Der Link ist vielleicht unvollständig oder nicht mehr aktiv. Du kannst Fiduxa natürlich trotzdem nutzen.',
    home: 'Zur Startseite',
    error: 'Die Einladung konnte gerade nicht geprüft werden.',
    retry: 'Erneut versuchen',
  },
  signup: {
    label: 'Einladungscode',
    hint: 'Hat dich jemand eingeladen? Gib den Code hier ein.',
    fromLink: 'Deine Einladung wird bei der Registrierung berücksichtigt.',
    invalid: 'Bitte prüfe den Einladungscode (nur Buchstaben und Zahlen).',
  },
};

export type RewardsSharedMessages = typeof de;

const en: RewardsSharedMessages = {
  points: (n) => `${enN(n)} ${Math.abs(n) === 1 ? 'point' : 'points'}`,
  checkout: {
    title: 'Fiduxa Rewards',
    balance: (points) => `Your balance: ${points}`,
    use: 'Use points',
    useDetail: (points, euro) => `Use ${points} – you save ${euro}`,
    remaining: (points) => `Left afterwards: ${points}`,
    chooseTitle: 'Choose your discount',
    chooseHint: "Points and the offer can't be combined – you decide.",
    optionPromotion: (label) => label,
    optionPromotionGeneric: 'Current offer',
    optionPoints: 'Reward points',
    optionPointsDetail: (points) => `Use ${points}`,
    better: 'Bigger discount',
    equal: 'Same discount',
    applied: (points, euro) => `${points} used: −${euro}`,
    reservedNote: 'Your points are reserved with the booking. If the booking is cancelled, you get them back.',
    loginHint: 'Log in to use your Fiduxa Rewards points.',
    reasons: {
      no_points: "You don't have any points yet. You collect them automatically with every completed cleaning.",
      below_minimum: (min, have) => `Can be used from ${min} – you have ${have}.`,
      price_too_low: (min, pct) => `This price is too low to use points: at least ${min}, at most ${pct} % of the cleaning price.`,
      service: "Points can't be used for this service.",
      suspended: 'Your rewards account is paused at the moment. Please contact us if you have questions.',
    },
    maxNote: (pct) => `At most ${pct} % of the cleaning price`,
    updating: 'Updating price…',
  },
  landing: {
    metaTitle: "You've been invited",
    checking: 'Checking your invitation…',
    eyebrow: 'Fiduxa Rewards',
    title: "You've been invited!",
    bonus: (n) => `${enN(n)} bonus ${Math.abs(n) === 1 ? 'point' : 'points'} after your first cleaning`,
    text: 'Create your account and book your first cleaning in Berlin – fixed price, vetted cleaners, online in a few minutes. Also check out the current welcome offer.',
    steps: ['Create your account', 'Book your first cleaning', 'Get your bonus points once the cleaning is completed and paid'],
    saved: (days) => `Your invitation is saved – it is valid for ${days} days for a sign-up on this device.`,
    register: 'Create account',
    book: 'Book a cleaning',
    invalidTitle: 'Sorry, this invitation is not valid',
    invalidText: 'The link may be incomplete or no longer active. You can of course still use Fiduxa.',
    home: 'Go to the homepage',
    error: 'We could not check the invitation right now.',
    retry: 'Try again',
  },
  signup: {
    label: 'Invitation code',
    hint: 'Did someone invite you? Enter the code here.',
    fromLink: 'Your invitation will be applied when you sign up.',
    invalid: 'Please check the invitation code (letters and numbers only).',
  },
};

const pl: RewardsSharedMessages = {
  points: (n) => plPoints(n),
  checkout: {
    title: 'Fiduxa Rewards',
    balance: (points) => `Twoje saldo: ${points}`,
    use: 'Wykorzystaj punkty',
    useDetail: (points, euro) => `Wykorzystaj ${points} – oszczędzasz ${euro}`,
    remaining: (points) => `Pozostanie: ${points}`,
    chooseTitle: 'Wybierz swój rabat',
    chooseHint: 'Punktów i oferty nie można łączyć – decyzja należy do Ciebie.',
    optionPromotion: (label) => label,
    optionPromotionGeneric: 'Aktualna oferta',
    optionPoints: 'Punkty lojalnościowe',
    optionPointsDetail: (points) => `Wykorzystaj ${points}`,
    better: 'Większy rabat',
    equal: 'Taki sam rabat',
    applied: (points, euro) => `Wykorzystano ${points}: −${euro}`,
    reservedNote: 'Punkty zostaną zarezerwowane wraz z rezerwacją. Jeśli rezerwacja zostanie anulowana, odzyskasz je.',
    loginHint: 'Zaloguj się, aby wykorzystać punkty Fiduxa Rewards.',
    reasons: {
      no_points: 'Nie masz jeszcze punktów. Zbierasz je automatycznie przy każdym zakończonym sprzątaniu.',
      below_minimum: (min, have) => `Można wykorzystać od ${min} – masz ${have}.`,
      price_too_low: (min, pct) => `Przy tej cenie nie można jeszcze wykorzystać punktów: minimum ${min}, maksymalnie ${pct} % ceny sprzątania.`,
      service: 'Przy tej usłudze nie można wykorzystać punktów.',
      suspended: 'Twoje konto Rewards jest obecnie wstrzymane. W razie pytań skontaktuj się z nami.',
    },
    maxNote: (pct) => `Maksymalnie ${pct} % ceny sprzątania`,
    updating: 'Aktualizacja ceny…',
  },
  landing: {
    metaTitle: 'Masz zaproszenie',
    checking: 'Sprawdzamy zaproszenie…',
    eyebrow: 'Fiduxa Rewards',
    title: 'Masz zaproszenie!',
    bonus: (n) => `${plPoints(n)} bonusowych po pierwszym sprzątaniu`,
    text: 'Załóż konto i zamów pierwsze sprzątanie w Berlinie – stała cena, sprawdzone osoby sprzątające, online w kilka minut. Sprawdź też aktualną ofertę powitalną.',
    steps: ['Załóż konto', 'Zamów pierwsze sprzątanie', 'Otrzymaj punkty bonusowe, gdy sprzątanie zostanie zakończone i opłacone'],
    saved: (days) => `Twoje zaproszenie zostało zapisane – jest ważne przez ${days} dni przy rejestracji na tym urządzeniu.`,
    register: 'Załóż konto',
    book: 'Zamów sprzątanie',
    invalidTitle: 'Niestety to zaproszenie jest nieważne',
    invalidText: 'Link może być niekompletny lub już nieaktywny. Oczywiście nadal możesz korzystać z Fiduxa.',
    home: 'Strona główna',
    error: 'Nie udało się teraz sprawdzić zaproszenia.',
    retry: 'Spróbuj ponownie',
  },
  signup: {
    label: 'Kod zaproszenia',
    hint: 'Ktoś Cię zaprosił? Wpisz tutaj kod.',
    fromLink: 'Twoje zaproszenie zostanie uwzględnione przy rejestracji.',
    invalid: 'Sprawdź kod zaproszenia (tylko litery i cyfry).',
  },
};

export default defineMessages({ de, en, pl });
