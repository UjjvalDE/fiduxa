// E2E: the cleaner must confirm a DIRECT assignment before it is final.
//   – office assigns → pending offer (customer not informed yet) → cleaner
//     accepts → final + "cleaner assigned" mail to the customer
//   – decline → board mode: back on the open board for everyone; inside the
//     fallback window / auto mode: next best cleaner; nobody → needs attention
//   – no answer in time → expiry job (idempotent) → replacement
//   – overlap at accept time → 409 WORKER_SCHEDULE_CONFLICT
//   – recurring plan: first assignment needs confirmation (agreement recorded
//     on the series), later occurrences of the agreed cleaner come directly;
//     a preferred cleaner who has not agreed gets the board priority window and
//     accepting there counts as agreement (no extra step)
//   – response window: 4 h, 60 min within 24 h of the start, never later
//     than 2 h before the start (admin-configurable)
// PayPal is a local mock, separate test DB, no real e-mails.
import { createHash } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_assignment_confirmation");
process.env.ASSIGNMENT_MODE = "board"; // production runs the job board
process.env.ADMIN_NOTIFICATION_EMAIL = "office@t.local";
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: BookingSeries } = await import(ROOT + "/src/models/booking-series.model.js");
const { default: Email } = await import(ROOT + "/src/models/email.model.js");
const { default: AuditLog } = await import(ROOT + "/src/models/audit-log.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { confirmBooking } = await import(ROOT + "/src/services/booking-lifecycle.service.js");
const { expireAssignmentOffers, offerDeadline } = await import(ROOT + "/src/services/auto-assign.service.js");
const { advanceOpenJobs, jobTimeRange } = await import(ROOT + "/src/services/job-dispatch.service.js");
const { generateDueOccurrences } = await import(ROOT + "/src/jobs/recurring.js");
const { findJob } = await import(ROOT + "/src/jobs/index.js");
const { POLICIES, RECURRING } = await import(ROOT + "/src/config/pricing.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
// This suite tests the generator mechanics with the former 14-day lead time
// (default is now 5 days – customers pick the next appointment themselves, see plan-next-appointment.e2e.mjs)
RECURRING.generateDaysAhead = 14;
const server = app.listen(0);
const call = apiClient(`http://127.0.0.1:${server.address().port}/api/v1`);
const { check, summary } = createChecker();
const sha = (v) => createHash("sha256").update(v).digest("hex");
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const HOUR = 3600e3;

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const adminT = await login("admin@t.local");
let r = await call("POST", "/admin/slots", { from: day(1), to: day(30), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);
check("slots created", [200, 201].includes(r.status), r.body);

const mkWorker = (name, email) =>
  User.create({
    name, email, password: pw, role: "worker", workerStatus: "approved", emailVerified: true, availability: ALWAYS_AVAILABLE,
    workerProfile: { address: "Str 1, 10115 Berlin", serviceAreas: ["Berlin"], petsOk: true, ...BERLIN_WIDE },
    bankAccountLast4: "1234", bankAccountHolder: name,
  });
const anna = await mkWorker("Anna Nowak", "anna@t.local");
const ben = await mkWorker("Ben Weber", "ben@t.local");
const cara = await mkWorker("Cara Lind", "cara@t.local");
const annaT = await login("anna@t.local");
const benT = await login("ben@t.local");
const caraT = await login("cara@t.local");
const tokenOf = new Map([[String(anna._id), annaT], [String(ben._id), benT], [String(cara._id), caraT]]);

const register = async (name, email) => {
  const res = await call("POST", "/auth/register", { name, email, password: "Password12345", phone: "030 1111111" });
  await User.updateOne({ email }, { emailVerificationTokenHash: sha(`verify-${email}`), emailVerificationExpires: new Date(Date.now() + HOUR) });
  await call("POST", "/auth/verify-email", { token: `verify-${email}` });
  return res.body.token;
};
const custT = await register("Klara Kundin", "klara@t.local");

// Paid one-time booking (PayPal mock), confirmed like the payment webhook does
const paidJob = async (d, start, minutes = 180) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=${minutes}`)).body.data ?? [];
  const slot = slots.find((s) => s.startTime === start);
  const res = await call("POST", "/bookings", {
    serviceId: "home-cleaning", areaM2: 60, durationMinutes: minutes, name: "Klara Kundin", email: "klara@t.local", phone: "030 1111111",
    postcode: "10115", address: "Invalidenstr. 5", preferredDate: d, slotId: slot?.windowId, startTime: start, earlyStartConsent: true, paymentMethod: "paypal",
  }, custT);
  const b = await Booking.findById(res.body.booking?.id);
  await confirmBooking(b, { note: "test paid", paid: true });
  return Booking.findById(b._id);
};
const openRefs = async (token) => ((await call("GET", "/worker/jobs/open", null, token)).body.jobs ?? []).map((j) => j.reference);
const offerRefs = async (token) => ((await call("GET", "/worker/jobs/offers", null, token)).body.offers ?? []).map((j) => j.reference);
const mails = (template, extra = {}) => Email.countDocuments({ template, ...extra });

// ===========================================================================
// 1. Office assigns → pending → cleaner accepts → final + customer mail
// ===========================================================================
check("board mode (production) and default response window 4 h / 60 min / 2 h",
  POLICIES.assignment.mode === "board" && POLICIES.assignment.confirmHours === 4 && POLICIES.assignment.confirmUrgentWithinHours === 24 &&
  POLICIES.assignment.confirmUrgentMinutes === 60 && POLICIES.assignment.confirmLatestBeforeStartHours === 2, POLICIES.assignment);
let job1 = await paidJob(day(5), "09:00");
check("paid booking is on the board (top-cleaner window), nobody assigned", job1.status === "confirmed" && !job1.assignedWorker && job1.jobOffer.priorityWorkers.length === 3, job1.jobOffer);
r = await call("PATCH", `/admin/bookings/${job1._id}/assign`, { workerId: String(anna._id) }, adminT);
job1 = await Booking.findById(job1._id);
const hoursToAnswer = (new Date(job1.assignment.offer?.expiresAt) - Date.now()) / HOUR;
check("admin assigns Anna → only an OFFER: not assigned, state 'offered', answer within ~4 h",
  r.status === 200 && r.body.assignment?.state === "offered" && !job1.assignedWorker && job1.assignment.state === "offered" &&
  String(job1.assignment.offer.worker) === String(anna._id) && job1.assignment.offer.source === "admin" && hoursToAnswer > 3.9 && hoursToAnswer <= 4,
  { body: r.body, a: job1.assignment });
check("customer not informed yet; Anna gets the offer mail (please confirm, no street)",
  (await mails("cleanerAssigned", { bookingRef: job1.reference })) === 0 && (await mails("jobOffer", { to: "anna@t.local", bookingRef: job1.reference })) === 1 &&
  !/Invalidenstr/.test((await Email.findOne({ template: "jobOffer", bookingRef: job1.reference }))?.text ?? "Invalidenstr"));
r = await call("GET", `/customer/bookings/${job1._id}`, null, custT);
check("customer view: no cleaner, no offer data, state not 'offered'", r.status === 200 && !r.body.cleaner && r.body.booking.assignment?.offer === undefined && r.body.booking.assignment?.state !== "offered", r.body.booking?.assignment);
r = await call("GET", `/admin/bookings/${job1._id}`, null, adminT);
check("admin booking detail: waiting for Anna's confirmation, with deadline", r.body.booking?.assignment?.offer?.worker?.name === "Anna Nowak" && Boolean(r.body.booking.assignment.offer.expiresAt), r.body.booking?.assignment);
r = await call("GET", `/admin/dispatch?from=${day(5)}&days=1`, null, adminT);
const row = r.body.unassigned?.find((b) => b.reference === job1.reference);
check("dispatch overview: 'waiting for confirmation' – who and until when", row?.assignment.state === "offered" && row.assignment.offer?.worker.name === "Anna Nowak" && row.assignment.offer.expiresAt, row?.assignment);
r = await call("GET", `/admin/dispatch/bookings/${job1._id}`, null, adminT);
check("dispatch detail + history show the pending offer", r.body.booking?.assignment.offer?.worker.name === "Anna Nowak" && r.body.history.some((h) => h.action === "offered" && h.worker?.name === "Anna Nowak"), r.body.booking?.assignment);
check("offered job is not on the open board (not even for others)", !(await openRefs(benT)).includes(job1.reference) && !(await openRefs(annaT)).includes(job1.reference));
check("Anna sees it under 'Angebot für dich'; dashboard counts it", (await offerRefs(annaT)).includes(job1.reference) && (await call("GET", "/worker/me", null, annaT)).body.pendingOffers === 1);
r = await call("POST", `/worker/jobs/${job1._id}/offer/accept`, {}, benT);
check("another cleaner cannot accept Anna's offer (404 OFFER_NOT_FOUND)", r.status === 404 && r.body.code === "OFFER_NOT_FOUND", [r.status, r.body]);
r = await call("POST", `/worker/jobs/${job1._id}/accept`, {}, benT);
check("…nor claim it on the board (409)", r.status === 409, [r.status, r.body]);
r = await call("POST", `/worker/jobs/${job1._id}/offer/accept`, {}, annaT);
job1 = await Booking.findById(job1._id);
check("Anna accepts → final: assigned, offer cleared",
  r.status === 200 && String(job1.assignedWorker) === String(anna._id) && job1.assignment.state === "assigned" && !job1.assignment.offer?.worker, { r: r.body, a: job1.assignment });
check("only now the customer gets 'cleaner assigned'; Anna gets the job details",
  (await mails("cleanerAssigned", { bookingRef: job1.reference })) === 1 && (await mails("jobAutoAssigned", { to: "anna@t.local", bookingRef: job1.reference })) === 1);
check("history: offered (admin) → assigned (confirmed by the cleaner) → notified",
  job1.assignmentHistory.map((h) => h.action).join(",") === "offered,assigned,notified" && job1.assignmentHistory[1].details?.confirmedBy === "cleaner" && job1.assignmentHistory[1].byRole === "admin",
  job1.assignmentHistory.map((h) => [h.action, h.byRole]));
r = await call("POST", `/worker/jobs/${job1._id}/offer/accept`, {}, annaT);
check("accepting twice → 404 (nothing pending), still one 'cleaner assigned' mail", r.status === 404 && (await mails("cleanerAssigned", { bookingRef: job1.reference })) === 1, r.status);
check("the job is in Anna's upcoming list", ((await call("GET", "/worker/jobs?scope=upcoming", null, annaT)).body.jobs ?? []).some((j) => j.reference === job1.reference));

// ===========================================================================
// 2. Decline → back on the open board for everyone
// ===========================================================================
let job2 = await paidJob(day(6), "09:00");
await call("PATCH", `/admin/bookings/${job2._id}/assign`, { workerId: String(ben._id) }, adminT);
r = await call("POST", `/worker/jobs/${job2._id}/offer/decline`, { reason: "Arzttermin" }, benT);
job2 = await Booking.findById(job2._id);
check("Ben declines → offer gone, nobody assigned, Ben hidden from it",
  r.status === 200 && !job2.assignedWorker && !job2.assignment.offer?.worker && job2.jobOffer.declinedBy.map(String).includes(String(ben._id)) &&
  job2.assignmentHistory.some((h) => h.action === "offer_declined" && h.reason === "Arzttermin"), job2.assignment);
check("board mode: back on the open board for EVERY free cleaner (no window), not for Ben",
  (await openRefs(caraT)).includes(job2.reference) && (await openRefs(annaT)).includes(job2.reference) && !(await openRefs(benT)).includes(job2.reference) && !job2.jobOffer.priorityWorkers.length,
  job2.jobOffer);
check("office told about the decline", (await mails("adminNotification", { subject: new RegExp(`Angebot abgelehnt: ${job2.reference}`) })) === 1);
r = await call("POST", `/worker/jobs/${job2._id}/accept`, {}, caraT);
check("a cleaner accepting an open job on the board needs no extra confirmation", r.status === 200 && String((await Booking.findById(job2._id)).assignedWorker) === String(cara._id), r.body);

// ===========================================================================
// 3. No answer in time → expiry job → replacement (idempotent)
// ===========================================================================
let job3 = await paidJob(day(7), "09:00");
await call("PATCH", `/admin/bookings/${job3._id}/assign`, { workerId: String(cara._id) }, adminT);
await Booking.updateOne({ _id: job3._id }, { "assignment.offer.expiresAt": new Date(Date.now() - 1000) });
r = await call("POST", `/worker/jobs/${job3._id}/offer/accept`, {}, caraT);
check("accepting after the deadline → 409 OFFER_EXPIRED", r.status === 409 && r.body.code === "OFFER_EXPIRED", [r.status, r.body]);
let out = await expireAssignmentOffers();
job3 = await Booking.findById(job3._id);
check("expiry job: offer expired → back on the board (board mode)",
  out.expired === 1 && !job3.assignment.offer?.worker && !job3.assignedWorker && job3.assignmentHistory.some((h) => h.action === "offer_expired") && (await openRefs(annaT)).includes(job3.reference),
  { out, a: job3.assignment });
out = await expireAssignmentOffers();
check("expiry job is idempotent (second run does nothing)", out.expired === 0 && job3.assignmentHistory.filter((h) => h.action === "offer_expired").length === 1, out);
const housekeeping = await findJob("housekeeping").run();
check("expiry runs in the every-minute housekeeping job", typeof housekeeping.assignmentOffers?.expired === "number" && findJob("housekeeping").everyMs === 60_000, housekeeping.assignmentOffers);

// ===========================================================================
// 4. Overlap at accept time → 409
// ===========================================================================
let jobX = await paidJob(day(8), "09:00");
await call("PATCH", `/admin/bookings/${jobX._id}/assign`, { workerId: String(anna._id) }, adminT);
const jobY = await paidJob(day(8), "10:00");
await Booking.updateOne({ _id: jobY._id }, { "jobOffer.priorityWorkers": [], "jobOffer.priorityUntil": null, "jobOffer.openedAt": new Date() });
r = await call("PATCH", `/admin/bookings/${jobY._id}/assign`, { workerId: String(anna._id) }, adminT);
check("office cannot offer Anna an overlapping job while her offer is pending (409)", r.status === 409 && r.body.code === "WORKER_SCHEDULE_CONFLICT", [r.status, r.body]);
r = await call("POST", `/worker/jobs/${jobY._id}/accept`, {}, annaT);
check("Anna takes an overlapping open job herself on the board", r.status === 200, r.body);
r = await call("POST", `/worker/jobs/${jobX._id}/offer/accept`, {}, annaT);
jobX = await Booking.findById(jobX._id);
check("accepting the offer now overlaps → 409 WORKER_SCHEDULE_CONFLICT, offer still pending, nothing assigned",
  r.status === 409 && r.body.code === "WORKER_SCHEDULE_CONFLICT" && !jobX.assignedWorker && String(jobX.assignment.offer?.worker) === String(anna._id), [r.status, r.body]);
r = await call("POST", `/worker/jobs/${jobX._id}/offer/decline`, {}, annaT);
check("…she declines it instead → back on the board", r.status === 200 && (await openRefs(benT)).includes(jobX.reference), r.body);

// ===========================================================================
// 5. Board fallback: offer to the best cleaner; decline → next best (not the board)
// ===========================================================================
let jobF = await paidJob(day(9), "11:00");
const startF = jobTimeRange(jobF).start.getTime();
const adv = await advanceOpenJobs(startF - 23 * HOUR);
jobF = await Booking.findById(jobF._id);
const first = jobF.assignment.offer?.worker;
check("23 h before nobody accepted → fallback OFFER to the best free cleaner", adv.fallback >= 1 && first && jobF.assignment.offer.source === "fallback" && !jobF.assignedWorker, { adv, a: jobF.assignment });
r = await call("POST", `/worker/jobs/${jobF._id}/offer/decline`, {}, tokenOf.get(String(first)));
jobF = await Booking.findById(jobF._id);
check("fallback offer declined → next best cleaner gets an offer (decliner excluded)",
  r.status === 200 && jobF.assignment.offer?.worker && String(jobF.assignment.offer.worker) !== String(first) && jobF.assignment.excluded.map(String).includes(String(first)), jobF.assignment);
await call("POST", `/worker/jobs/${jobF._id}/offer/accept`, {}, tokenOf.get(String(jobF.assignment.offer.worker)));
check("…who confirms → assigned", Boolean((await Booking.findById(jobF._id)).assignedWorker));

// ===========================================================================
// 6. Recurring plan: first assignment needs confirmation; agreed cleaner → direct
// ===========================================================================
r = await call("POST", "/admin/customers", { name: "Paula Plan", email: "paula@t.local", phone: "0301234", locale: "de" }, adminT);
const paula = r.body.customer;
const planSlot = ((await call("GET", `/bookings/availability?date=${day(3)}&duration=120`)).body.data ?? []).find((s) => s.startTime === "14:00");
r = await call("POST", "/admin/bookings", {
  customerId: paula.id, serviceId: "home-cleaning", areaM2: 50, condition: "normal", frequency: "weekly", extras: [], durationMinutes: 120,
  preferredDate: day(3), slotId: planSlot.windowId, startTime: "14:00", customerDetails: { phone: "0301234", postcode: "10115", address: "Torstr. 1" }, paymentMethod: "invoice",
}, adminT);
const firstPlanJob = r.body.booking?.id;
let series = await BookingSeries.findOne({ createdFrom: firstPlanJob });
check("weekly plan created from the office booking (confirmed, invoice)", r.status === 201 && series && series.template.paymentMethod === "invoice", r.body);
r = await call("PATCH", `/admin/bookings/${firstPlanJob}/assign`, { workerId: String(ben._id) }, adminT);
check("new plan, first assignment → needs the cleaner's confirmation", r.body.assignment?.state === "offered" && !(await Booking.findById(firstPlanJob)).assignedWorker, r.body);
check("the offer tells Ben it is a regular plan", (await call("GET", "/worker/jobs/offers", null, benT)).body.offers?.find((o) => String(o._id) === String(firstPlanJob))?.offer.recurring === true);
r = await call("POST", `/worker/jobs/${firstPlanJob}/offer/accept`, {}, benT);
series = await BookingSeries.findById(series._id);
check("Ben accepts → assigned; 'agreed to the plan' recorded on the series", r.status === 200 && series.agreements.some((a) => String(a.worker) === String(ben._id)), series.agreements);
r = await call("PATCH", `/admin/series/${series._id}`, { preferredWorker: String(ben._id) }, adminT);
check("Ben is the plan's fixed cleaner; admin view shows he agreed", r.status === 200 && r.body.series.preferredWorkerAgreed === true, r.body.series);
RECURRING.generateDaysAhead = 14; // settings were saved meanwhile (default is now 5)
let gen = await generateDueOccurrences();
const occ1 = await Booking.findOne({ series: series._id, seriesIndex: 1 });
check("next occurrence → straight to Ben, no confirmation, no board",
  gen.created >= 1 && occ1?.status === "confirmed" && String(occ1.assignedWorker) === String(ben._id) && !occ1.assignment.offer?.worker && !(await openRefs(annaT)).includes(occ1.reference),
  occ1 && { w: occ1.assignedWorker, a: occ1.assignment, offer: occ1.jobOffer });
check("…customer gets 'cleaner assigned' for it right away", (await mails("cleanerAssigned", { bookingRef: occ1.reference })) === 1);

// Preferred cleaner who has NOT agreed yet: board priority window; accepting there = agreement
r = await call("PATCH", `/admin/series/${series._id}`, { preferredWorker: String(cara._id) }, adminT);
check("plan's fixed cleaner changed to Cara (not agreed yet)", r.status === 200 && r.body.series.preferredWorkerAgreed === false, r.body.series);
RECURRING.generateDaysAhead = 21;
gen = await generateDueOccurrences();
const occ2 = await Booking.findOne({ series: series._id, seriesIndex: 2 });
check("next occurrence: not assigned, reserved for Cara on the board (priority window)",
  occ2 && !occ2.assignedWorker && !occ2.assignment.offer?.worker && String(occ2.jobOffer.priorityWorker) === String(cara._id) &&
  (await openRefs(caraT)).includes(occ2.reference) && !(await openRefs(annaT)).includes(occ2.reference),
  occ2 && { offer: occ2.jobOffer, a: occ2.assignment });
r = await call("POST", `/worker/jobs/${occ2._id}/accept`, {}, caraT);
series = await BookingSeries.findById(series._id);
check("Cara accepts on the board → assigned at once (no extra step) and recorded as agreed",
  r.status === 200 && String((await Booking.findById(occ2._id)).assignedWorker) === String(cara._id) && series.agreements.some((a) => String(a.worker) === String(cara._id)), r.body);
RECURRING.generateDaysAhead = 14;

// ===========================================================================
// 7. Response window rules (admin-configurable)
// ===========================================================================
const probe = await Booking.findById(job1._id);
const S = jobTimeRange(probe).start.getTime();
const hrs = (now) => (offerDeadline(probe, now).getTime() - now) / HOUR;
check("window: 30 h ahead → 4 h", Math.abs(hrs(S - 30 * HOUR) - 4) < 1e-6, hrs(S - 30 * HOUR));
check("window: 10 h ahead (within 24 h) → 60 min", Math.abs(hrs(S - 10 * HOUR) - 1) < 1e-6, hrs(S - 10 * HOUR));
check("window: 2.5 h ahead → ends 2 h before the start (30 min)", Math.abs(hrs(S - 2.5 * HOUR) - 0.5) < 1e-6, hrs(S - 2.5 * HOUR));
check("window: 1 h ahead → at least 15 min, never past the start", Math.abs(hrs(S - HOUR) - 0.25) < 1e-6 && Math.abs(hrs(S - 10 * 60_000) - 10 / 60) < 1e-6, [hrs(S - HOUR), hrs(S - 10 * 60_000)]);
r = await call("GET", "/admin/settings", null, adminT);
const policies = r.body.settings.policies;
r = await call("PUT", "/admin/settings", { policies: { ...policies, assignment: { ...policies.assignment, confirmHours: 6, confirmUrgentMinutes: 90 } } }, adminT);
check("admin sets the response window (6 h / 90 min)", r.status === 200 && POLICIES.assignment.confirmHours === 6 && Math.abs(hrs(S - 30 * HOUR) - 6) < 1e-6 && Math.abs(hrs(S - 10 * HOUR) - 1.5) < 1e-6, r.body.settings?.policies?.assignment);
r = await call("PUT", "/admin/settings", { policies: { ...policies, assignment: { ...policies.assignment, confirmUrgentMinutes: 5 } } }, adminT);
check("response window below 15 min → 422", r.status === 422, r.status);
await call("PUT", "/admin/settings", { policies }, adminT);

// ===========================================================================
// 8. Auto mode: next best candidate on decline / timeout; nobody → needs attention
// ===========================================================================
r = await call("PUT", "/admin/settings", { policies: { ...policies, assignment: { ...policies.assignment, mode: "auto" } } }, adminT);
check("switched to auto mode", r.status === 200 && POLICIES.assignment.mode === "auto");
let jobA = await paidJob(day(11), "11:00");
const w1 = jobA.assignment.offer?.worker;
check("auto mode: after payment the best cleaner gets an OFFER, customer not informed yet",
  jobA.assignment.state === "offered" && w1 && !jobA.assignedWorker && jobA.assignment.offer.source === "auto" && (await mails("cleanerAssigned", { bookingRef: jobA.reference })) === 0, jobA.assignment);
r = await call("POST", `/worker/jobs/${jobA._id}/offer/decline`, {}, tokenOf.get(String(w1)));
jobA = await Booking.findById(jobA._id);
const w2 = jobA.assignment.offer?.worker;
check("decline → next best candidate gets the offer (decliner excluded)", r.status === 200 && w2 && String(w2) !== String(w1) && jobA.assignment.offer.source === "replacement", jobA.assignment);
await Booking.updateOne({ _id: jobA._id }, { "assignment.offer.expiresAt": new Date(Date.now() - 1000) });
out = await expireAssignmentOffers();
jobA = await Booking.findById(jobA._id);
const w3 = jobA.assignment.offer?.worker;
check("no answer in time → the third cleaner gets the offer", out.expired === 1 && w3 && ![String(w1), String(w2)].includes(String(w3)), { out, a: jobA.assignment });
r = await call("POST", `/worker/jobs/${jobA._id}/offer/decline`, {}, tokenOf.get(String(w3)));
jobA = await Booking.findById(jobA._id);
check("everybody declined / did not answer → needs attention (admin informed, customer gets alternatives)",
  jobA.assignment.state === "needs_attention" && !jobA.assignment.offer?.worker && !jobA.assignedWorker &&
  (await mails("adminNotification", { subject: new RegExp(`Keine Reinigungskraft gefunden: ${jobA.reference}`) })) === 1 && (await mails("noCleanerAvailable", { bookingRef: jobA.reference })) === 1,
  jobA.assignment);

// Office override in dispatch: still an offer – no silent bypass of the confirmation
r = await call("POST", `/admin/dispatch/bookings/${jobA._id}/assign`, { workerId: String(w1), override: true, reason: "Kundin wünscht Anna" }, adminT);
jobA = await Booking.findById(jobA._id);
check("dispatch assign with override → still an offer the cleaner confirms", r.status === 200 && r.body.state === "offered" && !jobA.assignedWorker && String(jobA.assignment.offer?.worker) === String(w1), [r.status, r.body]);
r = await call("POST", `/admin/dispatch/bookings/${jobA._id}/offer/withdraw`, {}, adminT);
jobA = await Booking.findById(jobA._id);
check("office withdraws the offer → offer gone (history 'offer_withdrawn')", r.status === 200 && !(String(jobA.assignment.offer?.worker ?? "") === String(w1)) && jobA.assignmentHistory.some((h) => h.action === "offer_withdrawn"), [r.status, r.body, jobA.assignment]);

// Offer + withdrawal are visible in Admin → Protokoll (audit-logs filtered by the booking)
r = await call("GET", `/admin/audit-logs?entityId=${jobA._id}&limit=100`, null, adminT);
const auditActions = (r.body.logs ?? []).map((l) => l.action);
check("audit log lists the office offer and its withdrawal for the booking", r.status === 200 && auditActions.includes("booking.worker.offered") && auditActions.includes("booking.worker.offer_withdrawn"), auditActions);

// Internal admin notes are audited (before/after), unchanged saves add no entry
r = await call("PATCH", `/admin/bookings/${jobA._id}/notes`, { adminNotes: "Schlüssel beim Nachbarn" }, adminT);
await call("PATCH", `/admin/bookings/${jobA._id}/notes`, { adminNotes: "Schlüssel beim Nachbarn" }, adminT);
const notesAudit = await AuditLog.find({ entityId: jobA._id, action: "booking.notes.updated" }).lean();
check("admin note → one audit entry 'booking.notes.updated' with before/after (no duplicate for an unchanged save)", r.status === 200 && notesAudit.length === 1 && notesAudit[0].after?.adminNotes === "Schlüssel beim Nachbarn" && notesAudit[0].before?.adminNotes === "", notesAudit);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
