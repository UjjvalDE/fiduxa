// Mails for paid time extensions (extra-time.service.js):
//   request  – cleaner request → customer (de/en/pl) · customer request → cleaner
//   decision – accepted / declined → customer + cleaner
//   paid     – payment received, extension active → customer + cleaner
//   expired  – no answer in time → the party that asked
// Cleaner mails are German with an English line (cleaners have no locale).
// Cleaners never see prices.
import { emailButton, emailGreeting, emailLayout, sendRawEmail } from "./email.service.js";
import { escapeHtml, formatGermanDate } from "../utils/helpers.js";
import { getSiteUrl } from "../utils/site-url.js";

const LOCALES = { de: "de-DE", en: "en-GB", pl: "pl-PL" };
const lang = (locale) => (LOCALES[locale] ? locale : "de");
const money = (cents, locale) => new Intl.NumberFormat(LOCALES[lang(locale)], { style: "currency", currency: "EUR" }).format((cents ?? 0) / 100);
const time = (date, locale) =>
  new Date(date).toLocaleString(LOCALES[lang(locale)], { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });
const hours = (minutes) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")} h`;

const rows = (pairs) =>
  `<table style="border-collapse:collapse;margin:16px 0">${pairs
    .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#65736B">${escapeHtml(k)}</td><td style="padding:4px 0"><strong>${escapeHtml(v)}</strong></td></tr>`)
    .join("")}</table>`;
const plain = (pairs) => pairs.map(([k, v]) => `${k}: ${v}`).join("\n");

const finalPrice = (booking) => booking.pricing?.totalCents ?? booking.estimate?.totalCents ?? 0;
const bookingUrl = (booking) => `${getSiteUrl()}/konto/buchungen/${booking._id}`;
const jobUrl = (booking) => `${getSiteUrl()}/worker/jobs/${booking._id}`;
const currentEnd = (booking) => booking.slotEnd || "";

const T = {
  de: {
    subject: (ref) => `Mehr Zeit für deine Reinigung? – Buchung ${ref}`,
    title: "Anfrage: zusätzliche Zeit",
    intro: (name, min) => `${name} bittet um ${min} Minuten zusätzliche Zeit für deine laufende Reinigung. Bitte stimme zu oder lehne ab – ohne deine Zustimmung und Zahlung wird nichts berechnet.`,
    reason: "Begründung",
    extra: "Zusätzliche Zeit",
    price: "Aufpreis",
    newEnd: "Neues Ende",
    answerBy: "Bitte antworte bis",
    button: "Jetzt entscheiden",
    decided: {
      subject: (ref, ok) => `Zusätzliche Zeit ${ok ? "bestätigt" : "abgelehnt"} – Buchung ${ref}`,
      title: (ok) => (ok ? "Zusätzliche Zeit bestätigt" : "Zusätzliche Zeit abgelehnt"),
      body: (ok, mine, min) =>
        mine
          ? ok
            ? `deine Reinigungskraft hat die Verlängerung um ${min} Minuten angenommen. Bitte bezahle den Aufpreis über den Zahlungslink in deinem Konto – erst nach der Zahlung wird die Zeit gebucht.`
            : "deine Reinigungskraft kann die Reinigung leider nicht verlängern (z. B. wegen eines Folgetermins). Deine Buchung bleibt unverändert, es wird nichts berechnet."
          : ok
            ? "du hast der zusätzlichen Zeit zugestimmt. Bitte bezahle den Aufpreis über den Zahlungslink in deinem Konto – erst nach der Zahlung wird die Zeit gebucht."
            : "du hast die zusätzliche Zeit abgelehnt. Die Reinigung endet zur ursprünglich gebuchten Zeit.",
      end: "Ende",
      endAfterPay: "Ende nach Zahlung",
      payButton: "Jetzt bezahlen",
    },
    paid: {
      subject: (ref) => `Verlängerung aktiv – Buchung ${ref}`,
      title: "Zahlung erhalten – Verlängerung aktiv",
      body: (min) => `vielen Dank! Deine Zahlung ist eingegangen und die Verlängerung um ${min} Minuten ist jetzt gebucht.`,
      duration: "Gebuchte Dauer",
      total: "Gesamtpreis",
      button: "Buchung ansehen",
    },
    expired: {
      subject: (ref) => `Verlängerung nicht bestätigt – Buchung ${ref}`,
      title: "Keine Antwort auf deine Anfrage",
      body: (min) => `deine Reinigungskraft hat auf deine Anfrage über ${min} Minuten nicht rechtzeitig geantwortet. Deine Buchung bleibt unverändert, es wird nichts berechnet.`,
    },
  },
  en: {
    subject: (ref) => `More time for your cleaning? – booking ${ref}`,
    title: "Request: extra time",
    intro: (name, min) => `${name} asks for ${min} extra minutes for your ongoing cleaning. Please approve or decline – nothing is charged without your consent and payment.`,
    reason: "Reason",
    extra: "Extra time",
    price: "Extra charge",
    newEnd: "New end time",
    answerBy: "Please answer by",
    button: "Decide now",
    decided: {
      subject: (ref, ok) => `Extra time ${ok ? "approved" : "declined"} – booking ${ref}`,
      title: (ok) => (ok ? "Extra time approved" : "Extra time declined"),
      body: (ok, mine, min) =>
        mine
          ? ok
            ? `your cleaner accepted the ${min}-minute extension. Please pay the extra charge via the payment link in your account – the time is only booked after the payment.`
            : "unfortunately your cleaner cannot extend the cleaning (e.g. because of another appointment). Your booking stays unchanged and nothing is charged."
          : ok
            ? "you approved the extra time. Please pay the extra charge via the payment link in your account – the time is only booked after the payment."
            : "you declined the extra time. The cleaning ends at the originally booked time.",
      end: "End time",
      endAfterPay: "End time after payment",
      payButton: "Pay now",
    },
    paid: {
      subject: (ref) => `Extension active – booking ${ref}`,
      title: "Payment received – extension active",
      body: (min) => `thank you! Your payment has arrived and the ${min}-minute extension is now booked.`,
      duration: "Booked duration",
      total: "Total price",
      button: "View booking",
    },
    expired: {
      subject: (ref) => `Extension not confirmed – booking ${ref}`,
      title: "No answer to your request",
      body: (min) => `your cleaner did not answer your ${min}-minute request in time. Your booking stays unchanged and nothing is charged.`,
    },
  },
  pl: {
    subject: (ref) => `Więcej czasu na sprzątanie? – rezerwacja ${ref}`,
    title: "Prośba: dodatkowy czas",
    intro: (name, min) => `${name} prosi o ${min} minut dodatkowego czasu na trwające sprzątanie. Zaakceptuj lub odrzuć – bez Twojej zgody i płatności nic nie naliczymy.`,
    reason: "Uzasadnienie",
    extra: "Dodatkowy czas",
    price: "Dopłata",
    newEnd: "Nowa godzina zakończenia",
    answerBy: "Odpowiedz do",
    button: "Zdecyduj teraz",
    decided: {
      subject: (ref, ok) => `Dodatkowy czas ${ok ? "zaakceptowany" : "odrzucony"} – rezerwacja ${ref}`,
      title: (ok) => (ok ? "Dodatkowy czas zaakceptowany" : "Dodatkowy czas odrzucony"),
      body: (ok, mine, min) =>
        mine
          ? ok
            ? `osoba sprzątająca przyjęła przedłużenie o ${min} minut. Opłać dopłatę przez link do płatności na swoim koncie – czas zostanie zarezerwowany dopiero po płatności.`
            : "niestety osoba sprzątająca nie może przedłużyć sprzątania (np. z powodu kolejnego terminu). Twoja rezerwacja pozostaje bez zmian, nic nie naliczamy."
          : ok
            ? "zaakceptowałeś/-aś dodatkowy czas. Opłać dopłatę przez link do płatności na swoim koncie – czas zostanie zarezerwowany dopiero po płatności."
            : "odrzuciłeś/-aś dodatkowy czas. Sprzątanie kończy się o pierwotnie zarezerwowanej godzinie.",
      end: "Zakończenie",
      endAfterPay: "Zakończenie po płatności",
      payButton: "Zapłać teraz",
    },
    paid: {
      subject: (ref) => `Przedłużenie aktywne – rezerwacja ${ref}`,
      title: "Płatność otrzymana – przedłużenie aktywne",
      body: (min) => `dziękujemy! Płatność dotarła, a przedłużenie o ${min} minut jest teraz zarezerwowane.`,
      duration: "Zarezerwowany czas",
      total: "Cena całkowita",
      button: "Zobacz rezerwację",
    },
    expired: {
      subject: (ref) => `Przedłużenie niepotwierdzone – rezerwacja ${ref}`,
      title: "Brak odpowiedzi na Twoją prośbę",
      body: (min) => `osoba sprzątająca nie odpowiedziała na czas na Twoją prośbę o ${min} minut. Rezerwacja pozostaje bez zmian, nic nie naliczamy.`,
    },
  },
};

const sendWorkerMail = ({ booking, worker, template, subject, title, de, en, pairs, button }) =>
  sendRawEmail({
    template,
    bookingRef: booking.reference,
    to: worker.email,
    subject,
    text: `Hallo ${worker.name},\n\n${de}\n${en}\n\n${plain(pairs)}${button ? `\n\n${button.label}: ${button.url}` : ""}\n\nDein Fiduxa-Team`,
    html: emailLayout(
      title,
      `<p>Hallo ${escapeHtml(worker.name)},</p><p>${escapeHtml(de)}</p><p style="color:#65736B">${escapeHtml(en)}</p>${rows(pairs)}${button ? emailButton(button.url, button.label) : ""}`,
      "<p>Dein Fiduxa-Team</p>"
    ),
  });

const sendCustomerMail = ({ booking, template, subject, title, body, pairs, button }) => {
  const l = lang(booking.locale);
  const g = emailGreeting(l);
  const hello = g.hello(booking.customerDetails.name);
  return sendRawEmail({
    template,
    bookingRef: booking.reference,
    to: booking.customerDetails.email,
    subject,
    text: `${hello}\n\n${body}\n\n${plain(pairs)}${button ? `\n\n${button.label}: ${button.url}` : ""}\n\n${g.regards}`,
    html: emailLayout(title, `<p>${escapeHtml(hello)}</p><p>${escapeHtml(body)}</p>${rows(pairs)}${button ? emailButton(button.url, button.label) : ""}`, g.regardsHtml),
  });
};

/** Customer: the cleaner asks for extra time */
export const sendExtraTimeRequestEmail = async ({ booking, adjustment, workerName }) => {
  const l = lang(booking.locale);
  const t = T[l];
  const first = String(workerName ?? "").split(" ")[0] || "Fiduxa";
  const pairs = [
    [t.extra, `${adjustment.minutes} min`],
    [t.price, `+${money(adjustment.deltaCents, l)}`],
    ...(adjustment.reason ? [[t.reason, adjustment.reason]] : []),
    ...(adjustment.newSlotEnd ? [[t.newEnd, adjustment.newSlotEnd]] : []),
    [t.answerBy, time(adjustment.expiresAt, l)],
  ];
  return sendCustomerMail({
    booking,
    template: "extraTime.request",
    subject: t.subject(booking.reference),
    title: t.title,
    body: t.intro(first, adjustment.minutes),
    pairs,
    button: { url: bookingUrl(booking), label: t.button },
  });
};

/** Cleaner: the customer asks for more time (may decline – e.g. another commitment) */
export const sendExtensionRequestToWorkerEmail = async ({ booking, adjustment, worker }) =>
  sendWorkerMail({
    booking,
    worker,
    template: "extraTime.worker.request",
    subject: `Kunde bittet um ${adjustment.minutes} Min. mehr – ${booking.reference}`,
    title: "Anfrage: Verlängerung",
    de: `Der Kunde möchte die Reinigung am ${formatGermanDate(booking.preferredDate)} um ${adjustment.minutes} Minuten verlängern. Bitte nimm an oder lehne ab – z. B. wenn du danach einen anderen Termin hast. Aktiv wird die Verlängerung erst, wenn der Kunde bezahlt hat.`,
    en: `The customer would like to extend the cleaning by ${adjustment.minutes} minutes. Please accept or decline (e.g. if you have another commitment). It only becomes active once the customer has paid.`,
    pairs: [
      ["Buchung / Booking", booking.reference],
      ["Zusätzlich / Extra", `${adjustment.minutes} min`],
      ["Neues Ende / New end", adjustment.newSlotEnd || "-"],
      ...(adjustment.reason ? [["Nachricht / Message", adjustment.reason]] : []),
      ["Antwort bis / Answer by", time(adjustment.expiresAt, "de")],
    ],
    button: { url: jobUrl(booking), label: "Anfrage beantworten" },
  });

/** Customer + cleaner: an extension request was accepted (→ pay) or declined */
export const sendExtensionDecisionEmails = async ({ booking, adjustment, worker, approved }) => {
  const l = lang(booking.locale);
  const t = T[l];
  const customerAsked = adjustment.origin === "customer";
  const pendingEnd = adjustment.newSlotEnd || "-";
  const pairs = approved
    ? [[t.extra, `${adjustment.minutes} min`], [t.price, `+${money(adjustment.deltaCents, l)}`], [t.decided.endAfterPay, pendingEnd]]
    : [[t.extra, "0 min"], [t.decided.end, currentEnd(booking) || "-"], [t.paid.total, money(finalPrice(booking), l)]];
  await sendCustomerMail({
    booking,
    template: `extraTime.${approved ? "approved" : "declined"}`,
    subject: t.decided.subject(booking.reference, approved),
    title: t.decided.title(approved),
    body: t.decided.body(approved, customerAsked, adjustment.minutes),
    pairs,
    button: approved ? { url: adjustment.checkoutUrl || bookingUrl(booking), label: t.decided.payButton } : null,
  });
  if (!worker?.email) return;
  const min = adjustment.minutes;
  const [de, en] = customerAsked
    ? approved
      ? [`Du hast die Verlängerung um ${min} Minuten angenommen. Sie wird aktiv, sobald der Kunde bezahlt hat – du bekommst dann eine Bestätigung.`, `You accepted the ${min}-minute extension. It becomes active once the customer has paid – you will get a confirmation.`]
      : ["Du hast die Verlängerung abgelehnt. Es bleibt bei der gebuchten Zeit; der Kunde wurde informiert.", "You declined the extension. The booked time stays; the customer has been informed."]
    : approved
      ? [`Der Kunde hat ${min} Minuten zusätzliche Zeit zugestimmt. Die Zeit ist gebucht, sobald die Zahlung eingegangen ist – du bekommst dann eine Bestätigung.`, `The customer approved ${min} extra minutes. The time is booked as soon as the payment has arrived – you will get a confirmation.`]
      : ["Der Kunde hat die zusätzliche Zeit abgelehnt. Bitte schließe die Reinigung innerhalb der ursprünglich gebuchten Zeit ab.", "The customer declined the extra time. Please finish the cleaning within the originally booked time."];
  await sendWorkerMail({
    booking,
    worker,
    template: `extraTime.worker.${approved ? "approved" : "declined"}`,
    subject: `Zusätzliche Zeit ${approved ? "bestätigt (Zahlung ausstehend)" : "abgelehnt"} – ${booking.reference}`,
    title: approved ? "Zusätzliche Zeit bestätigt" : "Zusätzliche Zeit abgelehnt",
    de,
    en,
    pairs: [["Buchung / Booking", booking.reference], [approved ? "Ende nach Zahlung / End after payment" : "Ende / End", approved ? pendingEnd : currentEnd(booking) || "-"]],
  });
};

/** Customer + cleaner: the extension is paid and active */
export const sendExtensionPaidEmails = async ({ booking, adjustment, worker }) => {
  const l = lang(booking.locale);
  const t = T[l];
  const end = currentEnd(booking) || "-";
  await sendCustomerMail({
    booking,
    template: "extraTime.paid",
    subject: t.paid.subject(booking.reference),
    title: t.paid.title,
    body: t.paid.body(adjustment.minutes),
    pairs: [[t.newEnd, end], [t.paid.duration, hours(booking.estimate?.durationMinutes ?? 0)], [t.price, money(adjustment.deltaCents, l)], [t.paid.total, money(finalPrice(booking), l)]],
    button: { url: bookingUrl(booking), label: t.paid.button },
  });
  if (!worker?.email) return;
  await sendWorkerMail({
    booking,
    worker,
    template: "extraTime.worker.paid",
    subject: `Verlängerung aktiv: +${adjustment.minutes} Min. – ${booking.reference}`,
    title: "Verlängerung aktiv",
    de: `Der Kunde hat bezahlt – die Verlängerung um ${adjustment.minutes} Minuten ist jetzt gebucht. Neues Ende: ${end}.`,
    en: `The customer has paid – the ${adjustment.minutes}-minute extension is now booked. New end time: ${end}.`,
    pairs: [["Buchung / Booking", booking.reference], ["Neues Ende / New end", end], ["Dauer / Duration", hours(booking.estimate?.durationMinutes ?? 0)]],
  });
};

/** Customer: the cleaner did not answer the customer's request in time */
export const sendExtensionExpiredToCustomerEmail = async ({ booking, adjustment }) => {
  const t = T[lang(booking.locale)];
  return sendCustomerMail({
    booking,
    template: "extraTime.customer.expired",
    subject: t.expired.subject(booking.reference),
    title: t.expired.title,
    body: t.expired.body(adjustment.minutes),
    pairs: [[t.decided.end, currentEnd(booking) || "-"]],
  });
};

/** Cleaner: the customer did not answer in time */
export const sendExtraTimeExpiredEmail = async ({ booking, adjustment, worker }) =>
  sendWorkerMail({
    booking,
    worker,
    template: "extraTime.worker.expired",
    subject: `Anfrage für zusätzliche Zeit abgelaufen – ${booking.reference}`,
    title: "Anfrage abgelaufen",
    de: `Deine Anfrage über ${adjustment.minutes} Minuten wurde nicht rechtzeitig beantwortet und ist abgelaufen. Bitte schließe die Reinigung in der gebuchten Zeit ab.`,
    en: `Your request for ${adjustment.minutes} extra minutes was not answered in time and has expired. Please finish within the booked time.`,
    pairs: [["Buchung / Booking", booking.reference]],
  });
