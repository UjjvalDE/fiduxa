// Mails of the automatic assignment (round 3), de / en / pl:
//   cleaner: job offer – please confirm / job confirmed (or assigned directly
//   for a recurring plan you agreed to) / job removed from you
//   customer: your cleaner changed / no cleaner available – choose a new time
import { emailButton, emailGreeting, emailLayout, sendRawEmail } from "./email.service.js";
import { escapeHtml, slotLabel } from "../utils/helpers.js";
import { getSiteUrl } from "../utils/site-url.js";
import { EXTRAS, SERVICES } from "../data/catalogue.js";

const LOCALES = { de: "de-DE", en: "en-GB", pl: "pl-PL" };
const lang = (locale) => (LOCALES[locale] ? locale : "de");
const day = (date, l) =>
  new Date(date).toLocaleDateString(LOCALES[l], { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "Fiduxa";
// The catalogue has de + en names only; Polish mails use these
const SERVICE_NAMES_PL = {
  "home-cleaning": "Sprzątanie mieszkania",
  "deep-cleaning": "Gruntowne sprzątanie",
  "end-of-tenancy": "Sprzątanie po przeprowadzce",
  "business-cleaning": "Sprzątanie biur i lokali",
};
const serviceName = (id, l) => {
  if (l === "pl" && SERVICE_NAMES_PL[id]) return SERVICE_NAMES_PL[id];
  const s = SERVICES.find((x) => x.id === id);
  return (l === "de" ? s?.name ?? s?.label : s?.nameEn ?? s?.labelEn ?? s?.name) ?? id;
};
const extraName = (id, l) => {
  const e = EXTRAS.find((x) => x.id === id);
  return (l === "de" ? e?.label : e?.labelEn) ?? id;
};

const rowsHtml = (pairs) =>
  `<table style="border-collapse:collapse;margin:16px 0">${pairs
    .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#65736B;vertical-align:top">${escapeHtml(k)}</td><td style="padding:4px 0"><strong>${escapeHtml(v)}</strong></td></tr>`)
    .join("")}</table>`;
const rowsText = (pairs) => pairs.map(([k, v]) => `${k}: ${v}`).join("\n");

const T = {
  de: {
    ref: "Buchung", date: "Termin", duration: "Dauer", service: "Leistung", extras: "Extras", address: "Adresse", notes: "Hinweise", pets: "Haustiere", yes: "ja",
    hours: (m) => `${(m / 60).toLocaleString("de-DE")} Std.`,
    assigned: {
      subject: (ref) => `Neuer Auftrag für dich – ${ref}`,
      title: "Neuer Auftrag für dich",
      body: "wir haben dir einen Auftrag zugeteilt. Er gehört zu deinem festen Putzplan, dem du schon zugestimmt hast, und steht in deinem Kalender – du musst nichts bestätigen. Falls du ausnahmsweise nicht kannst, melde das bitte sofort im Portal („Ich kann nicht“).",
      confirmedBody: "danke für deine Bestätigung! Der Auftrag steht jetzt fest in deinem Kalender – hier sind alle Details. Falls du ausnahmsweise nicht kannst, melde das bitte sofort im Portal („Ich kann nicht“).",
      button: "Auftrag ansehen",
    },
    offer: {
      subject: (ref) => `Angebot für dich – bitte bestätigen (${ref})`,
      title: "Angebot für dich – bitte bestätigen",
      body: "wir möchten dir diesen Auftrag geben. Er ist erst fest, wenn du ihn im Portal annimmst. Passt es dir nicht, lehne ihn bitte ab – dann geben wir ihn sofort weiter.",
      deadline: (until) => `Bitte bestätige bis ${until}. Danach geben wir den Auftrag an jemand anderen weiter.`,
      area: "Ort",
      recurring: "Regelmäßiger Putzplan: Wenn du annimmst und die Kundin / der Kunde dich wieder möchte, bekommst du die Folgetermine direkt.",
      button: "Angebot ansehen",
    },
    removed: {
      subject: (ref) => `Auftrag ${ref} wurde neu vergeben`,
      title: "Auftrag neu vergeben",
      body: "dieser Auftrag ist nicht mehr dir zugeteilt. Du musst nichts weiter tun.",
    },
    changed: {
      subject: (ref) => `Neue Reinigungskraft für deine Buchung ${ref}`,
      title: "Deine Reinigungskraft hat sich geändert",
      body: (name) => `deine ursprünglich eingeplante Reinigungskraft kann den Termin leider nicht wahrnehmen. ${name} übernimmt deine Reinigung – Termin und Preis bleiben gleich.`,
    },
    none: {
      subject: (ref) => `Bitte wähle einen neuen Termin – Buchung ${ref}`,
      title: "Für deinen Termin ist gerade keine Reinigungskraft frei",
      body: "leider können wir für deinen Termin im Moment keine passende Reinigungskraft einplanen. Das liegt an uns – nicht an dir. Du kannst einen der folgenden freien Termine wählen, weiter warten (wir suchen automatisch weiter) oder kostenlos stornieren und erhältst den vollen Betrag zurück.",
      options: "Freie Termine in der Nähe deines Wunschtermins",
      button: "Termin wählen",
    },
  },
  en: {
    ref: "Booking", date: "Appointment", duration: "Duration", service: "Service", extras: "Extras", address: "Address", notes: "Notes", pets: "Pets", yes: "yes",
    hours: (m) => `${(m / 60).toLocaleString("en-GB")} h`,
    assigned: {
      subject: (ref) => `New job for you – ${ref}`,
      title: "New job for you",
      body: "we have assigned a job to you. It belongs to your regular cleaning plan that you already agreed to and is in your calendar – there is nothing to confirm. If you exceptionally cannot make it, please report it in the portal right away (\"I can't make it\").",
      confirmedBody: "thank you for confirming! The job is now fixed in your calendar – here are all the details. If you exceptionally cannot make it, please report it in the portal right away (\"I can't make it\").",
      button: "View job",
    },
    offer: {
      subject: (ref) => `Job offer for you – please confirm (${ref})`,
      title: "Job offer for you – please confirm",
      body: "we would like to give you this job. It is only fixed once you accept it in the portal. If it does not suit you, please decline – then we pass it on right away.",
      deadline: (until) => `Please confirm by ${until}. After that we offer the job to someone else.`,
      area: "Area",
      recurring: "Regular cleaning plan: if you accept and the customer wants you again, you get the next appointments directly.",
      button: "View offer",
    },
    removed: {
      subject: (ref) => `Job ${ref} was reassigned`,
      title: "Job reassigned",
      body: "this job is no longer assigned to you. There is nothing else you need to do.",
    },
    changed: {
      subject: (ref) => `New cleaner for your booking ${ref}`,
      title: "Your cleaner has changed",
      body: (name) => `unfortunately the cleaner originally planned cannot make your appointment. ${name} will take care of your cleaning – the time and price stay the same.`,
    },
    none: {
      subject: (ref) => `Please choose a new time – booking ${ref}`,
      title: "No cleaner is free for your appointment right now",
      body: "unfortunately we cannot schedule a suitable cleaner for your appointment at the moment. This is on us, not on you. You can choose one of the free times below, keep waiting (we keep searching automatically) or cancel free of charge and get the full amount back.",
      options: "Free times close to your chosen appointment",
      button: "Choose a time",
    },
  },
  pl: {
    ref: "Rezerwacja", date: "Termin", duration: "Czas trwania", service: "Usługa", extras: "Dodatki", address: "Adres", notes: "Uwagi", pets: "Zwierzęta", yes: "tak",
    hours: (m) => `${(m / 60).toLocaleString("pl-PL")} godz.`,
    assigned: {
      subject: (ref) => `Nowe zlecenie dla Ciebie – ${ref}`,
      title: "Nowe zlecenie dla Ciebie",
      body: "przydzieliliśmy Ci zlecenie. Należy do Twojego stałego planu sprzątania, na który już się zgodziłaś / zgodziłeś, i jest w Twoim kalendarzu – nie musisz niczego potwierdzać. Jeśli wyjątkowo nie możesz, zgłoś to od razu w portalu („Nie mogę”).",
      confirmedBody: "dziękujemy za potwierdzenie! Zlecenie jest teraz na stałe w Twoim kalendarzu – oto wszystkie szczegóły. Jeśli wyjątkowo nie możesz, zgłoś to od razu w portalu („Nie mogę”).",
      button: "Zobacz zlecenie",
    },
    offer: {
      subject: (ref) => `Oferta dla Ciebie – prosimy o potwierdzenie (${ref})`,
      title: "Oferta dla Ciebie – prosimy o potwierdzenie",
      body: "chcemy przekazać Ci to zlecenie. Będzie ostateczne dopiero wtedy, gdy przyjmiesz je w portalu. Jeśli Ci nie pasuje, odrzuć je – wtedy od razu przekażemy je dalej.",
      deadline: (until) => `Potwierdź do ${until}. Potem przekażemy zlecenie komuś innemu.`,
      area: "Miejsce",
      recurring: "Regularny plan sprzątania: jeśli przyjmiesz, a klient będzie chciał Cię ponownie, kolejne terminy dostaniesz bezpośrednio.",
      button: "Zobacz ofertę",
    },
    removed: {
      subject: (ref) => `Zlecenie ${ref} zostało przekazane innej osobie`,
      title: "Zlecenie przekazane",
      body: "to zlecenie nie jest już przypisane do Ciebie. Nie musisz nic robić.",
    },
    changed: {
      subject: (ref) => `Nowa osoba sprzątająca dla rezerwacji ${ref}`,
      title: "Zmieniła się osoba sprzątająca",
      body: (name) => `niestety pierwotnie zaplanowana osoba nie może przyjść w tym terminie. ${name} zajmie się Twoim sprzątaniem – termin i cena pozostają bez zmian.`,
    },
    none: {
      subject: (ref) => `Wybierz nowy termin – rezerwacja ${ref}`,
      title: "Na Twój termin nie ma teraz wolnej osoby sprzątającej",
      body: "niestety w tej chwili nie możemy zaplanować odpowiedniej osoby sprzątającej na Twój termin. To nasza strona, nie Twoja. Możesz wybrać jeden z wolnych terminów poniżej, poczekać (szukamy dalej automatycznie) albo bezpłatnie anulować i otrzymać pełny zwrot.",
      options: "Wolne terminy blisko Twojego terminu",
      button: "Wybierz termin",
    },
  },
};

/**
 * Cleaner (portal language): a job offer to confirm. Like the open-job board
 * it shows no customer name / street – only the area; the full details follow
 * once the cleaner accepts.
 */
export const sendJobOfferEmail = async ({ worker, booking, expiresAt }) => {
  const l = lang(worker.preferredLanguage);
  const t = T[l];
  const g = emailGreeting(l);
  const minutes = booking.estimate?.durationMinutes ?? 120;
  const until = expiresAt
    ? new Date(expiresAt).toLocaleString(LOCALES[l], { timeZone: "Europe/Berlin", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";
  const pairs = [
    [t.ref, booking.reference],
    [t.date, `${day(booking.preferredDate, l)}, ${slotLabel(booking.slot, booking.slotEnd)}`],
    [t.duration, t.hours(minutes)],
    [t.service, serviceName(booking.serviceId, l)],
    ...(booking.extras?.length ? [[t.extras, booking.extras.map((e) => extraName(e, l)).join(", ")]] : []),
    [t.offer.area, `${booking.customerDetails?.postcode ?? ""} Berlin`],
    ...(booking.pets ? [[t.pets, t.yes]] : []),
  ];
  const paragraphs = [t.offer.body, ...(until ? [t.offer.deadline(until)] : []), ...(booking.series ? [t.offer.recurring] : [])];
  const url = `${getSiteUrl()}/worker`;
  return sendRawEmail({
    template: "jobOffer",
    bookingRef: booking.reference,
    to: worker.email,
    subject: t.offer.subject(booking.reference),
    text: `${g.hello(worker.name)}\n\n${paragraphs.join("\n\n")}\n\n${rowsText(pairs)}\n\n${url}\n\n${g.regards}`,
    html: emailLayout(
      t.offer.title,
      `<p>${escapeHtml(g.hello(worker.name))}</p>${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}${rowsHtml(pairs)}${emailButton(url, t.offer.button)}`,
      g.regardsHtml
    ),
  });
};

/**
 * Cleaner (portal language): the job is theirs – everything needed for the job.
 * confirmed = they accepted an offer; otherwise a recurring-plan occurrence
 * assigned directly (they agreed to the plan).
 */
export const sendAutoAssignedToWorkerEmail = async ({ worker, booking, confirmed = false }) => {
  const l = lang(worker.preferredLanguage);
  const t = T[l];
  const g = emailGreeting(l);
  const minutes = booking.estimate?.durationMinutes ?? 120;
  const pairs = [
    [t.ref, booking.reference],
    [t.date, `${day(booking.preferredDate, l)}, ${slotLabel(booking.slot, booking.slotEnd)}`],
    [t.duration, t.hours(minutes)],
    [t.service, serviceName(booking.serviceId, l)],
    ...(booking.extras?.length ? [[t.extras, booking.extras.map((e) => extraName(e, l)).join(", ")]] : []),
    [t.address, `${booking.customerDetails?.address ?? ""}, ${booking.customerDetails?.postcode ?? ""} Berlin`],
    ...(booking.pets ? [[t.pets, t.yes]] : []),
    ...(booking.notes ? [[t.notes, booking.notes]] : []),
  ];
  const url = `${getSiteUrl()}/worker/jobs/${booking._id}`;
  return sendRawEmail({
    template: "jobAutoAssigned",
    bookingRef: booking.reference,
    to: worker.email,
    subject: t.assigned.subject(booking.reference),
    text: `${g.hello(worker.name)}\n\n${confirmed ? t.assigned.confirmedBody : t.assigned.body}\n\n${rowsText(pairs)}\n\n${url}\n\n${g.regards}`,
    html: emailLayout(
      t.assigned.title,
      `<p>${escapeHtml(g.hello(worker.name))}</p><p>${escapeHtml(confirmed ? t.assigned.confirmedBody : t.assigned.body)}</p>${rowsHtml(pairs)}${emailButton(url, t.assigned.button)}`,
      g.regardsHtml
    ),
  });
};

/** Previous cleaner: the job was taken off them (removal, suspension, document expiry) */
export const sendJobRemovedEmail = async ({ worker, booking }) => {
  const l = lang(worker.preferredLanguage);
  const t = T[l];
  const g = emailGreeting(l);
  const pairs = [
    [t.ref, booking.reference],
    [t.date, `${day(booking.preferredDate, l)}, ${slotLabel(booking.slot, booking.slotEnd)}`],
  ];
  return sendRawEmail({
    template: "jobRemoved",
    bookingRef: booking.reference,
    to: worker.email,
    subject: t.removed.subject(booking.reference),
    text: `${g.hello(worker.name)}\n\n${t.removed.body}\n\n${rowsText(pairs)}\n\n${g.regards}`,
    html: emailLayout(t.removed.title, `<p>${escapeHtml(g.hello(worker.name))}</p><p>${escapeHtml(t.removed.body)}</p>${rowsHtml(pairs)}`, g.regardsHtml),
  });
};

/** Customer: a replacement cleaner was assigned */
export const sendCleanerChangedEmail = async ({ booking, workerName }) => {
  const l = lang(booking.locale);
  const t = T[l];
  const g = emailGreeting(l);
  const pairs = [
    [t.ref, booking.reference],
    [t.date, `${day(booking.preferredDate, l)}, ${slotLabel(booking.slot, booking.slotEnd)}`],
  ];
  const body = t.changed.body(firstName(workerName));
  return sendRawEmail({
    template: "cleanerChanged",
    bookingRef: booking.reference,
    to: booking.customerDetails.email,
    subject: t.changed.subject(booking.reference),
    text: `${g.hello(booking.customerDetails.name)}\n\n${body}\n\n${rowsText(pairs)}\n\n${g.regards}`,
    html: emailLayout(t.changed.title, `<p>${escapeHtml(g.hello(booking.customerDetails.name))}</p><p>${escapeHtml(body)}</p>${rowsHtml(pairs)}`, g.regardsHtml),
  });
};

/** Customer: nobody is free – pick an alternative, wait or cancel free of charge */
export const sendNoCleanerEmail = async ({ booking, alternatives = [] }) => {
  const l = lang(booking.locale);
  const t = T[l];
  const g = emailGreeting(l);
  const url = `${getSiteUrl()}/konto/buchungen/${booking._id}/termin-waehlen`;
  const pairs = [
    [t.ref, booking.reference],
    [t.date, `${day(booking.preferredDate, l)}, ${slotLabel(booking.slot, booking.slotEnd)}`],
  ];
  const options = alternatives.map((a) => `${day(new Date(`${a.date}T00:00:00Z`), l)}, ${a.startTime}–${a.endTime}`);
  const optionsHtml = options.length ? `<p><strong>${escapeHtml(t.none.options)}</strong></p><ul>${options.map((o) => `<li>${escapeHtml(o)}</li>`).join("")}</ul>` : "";
  return sendRawEmail({
    template: "noCleanerAvailable",
    bookingRef: booking.reference,
    to: booking.customerDetails.email,
    subject: t.none.subject(booking.reference),
    text: `${g.hello(booking.customerDetails.name)}\n\n${t.none.body}\n\n${rowsText(pairs)}\n${options.length ? `\n${t.none.options}:\n${options.map((o) => `- ${o}`).join("\n")}\n` : ""}\n${url}\n\n${g.regards}`,
    html: emailLayout(
      t.none.title,
      `<p>${escapeHtml(g.hello(booking.customerDetails.name))}</p><p>${escapeHtml(t.none.body)}</p>${rowsHtml(pairs)}${optionsHtml}${emailButton(url, t.none.button)}`,
      g.regardsHtml
    ),
  });
};
