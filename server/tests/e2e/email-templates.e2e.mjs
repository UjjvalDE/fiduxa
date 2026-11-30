// E2E: every transactional e-mail template (de / en / pl) rendered with hostile
// input + the outbox delivery rules against a local fake SMTP server:
//  • no "undefined" / NaN / function source / localhost links, user input
//    HTML-escaped, plain-text part always present, absolute site links
//  • locale-correct numbers (2,5 Std.), Polish service names in assignment mails
//  • sender per category (support@ vs billing@ for money mails)
//  • outbox: permanent 5xx recipient rejection fails at once, transient errors
//    retry with backoff (1 / 5 / 30 / 120 min) and fail after 5 attempts,
//    one record is never delivered twice by parallel runs
//  • reliability strike mails go through the outbox (logged + retried)
import net from "node:net";
import { ROOT, createChecker, prepareEnv } from "../helpers/harness.mjs";
prepareEnv("fiduxa_e2e_email_templates");
const SITE = "https://fiduxa-cleaning.com";
process.env.PUBLIC_SITE_URL = SITE;
process.env.CLIENT_URL = SITE;
process.env.EMAIL_TRANSPORT = "json";
process.env.EMAIL_DELIVERY = "inline";
process.env.ADMIN_NOTIFICATION_EMAIL = "office@t.local";
process.env.SMTP_COMMON = "support@t.local";
process.env.SMTP_FIN = "billing@t.local";
process.env.SMTP_PASSWORD = "test-only";

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: EmailMessage } = await import(ROOT + "/src/models/email.model.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const mongoose = User.base;
const E = await import(ROOT + "/src/services/email.service.js");
const A = await import(ROOT + "/src/services/assignment-email.service.js");
const C = await import(ROOT + "/src/services/complaint-email.service.js");
const X = await import(ROOT + "/src/services/extra-time-email.service.js");
const I = await import(ROOT + "/src/services/invoice-email.service.js");
const M = await import(ROOT + "/src/services/money-policies-email.service.js");
const TIP = await import(ROOT + "/src/services/tip-email.service.js");
const { addStrike } = await import(ROOT + "/src/services/reliability.service.js");
const { resolveSender, FINANCE_TEMPLATES } = await import(ROOT + "/src/config/mail-senders.js");

await connectDB();
await EmailMessage.db.dropDatabase();
const { check, summary } = createChecker();

// ---------------------------------------------------------------------------
// 1. Render matrix
// ---------------------------------------------------------------------------
const EVIL = `Max <img src=x onerror=alert(1)> "Müller" & Co`;
const id = new mongoose.Types.ObjectId();
const booking = (locale) => ({
  _id: id,
  reference: "FID-2026-00042",
  locale,
  serviceId: "home-cleaning",
  preferredDate: new Date("2026-12-04T00:00:00Z"),
  slot: "09:00",
  slotEnd: "11:30",
  extras: ["inside-oven"],
  pets: true,
  notes: `<script>alert("notes")</script>`,
  assignedWorker: new mongoose.Types.ObjectId(),
  holdExpiresAt: new Date(Date.now() + 3 * 86400000),
  customerDetails: { name: EVIL, email: "kunde@t.local", address: "Torstr. 1 <b>x</b>", postcode: "10115" },
  estimate: { durationMinutes: 150, totalCents: 10950 },
  pricing: { promotionDiscountCents: 1000, promotion: { code: "WELCOME10" }, giftCardCents: 500, vatCents: 1749, vatRate: 0.19, payableCents: 9450, totalCents: 10950 },
  payment: { method: "paypal", amountCents: 9450 },
});
const worker = (l) => ({ _id: new mongoose.Types.ObjectId(), name: "Anna <b>Kowalska</b>", email: "cleaner@t.local", preferredLanguage: l });

const jobs = [];
for (const l of ["de", "en", "pl"]) {
  const b = booking(l);
  const w = worker(l);
  const add = (fn) => jobs.push(fn);
  add(() => E.sendBookingConfirmedEmail({ booking: b, paid: true }));
  add(() => E.sendBookingConfirmedEmail({ booking: { ...b, payment: { method: "cash", amountCents: 9450 } }, paid: false }));
  for (const s of ["cancelled", "completed", "expired"]) add(() => E.sendBookingStatusEmail({ booking: b, status: s, refund: s === "cancelled" }));
  add(() => E.sendPasswordResetEmail({ to: "u@t.local", name: EVIL, resetUrl: `${SITE}/passwort-zuruecksetzen?token=abc`, locale: l }));
  add(() => E.sendWorkerInvitationEmail({ to: "u@t.local", name: EVIL, invitationUrl: `${SITE}/worker/accept-invitation?token=x`, locale: l }));
  add(() => E.sendBusinessRequestReceivedEmail({ to: "u@t.local", contactPerson: EVIL, reference: "B2B-2026-0001", locale: l }));
  add(() => E.sendNewJobAvailableEmail({ worker: w, booking: b }));
  add(() => E.sendJobAssignedToWorkerEmail({ worker: w, booking: b }));
  add(() => E.sendJobConfirmReminderEmail({ worker: w, booking: b }));
  add(() => E.sendCleanerAssignedEmail({ booking: b, workerName: "Anna <b>K</b>" }));
  add(() => E.sendCleanerOnTheWayEmail({ booking: b, workerName: "Anna Kowalska" }));
  add(() => E.sendCleanerDelayedEmail({ booking: b }));
  add(() => E.sendNewMessageEmail({ to: "u@t.local", name: EVIL, locale: l, booking: b, authorKind: "cleaner", authorName: "Anna K", body: `<a href="javascript:alert(1)">click</a>`, path: `/konto/buchungen/${id}` }));
  add(() => E.sendPayoutEmail({ worker: w, payout: { reference: "AUS-202612-0001", amountCents: 12345, provider: "paypal", paypalEmail: "c@t.local", bookings: [1, 2], tipsCents: 500 } }));
  add(() => E.sendAdminInviteEmail({ to: "u@t.local", name: EVIL, url: `${SITE}/passwort-zuruecksetzen?token=x&neu=1`, invitedBy: "Chef <i>", locale: l }));
  add(() => E.sendEmailVerificationEmail({ to: "u@t.local", name: EVIL, url: `${SITE}/email-bestaetigen?token=x`, locale: l, welcomePercent: 10 }));
  add(() => E.sendWelcomeOfferEmail({ to: "u@t.local", name: EVIL, locale: l, percent: 10, code: "WELC-AB12", expiresAt: new Date("2027-01-31") }));
  const card = { locale: l, senderName: EVIL, recipientName: "Rita <u>", recipientEmail: "r@t.local", initialCents: 5000, code: "GIFT-XXXX", message: "<img src=x>", expiresAt: new Date("2029-12-31"), deliverAt: new Date("2026-12-24") };
  add(() => E.sendGiftCardEmail(card));
  add(() => E.sendGiftCardPurchaseEmail({ card, to: "buyer@t.local", name: EVIL, delivered: false }));
  add(() => E.sendBookingUpdatedEmail({ booking: b, changes: [{ field: "notes", from: "", to: "<b>x</b>" }], priceDeltaCents: 1200 }));
  add(() => E.sendWorkerScheduleChangedEmail({ worker: w, booking: b }));
  add(() => E.sendFeedbackRequestEmail({ booking: b }));
  add(() => E.sendJobCompletedWorkerEmail({ worker: w, booking: b }));
  add(() => E.sendApplicationReceivedEmail({ to: "u@t.local", name: EVIL, locale: l }));
  add(() => E.sendSeriesPaymentEmail({ booking: b }));
  add(() => A.sendJobOfferEmail({ worker: w, booking: b, expiresAt: new Date(Date.now() + 3600000) }));
  add(() => A.sendAutoAssignedToWorkerEmail({ worker: w, booking: b, confirmed: true }));
  add(() => A.sendJobRemovedEmail({ worker: w, booking: b }));
  add(() => A.sendCleanerChangedEmail({ booking: b, workerName: "Ola <x>" }));
  add(() => A.sendNoCleanerEmail({ booking: b, alternatives: [{ date: "2026-12-05", startTime: "10:00", endTime: "13:00" }] }));
  const complaint = { _id: id, bookingRef: b.reference, status: "resolved", category: "quality", description: "<script>x</script>", photos: [], resolution: { message: "<i>sorry</i>" }, actions: [{ type: "refund", amountCents: 2000 }, { type: "voucher", amountCents: 1000, giftCardCode: "GIFT-1" }, { type: "reclean" }] };
  add(() => C.sendComplaintOutcomeEmail({ complaint, booking: b, customer: { name: EVIL, email: "k@t.local", preferredLanguage: l } }));
  add(() => C.sendComplaintOutcomeEmail({ complaint: { ...complaint, status: "rejected" }, booking: b, customer: null }));
  add(() => C.sendComplaintRestrictionEmail({ worker: w, complaint, action: { type: "suspend", until: new Date("2026-12-20") } }));
  const adj = { minutes: 30, deltaCents: 1950, reason: "<b>Küche</b>", newSlotEnd: "12:00", expiresAt: new Date(Date.now() + 7200000), origin: "worker", checkoutUrl: "https://www.sandbox.paypal.com/checkoutnow?token=X" };
  add(() => X.sendExtraTimeRequestEmail({ booking: b, adjustment: adj, workerName: "Anna K" }));
  add(() => X.sendExtensionRequestToWorkerEmail({ booking: b, adjustment: { ...adj, origin: "customer" }, worker: w }));
  add(() => X.sendExtensionDecisionEmails({ booking: b, adjustment: adj, worker: w, approved: true }));
  add(() => X.sendExtensionDecisionEmails({ booking: b, adjustment: { ...adj, origin: "customer" }, worker: w, approved: false }));
  add(() => X.sendExtensionPaidEmails({ booking: b, adjustment: adj, worker: w }));
  add(() => X.sendExtensionExpiredToCustomerEmail({ booking: b, adjustment: adj }));
  add(() => X.sendExtraTimeExpiredEmail({ booking: b, adjustment: adj, worker: w }));
  add(() => I.sendInvoiceEmail({ booking: b, invoice: { number: "RE-2026-00001", totalCents: 9450, taxDeductible: true }, pdf: Buffer.from("%PDF-1.4 test") }));
  add(() => I.sendPaymentLinkEmail({ booking: b }));
  add(() => M.sendCancellationFeeEmail({ booking: b, fee: { feeCents: 4725, feePct: 50, refundCents: 4725, outstandingCents: 0, policy: { freeHours: 24 } } }));
  for (const v of ["pay", "proposal", "refunded", "paid", "waived"]) add(() => M.sendPriceAdjustmentEmail({ booking: b, adjustment: { ...adj, deltaCents: v === "refunded" ? -1000 : 1950 }, variant: v }));
  add(() => TIP.sendTipReceivedEmail({ worker: w, tip: { amountCents: 500, payout: { dueAt: new Date("2026-12-15") } }, booking: b }));
}
jobs.push(() => E.sendAdminNotificationEmail({ subject: `Neue Buchung ${EVIL}`, lines: [`Kunde: ${EVIL}`] }));
jobs.push(() => C.sendNewComplaintAdminEmail({ complaint: { _id: id, bookingRef: "FID-2026-00042", category: "damage", description: "<script>", photos: [] }, customerName: EVIL, workerName: "A" }));

let threw = [];
for (const fn of jobs) {
  try {
    await fn();
  } catch (error) {
    threw.push(error.message);
  }
}
check("every template renders without throwing", threw.length === 0, threw);
const rendered = await EmailMessage.find().lean();
const templates = new Set(rendered.map((m) => m.template));
check("render matrix produced mails for ≥ 45 templates", templates.size >= 45, templates.size);

const offenders = (fn) => rendered.filter(fn).map((m) => `${m.template}: ${m.subject}`).slice(0, 5);
let bad = offenders((m) => /undefined|NaN|\[object |=>/.test(`${m.subject}\n${m.text}\n${m.html}`));
check("no undefined / NaN / [object] / function source in any mail", bad.length === 0, bad);
bad = offenders((m) => /localhost|127\.0\.0\.1/.test(`${m.text}\n${m.html}`));
check("no localhost links", bad.length === 0, bad);
bad = offenders((m) => /<img src=x|<script|<b>x|<b>K|<b>Kowalska|<i>sorry|<u>|<x>|<i>"|<a href="javascript|<b>Küche/i.test(m.html));
check("user input is HTML-escaped in every html part", bad.length === 0, bad);
bad = offenders((m) => !m.text?.trim() || !m.html?.trim());
check("every mail has a plain-text AND an html part", bad.length === 0, bad);
bad = offenders((m) => [...`${m.text}\n${m.html}`.matchAll(/https?:\/\/[^\s"<>)]+/g)].some(([u]) => !u.startsWith(SITE) && !u.startsWith("https://www.sandbox.paypal.com")));
check("every link is an absolute https://fiduxa-cleaning.com link (or the PayPal checkout)", bad.length === 0, bad);
bad = offenders((m) => /[\r\n]/.test(m.subject));
check("no line breaks in subjects", bad.length === 0, bad);
check("all rendered mails delivered by the (json) transport", rendered.every((m) => m.status === "sent"), rendered.filter((m) => m.status !== "sent").map((m) => m.template));

const one = (template, rx) => rendered.find((m) => m.template === template && rx.test(m.subject));
const deConfirmed = one("bookingConfirmed", /bestätigt/);
check("German duration uses a decimal comma (2,5 Std.)", deConfirmed?.text.includes("Dauer: 2,5 Std.") && !deConfirmed.text.includes("2.5"), deConfirmed?.text);
check("English duration uses a decimal point (2.5 h)", one("bookingConfirmed", /confirmed/)?.text.includes("Duration: 2.5 h"));
const plOffer = one("jobOffer", /Oferta/);
check("Polish job offer names the service in Polish", plOffer?.text.includes("Sprzątanie mieszkania") && !plOffer.text.includes("Home cleaning"), plOffer?.text);
const enGift = one("giftCard", /gift card/);
check("gift card block is localised (no German label in the English mail)", enGift?.html.includes("FIDUXA · GIFT CARD") && !enGift.html.includes("GUTSCHEIN"));
const fee = one("cancellationFee", /Stornogebühr/);
check("cancellation fee mail shows the full slot (09:00–11:30)", fee?.text.includes("09:00–11:30"), fee?.text);
const workerExtra = rendered.find((m) => m.template === "extraTime.worker.paid");
check("cleaner extra-time mail has no nested <p> in the signature", workerExtra && !workerExtra.html.includes("<p><p>"));
const invoice = rendered.find((m) => m.template === "invoice");
check("invoice mail carries the PDF attachment", invoice?.attachments?.length === 1 && /\.pdf$/.test(invoice.attachments[0].filename));
const reset = one("passwordReset", /Passwort/);
check("password reset links to the website reset page", reset?.text.includes(`${SITE}/passwort-zuruecksetzen?token=abc`) && reset.html.includes(`href="${SITE}/passwort-zuruecksetzen?token=abc"`));

// ---------------------------------------------------------------------------
// 2. Sender per category
// ---------------------------------------------------------------------------
const finance = ["invoice", "payout", "cancellationFee", "paymentLink", "seriesPayment", "giftCardPurchase", "priceAdjustment.pay", "priceAdjustment.paid", "priceAdjustment.refunded", "extraTime.approved", "extraTime.paid"];
check("money mails are sent from billing@", finance.every((t) => resolveSender(t).from === "Fiduxa <billing@t.local>"), finance.map((t) => [t, resolveSender(t).from]));
const common = [...templates].filter((t) => !FINANCE_TEMPLATES.has(t));
check("all other mails are sent from support@ (incl. cleaner copies of extensions)", common.length > 30 && common.every((t) => resolveSender(t).from === "Fiduxa <support@t.local>") && common.includes("extraTime.worker.approved"), common.filter((t) => resolveSender(t).from !== "Fiduxa <support@t.local>"));

// ---------------------------------------------------------------------------
// 3. Outbox against a fake SMTP server
// ---------------------------------------------------------------------------
let rcptReply = "250 2.1.5 OK";
const smtp = net.createServer((socket) => {
  socket.write("220 fake.local ESMTP\r\n");
  let data = false;
  let buf = "";
  socket.on("data", (chunk) => {
    buf += chunk.toString();
    let i;
    while ((i = buf.indexOf("\r\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (data) {
        if (line === ".") {
          data = false;
          socket.write("250 2.0.0 queued as FAKE1\r\n");
        }
        continue;
      }
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO") socket.write("250-fake.local\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
      else if (cmd === "HELO") socket.write("250 fake.local\r\n");
      else if (cmd === "AUTH") socket.write("235 2.7.0 Authentication successful\r\n");
      else if (cmd === "MAIL") socket.write("250 2.1.0 OK\r\n");
      else if (cmd === "RCPT") socket.write(`${rcptReply}\r\n`);
      else if (cmd === "DATA") {
        data = true;
        socket.write("354 go ahead\r\n");
      } else if (cmd === "QUIT") socket.end("221 bye\r\n");
      else socket.write("250 OK\r\n");
    }
  });
  socket.on("error", () => {});
});
await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
process.env.EMAIL_TRANSPORT = "smtp";
process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_PORT = String(smtp.address().port);
process.env.SMTP_SECURE = "false";

const mailNow = (to) => E.sendRawEmail({ template: "outboxTest", to, subject: "Outbox test", text: "t", html: "<p>t</p>" });
const due = (rec) => EmailMessage.updateOne({ _id: rec.id }, { $set: { nextAttemptAt: new Date(Date.now() - 1000) } });

let res = await mailNow("ok@t.local");
check("fake SMTP accepts → status sent with provider message id", res.status === "sent" && Boolean((await EmailMessage.findById(res.id)).providerMessageId), res);

rcptReply = "556 5.1.10 Requested action not taken: domain does not accept mail";
res = await mailNow("nobody@example.com");
let rec = await EmailMessage.findById(res.id);
check("permanent 5xx recipient rejection → failed after ONE attempt (no retries)", res.status === "failed" && rec.status === "failed" && rec.attempts === 1 && /556/.test(rec.lastError), { res, attempts: rec.attempts, err: rec.lastError });

rcptReply = "451 4.3.0 Temporary local problem";
res = await mailNow("later@t.local");
rec = await EmailMessage.findById(res.id);
const mins = (r) => Math.round((r.nextAttemptAt.getTime() - Date.now()) / 60000);
check("transient 4xx → stays queued, retry in 1 min", res.status === "queued" && rec.attempts === 1 && mins(rec) === 1, { status: res.status, mins: mins(rec) });
const waits = [];
for (let n = 2; n <= 5; n++) {
  await due(res);
  await E.processEmailOutbox();
  rec = await EmailMessage.findById(res.id);
  waits.push(rec.status === "queued" ? mins(rec) : rec.status);
}
check("backoff 5 → 30 → 120 min, failed after the 5th attempt", JSON.stringify(waits) === JSON.stringify([5, 30, 120, "failed"]) && rec.attempts === 5, waits);

rcptReply = "250 2.1.5 OK";
const resent = await E.resendEmail(rec, null);
check("admin resend after the problem is fixed → sent", resent.status === "sent" && resent.record.status === "sent" && resent.record.attempts === 1, resent.status);

process.env.SMTP_PORT = "1"; // nothing listens → connection refused
res = await mailNow("refused@t.local");
check("connection refused counts as transient (queued for retry)", res.status === "queued", res);
process.env.SMTP_PORT = String(smtp.address().port);

// Parallel outbox runs (API kick + worker job) never send one record twice
process.env.EMAIL_DELIVERY = "background";
res = await mailNow("race@t.local");
const record = await EmailMessage.findById(res.id);
const outcomes = await Promise.all([E.deliverEmail(record), E.deliverEmail(record), E.deliverEmail(record)]);
check("three parallel deliveries of one record → exactly one sent, others skipped", outcomes.filter((o) => o === "sent").length === 1 && outcomes.filter((o) => o === "skipped").length === 2, outcomes);
process.env.EMAIL_DELIVERY = "inline";

// ---------------------------------------------------------------------------
// 4. Reliability strike mail → outbox
// ---------------------------------------------------------------------------
process.env.EMAIL_TRANSPORT = "json";
const cleaner = await User.create({ name: "Stefan <b>Strike</b>", email: "strike@t.local", password: "x".repeat(60), role: "worker", workerStatus: "approved", preferredLanguage: "en" });
await addStrike(cleaner, { kind: "late_release", bookingRef: "FID-2026-00077" });
const strike = await EmailMessage.findOne({ template: "reliabilityStrike", to: "strike@t.local" }).lean();
check(
  "strike mail is stored in the outbox (template reliabilityStrike), names the job, escapes the name",
  strike && strike.status === "sent" && strike.bookingRef === "FID-2026-00077" && strike.text.includes("FID-2026-00077") && strike.html.includes("Stefan &lt;b&gt;Strike") && !strike.html.includes("<b>Strike"),
  strike && { status: strike.status, ref: strike.bookingRef, text: strike.text }
);

smtp.close();
await mongoose.connection.db.dropDatabase();
await mongoose.disconnect();
const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
