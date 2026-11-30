import { defineMessages } from '@/lib/i18n/config';

// Payment mode switch (Admin → Zahlungen) + the demo banner in the admin shell
const de = {
  title: 'Zahlungsmodus',
  live: 'LIVE – echtes Geld',
  demo: 'DEMO – Testgeld',
  liveText: 'Kundinnen und Kunden bezahlen mit echtem Geld über PayPal.',
  demoText: 'PayPal läuft in der Sandbox: Es fließt kein echtes Geld.',
  scope: 'Betrifft nur PayPal-Zahlungen (Buchungen und Gutscheine). Karte (Stripe) und Barzahlung bleiben unverändert.',
  switchLabel: 'Demo-Modus (Testgeld)',
  openOrders: (n: number) =>
    n === 1
      ? '1 Zahlung läuft gerade – sie wird im bisherigen Modus abgeschlossen.'
      : `${n} Zahlungen laufen gerade – sie werden im bisherigen Modus abgeschlossen.`,
  keysMissing: {
    live: 'Live-Schlüssel fehlen (PAYPAL_CLIENT_ID / PAYPAL_SECRET_KEY in server/.env) – LIVE ist nicht verfügbar.',
    sandbox: 'Sandbox-Schlüssel fehlen (PAYPALAPIKEY / PAYPALSECRET_KEY in server/.env) – DEMO ist nicht verfügbar.',
  },
  noLiveHint: 'Ohne Live-Schlüssel ist dies eine reine Testumgebung – Rechnungen und Vergütung laufen normal.',
  noWebhookHint: 'Für die Sandbox ist kein PayPal-Webhook (PAYPAL_WEBHOOK_ID_SANDBOX) hinterlegt.',
  toDemoTitle: 'In den Demo-Modus wechseln?',
  toDemo: [
    'Kundinnen und Kunden können nur noch mit PayPal-Testkonten (Sandbox) bezahlen – echte PayPal-Konten funktionieren nicht.',
    'Es fließt kein echtes Geld.',
    'Rechnungen erhalten TEST-Nummern (TEST-JJJJ-NNNNNN) und sind als Testrechnung gekennzeichnet.',
    'Aus diesen Buchungen entsteht keine Vergütung für Reinigungskräfte.',
    'Mit Testgeld gekaufte Gutscheine funktionieren nicht mehr, sobald wieder auf LIVE geschaltet wird.',
    'PayPal-Auszahlungen an Reinigungskräfte sind gesperrt, solange der Demo-Modus aktiv ist.',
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
  errKeys: 'Für diesen Modus sind keine PayPal-Schlüssel hinterlegt.',
  error: 'Umschalten fehlgeschlagen.',
  loadError: 'Zahlungsmodus konnte nicht geladen werden.',
  banner: 'DEMO-MODUS: Zahlungen laufen mit Testgeld – keine echten Einnahmen',
  bannerLink: 'Zahlungsmodus ändern',
  testPayment: 'TEST',
  testPaymentHint: 'Im Demo-Modus mit Testgeld (PayPal-Sandbox) bezahlt – keine echte Einnahme.',
};

const en: typeof de = {
  title: 'Payment mode',
  live: 'LIVE – real money',
  demo: 'DEMO – test money',
  liveText: 'Customers pay with real money via PayPal.',
  demoText: 'PayPal runs in the sandbox: no real money moves.',
  scope: 'Affects PayPal payments only (bookings and gift cards). Card (Stripe) and cash payments are unchanged.',
  switchLabel: 'Demo mode (test money)',
  openOrders: (n: number) =>
    n === 1
      ? '1 payment is in progress – it will be completed in the previous mode.'
      : `${n} payments are in progress – they will be completed in the previous mode.`,
  keysMissing: {
    live: 'Live keys are missing (PAYPAL_CLIENT_ID / PAYPAL_SECRET_KEY in server/.env) – LIVE is not available.',
    sandbox: 'Sandbox keys are missing (PAYPALAPIKEY / PAYPALSECRET_KEY in server/.env) – DEMO is not available.',
  },
  noLiveHint: 'Without live keys this is a pure test environment – invoices and cleaner pay work as usual.',
  noWebhookHint: 'No PayPal webhook is configured for the sandbox (PAYPAL_WEBHOOK_ID_SANDBOX).',
  toDemoTitle: 'Switch to demo mode?',
  toDemo: [
    'Customers can only pay with PayPal test accounts (sandbox) – real PayPal accounts will not work.',
    'No real money moves.',
    'Invoices get TEST numbers (TEST-YYYY-NNNNNN) and are marked as test invoices.',
    'These bookings do not create any pay for cleaners.',
    'Gift cards bought with test money stop working as soon as you switch back to LIVE.',
    'PayPal payouts to cleaners are blocked while demo mode is on.',
  ],
  toDemoConfirm: 'Enable demo mode',
  toLiveTitle: 'Switch to LIVE (real money)?',
  toLive: ['From now on, payments use real money again.', 'Payments started in demo mode will be completed as demo.'],
  toLiveConfirm: 'Enable LIVE',
  cancel: 'Cancel',
  savedDemo: 'Demo mode is on – payments use test money.',
  savedLive: 'LIVE is on – payments use real money.',
  errKeys: 'No PayPal keys are configured for this mode.',
  error: 'Switching failed.',
  loadError: 'Could not load the payment mode.',
  banner: 'DEMO MODE: payments use test money – no real revenue',
  bannerLink: 'Change payment mode',
  testPayment: 'TEST',
  testPaymentHint: 'Paid with test money in demo mode (PayPal sandbox) – not real revenue.',
};

const pl: typeof de = {
  title: 'Tryb płatności',
  live: 'LIVE – prawdziwe pieniądze',
  demo: 'DEMO – pieniądze testowe',
  liveText: 'Klienci płacą prawdziwymi pieniędzmi przez PayPal.',
  demoText: 'PayPal działa w trybie sandbox: żadne prawdziwe pieniądze nie są przelewane.',
  scope: 'Dotyczy wyłącznie płatności PayPal (rezerwacje i karty podarunkowe). Karta (Stripe) i gotówka pozostają bez zmian.',
  switchLabel: 'Tryb demo (pieniądze testowe)',
  openOrders: (n: number) =>
    n === 1
      ? '1 płatność jest w toku – zostanie zakończona w dotychczasowym trybie.'
      : `Płatności w toku: ${n} – zostaną zakończone w dotychczasowym trybie.`,
  keysMissing: {
    live: 'Brak kluczy live (PAYPAL_CLIENT_ID / PAYPAL_SECRET_KEY w server/.env) – LIVE jest niedostępny.',
    sandbox: 'Brak kluczy sandbox (PAYPALAPIKEY / PAYPALSECRET_KEY w server/.env) – DEMO jest niedostępny.',
  },
  noLiveHint: 'Bez kluczy live jest to wyłącznie środowisko testowe – faktury i wynagrodzenia działają normalnie.',
  noWebhookHint: 'Dla sandboxa nie skonfigurowano webhooka PayPal (PAYPAL_WEBHOOK_ID_SANDBOX).',
  toDemoTitle: 'Przełączyć na tryb demo?',
  toDemo: [
    'Klienci mogą płacić tylko testowymi kontami PayPal (sandbox) – prawdziwe konta PayPal nie zadziałają.',
    'Żadne prawdziwe pieniądze nie są przelewane.',
    'Faktury otrzymują numery TEST (TEST-RRRR-NNNNNN) i są oznaczone jako faktury testowe.',
    'Z tych rezerwacji nie powstaje wynagrodzenie dla osób sprzątających.',
    'Karty podarunkowe kupione za pieniądze testowe przestaną działać po powrocie do trybu LIVE.',
    'Wypłaty PayPal dla osób sprzątających są zablokowane, dopóki tryb demo jest aktywny.',
  ],
  toDemoConfirm: 'Włącz tryb demo',
  toLiveTitle: 'Przełączyć na LIVE (prawdziwe pieniądze)?',
  toLive: ['Od teraz płatności znów odbywają się prawdziwymi pieniędzmi.', 'Płatności rozpoczęte w trybie demo zostaną zakończone jako demo.'],
  toLiveConfirm: 'Włącz LIVE',
  cancel: 'Anuluj',
  savedDemo: 'Tryb demo jest aktywny – płatności odbywają się pieniędzmi testowymi.',
  savedLive: 'LIVE jest aktywny – płatności odbywają się prawdziwymi pieniędzmi.',
  errKeys: 'Dla tego trybu nie skonfigurowano kluczy PayPal.',
  error: 'Przełączenie nie powiodło się.',
  loadError: 'Nie udało się wczytać trybu płatności.',
  banner: 'TRYB DEMO: płatności odbywają się pieniędzmi testowymi – brak prawdziwych przychodów',
  bannerLink: 'Zmień tryb płatności',
  testPayment: 'TEST',
  testPaymentHint: 'Opłacono pieniędzmi testowymi w trybie demo (PayPal Sandbox) – to nie jest prawdziwy przychód.',
};

export default defineMessages({ de, en, pl });
