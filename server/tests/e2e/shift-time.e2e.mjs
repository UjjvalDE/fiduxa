// E2E: shift time management – actual start, late-start recovery (≤ 15 min:
// nothing; > 15 min: end moved, not billable, capped by the next job) and paid
// extensions in both directions (cleaner → customer, customer → cleaner):
// accept → pay → active, decline, withdraw, no duplicates, no double charge,
// time log + dashboards. PayPal is a local mock; separate test DB.
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, ALWAYS_AVAILABLE, BERLIN_WIDE, confirmOffer, pinBerlinClock } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_shift_time");
// Clock-independent: the late-start / extension scenarios run at 11:00 Berlin time
// whenever the suite runs (late evening runs used to cross midnight)
pinBerlinClock("11:00");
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
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: Email } = await import(ROOT + "/src/models/email.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { applyPaidAdjustment } = await import(ROOT + "/src/services/money-policies.service.js");
const { OPERATIONS } = await import(ROOT + "/src/config/pricing.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const call = apiClient(base);
const { check, summary } = createChecker();
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const mails = (template, to) => Email.countDocuments({ template, ...(to && { to }) });

// "HH:MM" in Berlin, `offset` minutes from now
const berlinHHMM = (offset = 0) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(Date.now() + offset * 60000));
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const nowMin = toMin(berlinHHMM());
if (nowMin < 90 || nowMin > 18 * 60) console.log(`NOTE: Berlin time ${berlinHHMM()} – late-start checks assume a daytime run`);

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
await User.create({
  name: "Anna Nowak", email: "anna@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: "Anna",
});
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const annaId = (await User.findOne({ email: "anna@t.local" }))._id;
const annaT = await login("anna@t.local");
let r = await call("POST", "/auth/register", { name: "Kunde Klara", email: "klara@t.local", password: "Password12345" });
const custT = r.body.token;
await call("POST", "/admin/slots", { from: day(1), to: day(12), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00" }, { startTime: "13:00" }], capacity: 5 }, adminT);

const slotsOf = async (d) => (await call("GET", `/bookings/availability?date=${d}`)).body.data;
const paidBooking = async (d, startTime) => {
  const slot = (await slotsOf(d)).find((s) => s.startTime === startTime);
  const res = await call("POST", "/bookings", {
    serviceId: "home-cleaning", areaM2: 50, name: "Kunde Klara", email: "klara@t.local", phone: "030123456", postcode: "10115",
    address: "Invalidenstr. 5", preferredDate: d, slotId: slot.id, earlyStartConsent: true, paymentMethod: "paypal",
  }, custT);
  const id = res.body.booking?.id;
  const orderId = new URL(res.body.checkoutUrl).searchParams.get("token");
  await call("POST", "/payments/paypal/capture", { bookingId: id, orderId }, custT);
  return id;
};
// Accepted by Anna on its own day, then moved to today at `start` (HH:MM)
const todayJob = async (d, start) => {
  const id = await paidBooking(d, "08:00");
  await confirmOffer(id); // auto mode: the payment created an offer – Anna confirms
  await call("POST", `/worker/jobs/${id}/accept`, null, annaT); // board mode
  const b = await Booking.findById(id);
  if (String(b.assignedWorker) !== String(annaId)) throw new Error(`not assigned to Anna: ${b.assignedWorker}`);
  await Booking.updateOne({ _id: id }, { $set: { preferredDate: todayInBerlin(), slot: start, slotEnd: hhmm(toMin(start) + b.estimate.durationMinutes) } });
  return Booking.findById(id);
};
const payOrder = (adj) => new URL(adj.checkoutUrl).searchParams.get("token");

// ---------- 1. Late start ≤ 15 min: nothing changes ----------
let a = await todayJob(day(2), berlinHHMM(-10));
const aEnd = a.slotEnd;
const aTotal = a.pricing.totalCents;
const paymentsBefore = await Payment.countDocuments();
r = await call("POST", `/worker/jobs/${a._id}/start`, null, annaT);
a = await Booking.findById(a._id);
check("start records the actual start time", r.status === 200 && a.timing.actualStartAt && Math.abs(a.timing.actualStartAt - Date.now()) < 60e3 && a.job.startedAt, a.timing);
check("≤ 15 min late → no adjustment (end, duration, price unchanged, no charge)",
  r.body.lateStart.lateMinutes >= 9 && r.body.lateStart.lateMinutes <= 11 && r.body.lateStart.recoveredMinutes === 0 && a.slotEnd === aEnd && a.pricing.totalCents === aTotal && !a.timing.recoveredMinutes && (await Payment.countDocuments()) === paymentsBefore,
  { late: r.body.lateStart, end: a.slotEnd });
check("time log: 'started' entry (on time / within grace)", a.timeLog.length === 1 && a.timeLog[0].type === "started" && a.timeLog[0].fromEnd === aEnd && a.timeLog[0].toEnd === aEnd, a.timeLog);
await call("POST", `/worker/jobs/${a._id}/complete`, {}, annaT);
a = await Booking.findById(a._id);
check("cleaner pay for the full booked duration", a.workerPayout.minutes === a.estimate.durationMinutes, a.workerPayout);

// ---------- 2. Late start > 15 min: end moved, not billable ----------
let b = await todayJob(day(3), berlinHHMM(-20));
const bStart = b.slot;
const bEnd = b.slotEnd;
const bDuration = b.estimate.durationMinutes;
const bTotal = b.pricing.totalCents;
const paymentsB = await Payment.countDocuments();
r = await call("POST", `/worker/jobs/${b._id}/start`, null, annaT);
b = await Booking.findById(b._id);
const late = r.body.lateStart?.lateMinutes;
check("> 15 min late → missed time added to the end (10:00–13:00, start 10:20 → 13:20)",
  late >= 19 && late <= 21 && r.body.lateStart.recoveredMinutes === late && b.slotEnd === hhmm(toMin(bEnd) + late) && b.timing.recoveredMinutes === late,
  { late: r.body.lateStart, end: b.slotEnd, bEnd });
check("recovered time NOT billable: price, duration, payments unchanged",
  b.pricing.totalCents === bTotal && b.estimate.durationMinutes === bDuration && (await Payment.countDocuments()) === paymentsB && b.priceAdjustments.length === 0,
  { total: b.pricing.totalCents, d: b.estimate.durationMinutes });
check("original schedule kept (timing.originalSlotEnd / scheduledStart)", b.timing.originalSlotEnd === bEnd && b.timing.scheduledStart === bStart && b.timing.originalDurationMinutes === bDuration, b.timing);
check("time log: late_start with original → adjusted end", b.timeLog.at(-1).type === "late_start" && b.timeLog.at(-1).fromEnd === bEnd && b.timeLog.at(-1).toEnd === b.slotEnd && b.timeLog.at(-1).minutes === late, b.timeLog);
r = await call("GET", `/customer/bookings/${b._id}`, null, custT);
let st = r.body.shiftTime;
check("customer dashboard: original start/end, arrival, adjusted end",
  r.status === 200 && st.scheduledStart === bStart && st.originalEnd === bEnd && st.expectedEnd === b.slotEnd && st.recoveredMinutes === late && st.actualStartAt && st.totalDurationMinutes === bDuration + late && st.billableDurationMinutes === bDuration && !("cappedBy" in st) && !("timeLog" in r.body.booking),
  st);
r = await call("GET", `/worker/jobs/${b._id}`, null, annaT);
check("cleaner dashboard: shift times incl. late-start log", r.body.job.shiftTime?.recoveredMinutes === late && r.body.job.shiftTime.originalEnd === bEnd && r.body.job.shiftTime.log.some((e) => e.type === "late_start"), r.body.job.shiftTime);

// ---------- 3. Cleaner request → customer accepts → pays → active ----------
r = await call("POST", `/worker/jobs/${b._id}/extra-time`, { minutes: 30 }, annaT);
const reqB = r.body.request;
check("cleaner requests 30 min without a reason (optional) → 201 proposed", r.status === 201 && reqB.status === "proposed" && reqB.newSlotEnd === hhmm(toMin(b.slotEnd) + 30), r.body);
check("customer notified about the request", (await mails("extraTime.request", "klara@t.local")) === 1);
r = await call("POST", `/worker/jobs/${b._id}/extra-time`, { minutes: 15, reason: "Noch das Bad" }, annaT);
check("duplicate cleaner request → 409 EXTENSION_OPEN", r.status === 409 && r.body.code === "EXTENSION_OPEN", r.body);
r = await call("POST", `/customer/bookings/${b._id}/extensions`, { minutes: 15 }, custT);
check("customer request while one is open → 409 EXTENSION_OPEN", r.status === 409 && r.body.code === "EXTENSION_OPEN", r.body);
r = await call("POST", `/worker/jobs/${b._id}/extra-time/${reqB.id}`, { decision: "accept" }, annaT);
check("cleaner cannot answer own request → 403", r.status === 403 && r.body.code === "EXTENSION_NOT_YOURS", r.body);
r = await call("GET", `/customer/bookings/${b._id}`, null, custT);
const shownB = r.body.booking.priceAdjustments.find((x) => String(x._id) === String(reqB.id));
check("customer sees duration + cost of the request", shownB.minutes === 30 && shownB.deltaCents === Math.round((30 / 60) * b.estimate.hourlyRateCents) && r.body.extension.possible === false, { shownB, ext: r.body.extension });

const ordersBefore = paypal.created;
const [ap1, ap2] = await Promise.all([
  call("POST", `/customer/bookings/${b._id}/adjustments/${reqB.id}`, { decision: "approve" }, custT),
  call("POST", `/customer/bookings/${b._id}/adjustments/${reqB.id}`, { decision: "approve" }, custT),
]);
b = await Booking.findById(b._id);
let adjB = b.priceAdjustments.id(reqB.id);
check("double approval → one 200, one 409, ONE pay link", [ap1.status, ap2.status].sort().join() === "200,409" && paypal.created === ordersBefore + 1, { s: [ap1.status, ap2.status], created: paypal.created - ordersBefore });
check("accepted → waiting for payment: duration/end/price unchanged, 30 min held",
  adjB.status === "open" && b.estimate.durationMinutes === bDuration && b.slotEnd === hhmm(toMin(bEnd) + late) && b.pricing.totalCents === bTotal && b.timing.holdMinutes === 30,
  { s: adjB.status, d: b.estimate.durationMinutes, e: b.slotEnd, h: b.timing.holdMinutes });
check("accept notifications to both parties", (await mails("extraTime.approved", "klara@t.local")) === 1 && (await mails("extraTime.worker.approved", "anna@t.local")) === 1);
r = await call("GET", `/worker/jobs/${b._id}`, null, annaT);
check("cleaner sees 'waiting for payment' (no prices)", r.body.job.extraTimeRequests.find((x) => String(x.id) === String(reqB.id))?.status === "open" && r.body.job.shiftTime.pending?.status === "open" && !("deltaCents" in r.body.job.extraTimeRequests[0]), r.body.job.extraTimeRequests);

const orderB = payOrder(adjB);
paypal.nextCapture = "DECLINED";
r = await call("POST", "/payments/paypal/capture", { bookingId: String(b._id), orderId: orderB }, custT);
b = await Booking.findById(b._id);
check("failed payment → extension NOT active", r.status === 402 && b.estimate.durationMinutes === bDuration && b.priceAdjustments.id(reqB.id).status === "open", { s: r.status, d: b.estimate.durationMinutes });
const capturesBefore = paypal.captures;
r = await call("POST", "/payments/paypal/capture", { bookingId: String(b._id), orderId: orderB }, custT);
b = await Booking.findById(b._id);
adjB = b.priceAdjustments.id(reqB.id);
const endAfterB = hhmm(toMin(bEnd) + late + 30);
check("paid → extension active: duration +30, end +30, price + delta, hold released",
  r.status === 200 && adjB.status === "paid" && adjB.appliedAt && b.estimate.durationMinutes === bDuration + 30 && b.slotEnd === endAfterB && b.pricing.totalCents === bTotal + adjB.deltaCents && b.timing.holdMinutes === 0,
  { s: r.status, d: b.estimate.durationMinutes, e: b.slotEnd, t: b.pricing.totalCents });
r = await call("POST", "/payments/paypal/capture", { bookingId: String(b._id), orderId: orderB }, custT);
const payB = await Payment.findOne({ purpose: "adjustment", adjustment: reqB.id, status: "paid" });
await applyPaidAdjustment(payB); // webhook replay
b = await Booking.findById(b._id);
check("no double charge / double apply (repeat capture + webhook replay)",
  r.status === 200 && paypal.captures === capturesBefore + 1 && b.estimate.durationMinutes === bDuration + 30 && b.pricing.totalCents === bTotal + adjB.deltaCents && (await Payment.countDocuments({ purpose: "adjustment", adjustment: reqB.id, status: "paid" })) === 1,
  { captures: paypal.captures - capturesBefore, d: b.estimate.durationMinutes });
const bookingPay = await Payment.findOne({ booking: b._id, purpose: { $ne: "adjustment" }, status: "paid" });
check("separate payment records: booking amount vs. extension", bookingPay && payB && bookingPay.amountCents === b.payment.amountCents && payB.amountCents === adjB.deltaCents && String(bookingPay._id) !== String(payB._id), { booking: bookingPay?.amountCents, ext: payB?.amountCents });
check("paid notifications to both parties", (await mails("extraTime.paid", "klara@t.local")) === 1 && (await mails("extraTime.worker.paid", "anna@t.local")) === 1);
check("time log: requested → accepted → active", ["extension_requested", "extension_accepted", "extension_active"].every((t) => b.timeLog.some((e) => e.type === t)) && b.timeLog.find((e) => e.type === "extension_active").toEnd === endAfterB, b.timeLog.map((e) => e.type));
r = await call("GET", `/customer/bookings/${b._id}`, null, custT);
st = r.body.shiftTime;
check("customer dashboard: extension minutes, final expected end, total duration", st.extensionMinutes === 30 && st.expectedEnd === endAfterB && st.recoveredMinutes === late && st.totalDurationMinutes === bDuration + 30 + late && st.originalEnd === bEnd, st);
await call("POST", `/worker/jobs/${b._id}/complete`, {}, annaT);
b = await Booking.findById(b._id);
check("cleaner pay: paid extension counts, recovered late time does not", b.workerPayout.minutes === bDuration + 30 && b.workerPayout.grossCents === b.pricing.totalCents, b.workerPayout);

// ---------- 4. Overlap cap: late-start recovery limited by the next job ----------
const buffer = OPERATIONS.travelBufferMinutes;
let c = await todayJob(day(4), berlinHHMM(-40));
const cEnd = c.slotEnd;
const nextStart = hhmm(toMin(cEnd) + buffer + 10);
const d = await todayJob(day(5), nextStart);
r = await call("POST", `/worker/jobs/${c._id}/start`, null, annaT);
c = await Booking.findById(c._id);
const lateC = r.body.lateStart?.lateMinutes;
check("late 40 min, next job leaves 10 min → only 10 min added, rest recorded",
  r.status === 200 && lateC >= 39 && r.body.lateStart.recoveredMinutes === 10 && c.timing.unrecoveredMinutes === lateC - 10 && c.timing.cappedBy === d.reference && c.slotEnd === hhmm(toMin(cEnd) + 10),
  { late: r.body.lateStart, end: c.slotEnd, cEnd, nextStart });
check("capped recovery in the time log", c.timeLog.at(-1).type === "late_start" && c.timeLog.at(-1).minutes === 10, c.timeLog.at(-1));
r = await call("GET", `/worker/jobs/${c._id}`, null, annaT);
check("cleaner sees which job capped it", r.body.job.shiftTime.cappedBy === d.reference && r.body.job.shiftTime.unrecoveredMinutes === lateC - 10, r.body.job.shiftTime);
r = await call("POST", `/worker/jobs/${c._id}/extra-time`, { minutes: 15 }, annaT);
check("extension into the next job → 409 WORKER_SCHEDULE_CONFLICT", r.status === 409 && r.body.code === "WORKER_SCHEDULE_CONFLICT", r.body);
r = await call("GET", `/customer/bookings/${c._id}`, null, custT);
check("customer options: no extension fits before the next job", r.body.extension.possible === true && r.body.extension.options.length === 4 && r.body.extension.options.every((o) => !o.available), r.body.extension);
r = await call("POST", `/customer/bookings/${c._id}/extensions`, { minutes: 15 }, custT);
check("customer extension into the next job → 409", r.status === 409 && r.body.code === "WORKER_SCHEDULE_CONFLICT", r.body);
await call("POST", `/worker/jobs/${c._id}/complete`, {}, annaT);
c = await Booking.findById(c._id);
check("capped job still billed/paid as booked", c.workerPayout.minutes === c.estimate.durationMinutes && c.priceAdjustments.length === 0, c.workerPayout);

// ---------- 5. Customer request → cleaner declines → unchanged + both notified ----------
const eId = await paidBooking(day(7), "13:00");
await confirmOffer(eId); // auto mode: offer from the payment, Anna confirms
await call("POST", `/worker/jobs/${eId}/accept`, null, annaT); // board mode
let e = await Booking.findById(eId);
const eEnd = e.slotEnd;
const eDuration = e.estimate.durationMinutes;
const eTotal = e.pricing.totalCents;
r = await call("GET", `/customer/bookings/${eId}`, null, custT);
const opt45 = r.body.extension.options.find((o) => o.minutes === 45);
check("customer sees options 15/30/45/60 with cost + new end", r.body.extension.possible && r.body.extension.options.map((o) => o.minutes).join() === "15,30,45,60" && opt45.available && opt45.priceCents === Math.round(0.75 * e.estimate.hourlyRateCents) && opt45.newEnd === hhmm(toMin(eEnd) + 45), r.body.extension);
r = await call("POST", `/customer/bookings/${eId}/extensions`, { minutes: 20 }, custT);
check("customer: only 15/30/45/60 → 400/422", r.status === 400 || r.status === 422, r.status);
const [cr1, cr2] = await Promise.all([
  call("POST", `/customer/bookings/${eId}/extensions`, { minutes: 45, reason: "Fenster bitte auch" }, custT),
  call("POST", `/customer/bookings/${eId}/extensions`, { minutes: 45, reason: "Fenster bitte auch" }, custT),
]);
check("two simultaneous customer requests → exactly one created", [cr1.status, cr2.status].sort().join() === "201,409", [cr1.body, cr2.body]);
const reqE = (cr1.status === 201 ? cr1 : cr2).body.request;
e = await Booking.findById(eId);
check("customer request: proposed, origin customer, cost shown, answer by the start at the latest",
  reqE.status === "proposed" && reqE.origin === "customer" && reqE.deltaCents === opt45.priceCents && new Date(reqE.expiresAt) <= new Date(Date.now() + 24 * 3600e3 + 1000) && e.priceAdjustments.filter((x) => x.origin === "customer").length === 1,
  reqE);
check("cleaner notified about the customer request", (await mails("extraTime.worker.request", "anna@t.local")) === 1);
r = await call("POST", `/customer/bookings/${eId}/adjustments/${reqE.id}`, { decision: "approve" }, custT);
check("customer cannot approve own request → 403", r.status === 403 && r.body.code === "EXTENSION_NOT_YOURS", r.body);
r = await call("GET", `/worker/jobs/${eId}`, null, annaT);
check("cleaner dashboard shows the request to answer", r.body.job.extraTimeRequests.find((x) => String(x.id) === String(reqE.id))?.needsMyAnswer === true, r.body.job.extraTimeRequests);
const declinedC = await mails("extraTime.declined", "klara@t.local");
const declinedW = await mails("extraTime.worker.declined", "anna@t.local");
r = await call("POST", `/worker/jobs/${eId}/extra-time/${reqE.id}`, { decision: "decline" }, annaT);
e = await Booking.findById(eId);
check("cleaner declines → declined, duration/end/price unchanged, nothing charged",
  r.status === 200 && e.priceAdjustments.id(reqE.id).status === "declined" && e.estimate.durationMinutes === eDuration && e.slotEnd === eEnd && e.pricing.totalCents === eTotal && !(e.timing?.holdMinutes > 0) && (await Payment.countDocuments({ adjustment: reqE.id })) === 0,
  { s: r.status, adj: e.priceAdjustments.id(reqE.id)?.status });
check("decline: both parties notified", (await mails("extraTime.declined", "klara@t.local")) === declinedC + 1 && (await mails("extraTime.worker.declined", "anna@t.local")) === declinedW + 1);
check("time log: extension_declined", e.timeLog.some((x) => x.type === "extension_declined"), e.timeLog.map((x) => x.type));
r = await call("POST", `/worker/jobs/${eId}/extra-time/${reqE.id}`, { decision: "accept" }, annaT);
check("decided request cannot be answered again → 409", r.status === 409, r.status);

// ---------- 6. Customer request → cleaner accepts → withdraw / pay ----------
r = await call("POST", `/customer/bookings/${eId}/extensions`, { minutes: 15 }, custT);
const reqE2 = r.body.request;
r = await call("POST", `/worker/jobs/${eId}/extra-time/${reqE2.id}`, { decision: "accept" }, annaT);
e = await Booking.findById(eId);
const adjE2 = e.priceAdjustments.id(reqE2.id);
check("cleaner accepts → pay link, 15 min held, nothing active yet", r.status === 200 && adjE2.status === "open" && /paypal/.test(adjE2.checkoutUrl) && e.timing.holdMinutes === 15 && e.estimate.durationMinutes === eDuration, { s: r.status, adj: adjE2?.status, h: e.timing?.holdMinutes });
r = await call("POST", `/customer/bookings/${eId}/extensions/${reqE2.id}/withdraw`, null, custT);
e = await Booking.findById(eId);
check("customer withdraws the unpaid extension → hold released, pay link expired",
  r.status === 200 && e.priceAdjustments.id(reqE2.id).status === "withdrawn" && e.timing.holdMinutes === 0 && (await Payment.countDocuments({ adjustment: reqE2.id, status: "created" })) === 0,
  { s: r.status, h: e.timing.holdMinutes });
r = await call("POST", "/payments/paypal/capture", { bookingId: eId, orderId: payOrder(adjE2) }, custT);
e = await Booking.findById(eId);
check("paying a withdrawn extension is refused – no money taken, no time added", r.status === 402 && e.estimate.durationMinutes === eDuration && e.priceAdjustments.id(reqE2.id).status === "withdrawn", { s: r.status });

r = await call("POST", `/customer/bookings/${eId}/extensions`, { minutes: 60 }, custT);
const reqE3 = r.body.request;
r = await call("POST", `/worker/jobs/${eId}/extra-time/${reqE3.id}`, { decision: "accept" }, annaT);
e = await Booking.findById(eId);
r = await call("POST", "/payments/paypal/capture", { bookingId: eId, orderId: payOrder(e.priceAdjustments.id(reqE3.id)) }, custT);
e = await Booking.findById(eId);
check("customer request accepted + paid → active: duration +60, end +60, price + delta",
  r.status === 200 && e.priceAdjustments.id(reqE3.id).status === "paid" && e.estimate.durationMinutes === eDuration + 60 && e.slotEnd === hhmm(toMin(eEnd) + 60) && e.pricing.totalCents === eTotal + e.priceAdjustments.id(reqE3.id).deltaCents && e.timing.originalSlotEnd === eEnd,
  { s: r.status, d: e.estimate.durationMinutes, end: e.slotEnd });
r = await call("GET", `/customer/bookings/${eId}`, null, custT);
check("dashboard after payment: original end kept, new expected end, extension listed", r.body.shiftTime.originalEnd === eEnd && r.body.shiftTime.expectedEnd === e.slotEnd && r.body.shiftTime.extensionMinutes === 60, r.body.shiftTime);

// ---------- 7. Accepted but unpaid when the job ends → expires, nothing charged ----------
await Booking.updateOne({ _id: d._id }, { $set: { status: "cancelled" } }); // free the afternoon again
let f = await todayJob(day(9), berlinHHMM(-5));
await call("POST", `/worker/jobs/${f._id}/start`, null, annaT);
r = await call("POST", `/worker/jobs/${f._id}/extra-time`, { minutes: 15 }, annaT);
const reqF = r.body.request;
await call("POST", `/customer/bookings/${f._id}/adjustments/${reqF.id}`, { decision: "approve" }, custT);
await call("POST", `/worker/jobs/${f._id}/complete`, {}, annaT);
f = await Booking.findById(f._id);
check("job completed before payment → extension expired, hold released, pay link expired",
  f.priceAdjustments.id(reqF.id).status === "expired" && f.timing.holdMinutes === 0 && (await Payment.countDocuments({ adjustment: reqF.id, status: "created" })) === 0 && f.workerPayout.minutes === f.estimate.durationMinutes,
  { s: f.priceAdjustments.id(reqF.id).status, h: f.timing.holdMinutes });

server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
