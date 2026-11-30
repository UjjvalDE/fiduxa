// E2E: end-of-shift e-mails + two-way reviews
//   – completion → exactly ONE mail to the customer (done + rate your cleaner)
//     and ONE to the cleaner (done + rate the customer), with direct links,
//     in each person's language; every completion path (cleaner, late, admin)
//   – a second completion trigger sends nothing new (atomic flag)
//   – cleaner rates the customer: once, only the assigned cleaner, only after
//     completion; internal (never on customer endpoints)
//   – admin sees average + list on the customer page and in the list
// PayPal is a local mock, separate test DB, no real e-mails.
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, flushEmails, ALWAYS_AVAILABLE, BERLIN_WIDE, confirmOffer } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_shift_completion_reviews");
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;
process.env.EMAIL_TRANSPORT = "json";

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: Email } = await import(ROOT + "/src/models/email.model.js");
const { default: CustomerRating } = await import(ROOT + "/src/models/customer-rating.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { sendCompletionMails } = await import(ROOT + "/src/services/job-completion.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const call = apiClient(`http://127.0.0.1:${server.address().port}/api/v1`);
const { check, summary } = createChecker();
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const dateOf = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS);

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const anna = await User.create({
  name: "Anna Nowak", email: "anna@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  preferredLanguage: "pl",
  workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: "Anna",
});
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const annaT = await login("anna@t.local");
let r = await call("POST", "/auth/register", { name: "Kunde Klara", email: "klara@t.local", password: "Password12345" });
const custT = r.body.token;
const klara = await User.findOne({ email: "klara@t.local" });
await call("POST", "/admin/slots", { from: day(1), to: day(12), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00" }, { startTime: "13:00" }], capacity: 10 }, adminT);

let n = 0;
// Paid booking (auto-assigned to Anna), then moved to `offset` days from today
const job = async (offset, extra = {}) => {
  const d = day(1 + (n++ % 10));
  const slot = (await call("GET", `/bookings/availability?date=${d}`)).body.data.find((s) => s.startTime === "08:00");
  const res = await call("POST", "/bookings", {
    serviceId: "home-cleaning", areaM2: 60, name: "Kunde Klara", email: "klara@t.local", phone: "030123456", postcode: "10115",
    address: "Invalidenstr. 5", preferredDate: d, slotId: slot.id, earlyStartConsent: true, paymentMethod: "paypal", ...extra,
  }, custT);
  const id = res.body.booking.id;
  const orderId = new URL(res.body.checkoutUrl).searchParams.get("token");
  await call("POST", "/payments/paypal/capture", { bookingId: id, orderId }, custT);
  await confirmOffer(id); // direct assignments are offers until the cleaner confirms
  const assigned = await Booking.findById(id);
  if (String(assigned.assignedWorker) !== String(anna._id)) console.log("auto-assignment failed", assigned.assignment);
  await Booking.updateOne({ _id: id }, { preferredDate: dateOf(offset) });
  return id;
};
const mailsFor = (reference) => Email.find({ bookingRef: reference, template: { $in: ["feedbackRequest", "jobCompletedWorker", "bookingStatus"] } }).lean();

// ---------- 1) Cleaner completes (Start + Done) ----------
const b1 = await job(0, { locale: "en" });
await Booking.updateOne({ _id: b1 }, { locale: "en" });
r = await call("POST", `/worker/jobs/${b1}/customer-rating`, { rating: 4 }, annaT);
check("rating before completion → 409 NOT_COMPLETED", r.status === 409 && r.body.code === "NOT_COMPLETED", r.body);

await call("POST", `/worker/jobs/${b1}/start`, null, annaT);
r = await call("POST", `/worker/jobs/${b1}/complete`, { note: "fertig" }, annaT);
check("cleaner completes the job", r.status === 200, r.body);
let doc = await Booking.findById(b1);
let mails = await mailsFor(doc.reference);
const custMail = mails.find((m) => m.to === "klara@t.local");
const workerMail = mails.find((m) => m.to === "anna@t.local");
check("completion → exactly 2 mails (1 customer + 1 cleaner), no separate status mail",
  mails.length === 2 && custMail?.template === "feedbackRequest" && workerMail?.template === "jobCompletedWorker",
  mails.map((m) => [m.template, m.to]));
check("customer mail: finished + direct review link (booking #bewertung)",
  custMail.text.includes(`/konto/buchungen/${b1}?feedback=1#bewertung`) && custMail.html.includes(`/konto/buchungen/${b1}?feedback=1#bewertung`), custMail.text);
check("customer mail in the booking language (en)", /finished/i.test(custMail.subject) && custMail.text.includes("Rate your cleaner"), custMail.subject);
check("cleaner mail: direct link to 'rate the customer' card", workerMail.text.includes(`/worker/jobs/${b1}#kundschaft-bewerten`) && workerMail.html.includes(`/worker/jobs/${b1}#kundschaft-bewerten`), workerMail.text);
check("cleaner mail in the cleaner's language (pl)", /Zlecenie zakończone/.test(workerMail.subject) && workerMail.text.includes("Oceń klienta"), workerMail.subject);
check("booking flagged completionMails.sentAt (+ per recipient) and feedback.emailedAt",
  Boolean(doc.completionMails?.sentAt && doc.completionMails.customerAt && doc.completionMails.workerAt && doc.feedback?.emailedAt), doc.completionMails);
await flushEmails();
check("both mails delivered by the outbox", (await Email.countDocuments({ bookingRef: doc.reference, template: { $in: ["feedbackRequest", "jobCompletedWorker"] }, status: "sent" })) === 2);

// ---------- 2) Second completion trigger → no new mails ----------
r = await call("POST", `/worker/jobs/${b1}/complete`, { note: "nochmal" }, annaT);
check("second /complete → 409", r.status === 409, r.status);
r = await call("PATCH", `/admin/bookings/${b1}/status`, { status: "completed", note: "doppelt" }, adminT);
check("admin completion of a completed job → 409", r.status === 409, r.status);
const direct = await sendCompletionMails(doc);
check("direct re-trigger of the mail step is a no-op", direct.sent === false, direct);
check("still exactly 2 mails", (await mailsFor(doc.reference)).length === 2);

// ---------- 3) Customer reviews the cleaner (existing flow, link target) ----------
r = await call("POST", `/customer/bookings/${b1}/review`, { rating: 5, comment: "Super" }, custT);
check("customer review via the existing flow", r.status === 201, r.body);

// ---------- 4) Cleaner rates the customer ----------
const bob = await User.create({ name: "Bob", email: "bob@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true, workerProfile: { ...BERLIN_WIDE, address: "x" } });
const bobT = await login("bob@t.local");
r = await call("POST", `/worker/jobs/${b1}/customer-rating`, { rating: 2 }, bobT);
check("other cleaner cannot rate → 404", r.status === 404 && bob, r.status);
r = await call("POST", `/worker/jobs/${b1}/customer-rating`, { rating: 6 }, annaT);
check("rating outside 1–5 → 4xx", r.status >= 400 && r.status < 500, r.status);
r = await call("POST", `/customer/bookings/${b1}/review`, { rating: 1 }, annaT);
check("cleaner cannot use the customer review endpoint", [401, 403, 404].includes(r.status), r.status);
r = await call("POST", `/worker/jobs/${b1}/customer-rating`, { rating: 4, comment: "Sehr freundlich, Schlüssel lag bereit." }, annaT);
check("assigned cleaner rates the customer → 201", r.status === 201 && r.body.customerRating?.rating === 4, r.body);
r = await call("POST", `/worker/jobs/${b1}/customer-rating`, { rating: 1 }, annaT);
check("second rating → 409 ALREADY_RATED", r.status === 409 && r.body.code === "ALREADY_RATED", r.body);
check("exactly one rating stored, separate from customer reviews", (await CustomerRating.countDocuments({ booking: b1 })) === 1);
r = await call("GET", `/worker/jobs/${b1}`, null, annaT);
check("job detail shows the cleaner's own rating", r.body.job?.customerRating?.rating === 4, r.body.job?.customerRating);
let klaraDoc = await User.findById(klara._id).select("+customerRating").lean();
check("average cached on the customer record", klaraDoc.customerRating?.average === 4 && klaraDoc.customerRating.count === 1, klaraDoc.customerRating);

// Not public: nothing reaches the customer
r = await call("GET", "/auth/me", null, custT);
check("customer's own profile does not expose the rating", !JSON.stringify(r.body).includes("customerRating"), r.body);
r = await call("GET", `/bookings/my-bookings?scope=past`, null, custT);
check("customer booking list does not expose the rating", r.status === 200 && !JSON.stringify(r.body).includes("Schlüssel lag bereit"));

// ---------- 5) Late confirmation + admin correction paths send the same 2 mails ----------
const b2 = await job(-1);
r = await call("POST", `/worker/jobs/${b2}/confirm-late`, { startTime: "08:00", endTime: "10:00" }, annaT);
doc = await Booking.findById(b2);
mails = await mailsFor(doc.reference);
check("late confirmation → 2 mails (de customer + pl cleaner)",
  r.status === 200 && mails.length === 2 && mails.some((m) => m.to === "klara@t.local" && /abgeschlossen/.test(m.subject)) && mails.some((m) => m.to === "anna@t.local"),
  mails.map((m) => [m.template, m.to, m.subject]));
r = await call("POST", `/worker/jobs/${b2}/confirm-late`, { startTime: "08:00", endTime: "10:00" }, annaT);
check("repeated late confirmation → no new mails", r.body.alreadyCompleted === true && (await mailsFor(doc.reference)).length === 2);
r = await call("POST", `/worker/jobs/${b2}/customer-rating`, { rating: 1, comment: "Niemand öffnete pünktlich" }, annaT);
check("second job rated", r.status === 201, r.body);

const b3 = await job(-2);
r = await call("PATCH", `/admin/bookings/${b3}/status`, { status: "completed", note: "Telefonisch bestätigt" }, adminT);
doc = await Booking.findById(b3);
mails = await mailsFor(doc.reference);
check("admin correction → 2 mails", r.status === 200 && mails.length === 2, mails.map((m) => [m.template, m.to]));

// Parallel double completion: still one pair of mails
const b4 = await job(-1);
await Promise.all([
  call("POST", `/worker/jobs/${b4}/confirm-late`, {}, annaT),
  call("PATCH", `/admin/bookings/${b4}/status`, { status: "completed", note: "parallel" }, adminT),
]);
doc = await Booking.findById(b4);
check("parallel cleaner + admin completion → exactly 2 mails", (await mailsFor(doc.reference)).length === 2);

// ---------- 6) Admin sees the ratings ----------
r = await call("GET", `/admin/customers/${klara._id}`, null, adminT);
const cr = r.body.customerRatings;
check("admin customer detail: average + count", r.status === 200 && cr?.average === 2.5 && cr.count === 2, cr);
check("admin customer detail: list with cleaner, booking, comment (newest first)",
  cr?.items?.length === 2 && cr.items[0].rating === 1 && cr.items[1].comment.includes("Schlüssel") && cr.items[1].worker?.name === "Anna Nowak" && /FID-/.test(cr.items[1].booking?.reference ?? ""),
  cr?.items);
r = await call("GET", "/admin/customers", null, adminT);
check("admin customer list carries the signal", r.body.customers?.find((c) => String(c.id) === String(klara._id))?.customerRating?.average === 2.5, r.body.customers);
r = await call("GET", `/admin/customers/${klara._id}`, null, custT);
check("customer cannot read the admin endpoint", r.status === 403 || r.status === 401, r.status);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
