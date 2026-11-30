// Mail to the cleaner when a customer has tipped (de/en/pl, cleaner's language).
import { emailButton, emailGreeting, emailLayout, sendRawEmail } from "./email.service.js";
import { escapeHtml } from "../utils/helpers.js";
import { getSiteUrl } from "../utils/site-url.js";

const LOCALES = { de: "de-DE", en: "en-GB", pl: "pl-PL" };
const lang = (locale) => (LOCALES[locale] ? locale : "de");
const money = (cents, l) => new Intl.NumberFormat(LOCALES[l], { style: "currency", currency: "EUR" }).format((cents ?? 0) / 100);
const date = (d, l) => new Date(d).toLocaleDateString(LOCALES[l], { timeZone: "Europe/Berlin", day: "numeric", month: "long", year: "numeric" });

const rows = (pairs) =>
  `<table style="border-collapse:collapse;margin:16px 0">${pairs
    .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#65736B">${escapeHtml(k)}</td><td style="padding:4px 0"><strong>${escapeHtml(v)}</strong></td></tr>`)
    .join("")}</table>`;

const T = {
  de: {
    subject: "Du hast Trinkgeld erhalten",
    title: "Du hast Trinkgeld erhalten",
    body: (amount, ref) => `eine Kundin / ein Kunde hat dir für die Reinigung ${ref} ${amount} Trinkgeld gegeben. Danke für deine tolle Arbeit!`,
    full: (day) => `Das Trinkgeld gehört zu 100 % dir – ohne Provision und ohne Gebühren. Du bekommst es mit deiner nächsten regulären Auszahlung am ${day}.`,
    amount: "Trinkgeld",
    booking: "Buchung",
    payout: "Auszahlung",
    button: "Verdienst ansehen",
  },
  en: {
    subject: "You received a tip",
    title: "You received a tip",
    body: (amount, ref) => `a customer gave you a tip of ${amount} for the cleaning ${ref}. Thank you for your great work!`,
    full: (day) => `100 % of the tip is yours – no commission, no fees. You receive it with your next regular payout on ${day}.`,
    amount: "Tip",
    booking: "Booking",
    payout: "Payout",
    button: "View earnings",
  },
  pl: {
    subject: "Otrzymałeś/-aś napiwek",
    title: "Otrzymałeś/-aś napiwek",
    body: (amount, ref) => `klient dał Ci ${amount} napiwku za sprzątanie ${ref}. Dziękujemy za Twoją świetną pracę!`,
    full: (day) => `Napiwek w 100 % należy do Ciebie – bez prowizji i bez opłat. Otrzymasz go z najbliższą regularną wypłatą ${day}.`,
    amount: "Napiwek",
    booking: "Rezerwacja",
    payout: "Wypłata",
    button: "Zobacz zarobki",
  },
};

/** Cleaner: "Du hast Trinkgeld erhalten" */
export const sendTipReceivedEmail = async ({ worker, tip, booking }) => {
  const l = lang(worker.preferredLanguage);
  const t = T[l];
  const g = emailGreeting(l);
  const amount = money(tip.amountCents, l);
  const day = tip.payout?.dueAt ? date(tip.payout.dueAt, l) : "–";
  const url = `${getSiteUrl()}/worker/verdienst#trinkgeld`;
  const pairs = [
    [t.amount, amount],
    [t.booking, booking.reference],
    [t.payout, day],
  ];
  const body = t.body(amount, booking.reference);
  const full = t.full(day);
  return sendRawEmail({
    template: "tip.received",
    bookingRef: booking.reference,
    to: worker.email,
    subject: t.subject,
    text: `${g.hello(worker.name)}\n\n${body}\n\n${full}\n\n${pairs.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${t.button}: ${url}\n\n${g.regards}`,
    html: emailLayout(
      t.title,
      `<p>${escapeHtml(g.hello(worker.name))}</p><p>${escapeHtml(body)}</p><p>${escapeHtml(full)}</p>${rows(pairs)}${emailButton(url, t.button)}`,
      g.regardsHtml
    ),
  });
};
