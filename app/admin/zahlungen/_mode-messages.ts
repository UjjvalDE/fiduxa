import { defineMessages } from '@/lib/i18n/config';

// Payment mode switch (Admin → Zahlungen) + the demo banner in the admin shell
const de = {
  title: 'Zahlungsmodus',
  live: 'LIVE – echtes Geld',
  demo: 'DEMO – Testgeld',
  liveText: 'Kundinnen und Kunden bezahlen mit echtem Geld über Mollie (Live-Schlüssel).',
  demoText: 'Mollie läuft im Testmodus (Test-Schlüssel): Es fließt kein echtes Geld.',
  scope: 'Betrifft alle Online-Zahlungen über Mollie (Buchungen, Gutscheine, Trinkgelder, Nachzahlungen). Barzahlung bleibt unverändert.',
  switchLabel: 'Demo-Modus (Testgeld)',
  openOrders: (n: number) =>
    n === 1
      ? '1 Zahlung läuft gerade – sie wird im bisherigen Modus abgeschlossen.'
      : `${n} Zahlungen laufen gerade – sie werden im bisherigen Modus abgeschlossen.`,
  keysMissing: {
    live: 'Der Mollie-Live-Schlüssel fehlt (MOLLIE_LIVE_KEY in server/.env) – LIVE ist nicht verfügbar.',
    sandbox: 'Der Mollie-Test-Schlüssel fehlt (MOLLIE_DEMO_KEY in server/.env) – DEMO ist nicht verfügbar.',
  },
  noLiveHint: 'Ohne Mollie-Live-Schlüssel ist dies eine reine Testumgebung – Rechnungen und Vergütung laufen normal.',
  noWebhookHint: 'Mollie kann den Webhook nicht erreichen (keine öffentliche https-Adresse / MOLLIE_WEBHOOK_URL) – Zahlungen werden nur beim Zurückkehren geprüft.',
  toDemoTitle: 'In den Demo-Modus wechseln?',
  toDemo: [
    'Mollie läuft im Testmodus: Auf der Bezahlseite wird jede Zahlung nur simuliert – echte Zahlungen sind nicht möglich.',
    'Es fließt kein echtes Geld.',
    'Rechnungen erhalten TEST-Nummern (TEST-JJJJ-NNNNNN) und sind als Testrechnung gekennzeichnet.',
    'Aus diesen Buchungen entsteht keine Vergütung für Reinigungskräfte.',
    'Mit Testgeld gekaufte Gutscheine funktionieren nicht mehr, sobald wieder auf LIVE geschaltet wird.',
  ],
  toDemoConfirm: 'Demo-Modus aktivieren',
  toLiveTitle: 'Auf LIVE (echtes Geld) wechseln?',
  toLive: [
    'Ab sofort wird wieder mit echtem Geld bezahlt.',
    'Zahlungen, die im Demo-Modus begonnen wurden, werden als Demo abgeschlossen.',
  ],
  toLiveConfirm: 'LIVE aktivieren',
  cancel: 'Abbrechen',
  savedDemo: 'Demo-Modus ist aktiv – Zahlungen laufen mit Testgeld.',
  savedLive: 'LIVE ist aktiv – Zahlungen laufen mit echtem Geld.',
  errKeys: 'Für diesen Modus ist kein Mollie-Schlüssel hinterlegt.',
  error: 'Umschalten fehlgeschlagen.',
  loadError: 'Zahlungsmodus konnte nicht geladen werden.',
  banner: 'DEMO-MODUS: Zahlungen laufen mit Testgeld – keine echten Einnahmen',
  bannerLink: 'Zahlungsmodus ändern',
  testPayment: 'TEST',
  testPaymentHint: 'Im Demo-Modus (Mollie-Testmodus) bezahlt – keine echte Einnahme.',
};

const en: typeof de = {
  title: 'Payment mode',
  live: 'LIVE – real money',
  demo: 'DEMO – test money',
  liveText: 'Customers pay with real money via Mollie (live key).',
  demoText: 'Mollie runs in test mode (test key): no real money moves.',
  scope: 'Affects all online payments via Mollie (bookings, gift cards, tips, additional payments). Cash payments are unchanged.',
  switchLabel: 'Demo mode (test money)',
  openOrders: (n: number) =>
    n === 1
      ? '1 payment is in progress – it will be completed in the previous mode.'
      : `${n} payments are in progress – they will be completed in the previous mode.`,
  keysMissing: {
    live: 'The Mollie live key is missing (MOLLIE_LIVE_KEY in server/.env) – LIVE is not available.',
    sandbox: 'The Mollie test key is missing (MOLLIE_DEMO_KEY in server/.env) – DEMO is not available.',
  },
  noLiveHint: 'Without a Mollie live key this is a pure test environment – invoices and cleaner pay work as usual.',
  noWebhookHint: 'Mollie cannot reach the webhook (no public https address / MOLLIE_WEBHOOK_URL) – payments are only checked when customers return.',
  toDemoTitle: 'Switch to demo mode?',
  toDemo: [
    'Mollie runs in test mode: every payment on the payment page is only simulated – real payments are not possible.',
    'No real money moves.',
    'Invoices get TEST numbers (TEST-YYYY-NNNNNN) and are marked as test invoices.',
    'These bookings do not create any pay for cleaners.',
    'Gift cards bought with test money stop working as soon as you switch back to LIVE.',
  ],
  toDemoConfirm: 'Enable demo mode',
  toLiveTitle: 'Switch to LIVE (real money)?',
  toLive: ['From now on, payments use real money again.', 'Payments started in demo mode will be completed as demo.'],
  toLiveConfirm: 'Enable LIVE',
  cancel: 'Cancel',
  savedDemo: 'Demo mode is on – payments use test money.',
  savedLive: 'LIVE is on – payments use real money.',
  errKeys: 'No Mollie key is configured for this mode.',
  error: 'Switching failed.',
  loadError: 'Could not load the payment mode.',
  banner: 'DEMO MODE: payments use test money – no real revenue',
  bannerLink: 'Change payment mode',
  testPayment: 'TEST',
  testPaymentHint: 'Paid in demo mode (Mollie test mode) – not real revenue.',
};

const pl: typeof de = {
  title: 'Tryb płatności',
  live: 'LIVE – prawdziwe pieniądze',
  demo: 'DEMO – pieniądze testowe',
  liveText: 'Klienci płacą prawdziwymi pieniędzmi przez Mollie (klucz live).',
  demoText: 'Mollie działa w trybie testowym (klucz testowy): żadne prawdziwe pieniądze nie są przelewane.',
  scope: 'Dotyczy wszystkich płatności online przez Mollie (rezerwacje, karty podarunkowe, napiwki, dopłaty). Gotówka pozostaje bez zmian.',
  switchLabel: 'Tryb demo (pieniądze testowe)',
  openOrders: (n: number) =>
    n === 1
      ? '1 płatność jest w toku – zostanie zakończona w dotychczasowym trybie.'
      : `Płatności w toku: ${n} – zostaną zakończone w dotychczasowym trybie.`,
  keysMissing: {
    live: 'Brak klucza live Mollie (MOLLIE_LIVE_KEY w server/.env) – LIVE jest niedostępny.',
    sandbox: 'Brak klucza testowego Mollie (MOLLIE_DEMO_KEY w server/.env) – DEMO jest niedostępny.',
  },
  noLiveHint: 'Bez klucza live Mollie jest to wyłącznie środowisko testowe – faktury i wynagrodzenia działają normalnie.',
  noWebhookHint: 'Mollie nie może dotrzeć do webhooka (brak publicznego adresu https / MOLLIE_WEBHOOK_URL) – płatności są sprawdzane tylko po powrocie klienta.',
  toDemoTitle: 'Przełączyć na tryb demo?',
  toDemo: [
    'Mollie działa w trybie testowym: każda płatność na stronie płatności jest tylko symulowana – prawdziwe płatności nie są możliwe.',
    'Żadne prawdziwe pieniądze nie są przelewane.',
    'Faktury otrzymują numery TEST (TEST-RRRR-NNNNNN) i są oznaczone jako faktury testowe.',
    'Z tych rezerwacji nie powstaje wynagrodzenie dla osób sprzątających.',
    'Karty podarunkowe kupione za pieniądze testowe przestaną działać po powrocie do trybu LIVE.',
  ],
  toDemoConfirm: 'Włącz tryb demo',
  toLiveTitle: 'Przełączyć na LIVE (prawdziwe pieniądze)?',
  toLive: ['Od teraz płatności znów odbywają się prawdziwymi pieniędzmi.', 'Płatności rozpoczęte w trybie demo zostaną zakończone jako demo.'],
  toLiveConfirm: 'Włącz LIVE',
  cancel: 'Anuluj',
  savedDemo: 'Tryb demo jest aktywny – płatności odbywają się pieniędzmi testowymi.',
  savedLive: 'LIVE jest aktywny – płatności odbywają się prawdziwymi pieniędzmi.',
  errKeys: 'Dla tego trybu nie skonfigurowano klucza Mollie.',
  error: 'Przełączenie nie powiodło się.',
  loadError: 'Nie udało się wczytać trybu płatności.',
  banner: 'TRYB DEMO: płatności odbywają się pieniędzmi testowymi – brak prawdziwych przychodów',
  bannerLink: 'Zmień tryb płatności',
  testPayment: 'TEST',
  testPaymentHint: 'Opłacono w trybie demo (tryb testowy Mollie) – to nie jest prawdziwy przychód.',
};

export default defineMessages({ de, en, pl });
