// E2E: cleaning plan – the customer picks and pays the next appointment
//   – options around the next plan date (±3 days), same cleaner first
//   – booking the pick → reserved for that cleaner, payment page; confirmed only when paid
//   – a second pick replaces an unpaid one; a paid next appointment must be moved instead
//   – same cleaner unavailable → other cleaners' times (marked)
//   – safety net: nothing booked 5 days before the plan date → reserved automatically
//     with a payment link, payment due 24 h before the start
//   – only the plan's own customer
import { ROOT, prepareEnv, createChecker, apiClient, startMollieMock, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_plan_next");
delete process.env.LEGACY_PAYPAL_TESTS;
delete process.env.ASSIGNMENT_MODE;
process.env.EMAIL_TRANSPORT = "json";
const mollie = await startMollieMock();
process.env.MOLLIE_API_BASE = mollie.url;
process.env.MOLLIE_DEMO_KEY = "test_mockdemokey123";

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: BookingSeries } = await import(ROOT + "/src/models/booking-series.model.js");
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: EmailMessage } = await import(ROOT + "/src/models/email.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { generateDueOccurrences } = await import(ROOT + "/src/services/recurring-series.service.js");
const { RECURRING } = await import(ROOT + "/src/config/pricing.js");
const { todayInBerlin, DAY_MS, slotStartInstant } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const call = apiClient(base);
const { check, summary } = createChecker();
const dayDate = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS);
const day = (n) => dayDate(n).toISOString().slice(0, 10);
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const webhook = async (id) =>
  (await fetch(`${base}/payments/mollie/webhook`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${encodeURIComponent(id)}` })).status;
const pay = async (bookingId) => {
  const p = await Payment.findOne({ booking: bookingId, purpose: "booking" }).sort({ createdAt: -1 });
  mollie.setStatus(p.checkoutSessionId, "paid");
  await webhook(p.checkoutSessionId);
};

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const mkWorker = (name, email) =>
  User.create({
    name, email, password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
    workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: name,
  });
const anna = await mkWorker("Anna Nowak", "anna@t.local");
await mkWorker("Ben Weber", "ben@t.local");
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const custT = (await call("POST", "/auth/register", { name: "Kunde Klara", email: "klara@t.local", password: "Password12345" })).body.token;
const otherT = (await call("POST", "/auth/register", { name: "Fiese Franka", email: "franka@t.local", password: "Password12345" })).body.token;
await call("POST", "/admin/slots", { from: day(1), to: day(40), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 4 }, adminT);

// ---------- first booking of a weekly online plan, paid, done by Anna ----------
const slots = (await call("GET", `/bookings/availability?date=${day(2)}&duration=120`)).body.data;
const s9 = slots.find((s) => s.startTime === "09:00") ?? slots[0];
let r = await call("POST", "/bookings", {
  serviceId: "home-cleaning", areaM2: 60, name: "Kunde Klara", email: "klara@t.local", phone: "030123456", postcode: "10115", address: "Invalidenstr. 5",
  preferredDate: day(2), slotId: s9.windowId, startTime: s9.startTime, earlyStartConsent: true, paymentMethod: "mollie", frequency: "weekly",
}, custT);
const first = r.body.booking?.id;
await pay(first);
const series = await BookingSeries.findOne({ createdFrom: first });
check("weekly online plan created after payment", Boolean(series) && series.template.paymentMethod === "online", series?.template?.paymentMethod);
await Booking.updateOne({ _id: first }, { $set: { assignedWorker: anna._id, status: "completed", "job.completedAt": new Date() } });
const planDate = iso(series.nextDate); // day(9)

// ---------- options ----------
r = await call("GET", `/customer/series/${series._id}/next-options`, null, otherT);
check("other customers cannot see the plan", r.status === 404);
r = await call("GET", `/customer/series/${series._id}/next-options`, null, custT);
const opt = r.body.options;
check("options: same cleaner (last cleaning) + price", r.status === 200 && opt.cleaner?.firstName === "Anna" && opt.priceCents > 0, opt?.cleaner);
check("days around the plan date (±3), all times with Anna", opt.days.length >= 5 && opt.days.every((d) => Math.abs(new Date(d.date) - new Date(planDate)) <= 3 * DAY_MS) && opt.days.every((d) => d.times.every((t) => t.sameCleaner)), opt.days.map((d) => iso(d.date)));
check("plan time is offered first", opt.days.find((d) => iso(d.date) === planDate)?.times[0]?.startTime === "09:00");

// ---------- pick ----------
const pickDay = iso(opt.days[0].date);
r = await call("POST", `/customer/series/${series._id}/next`, { date: pickDay, startTime: "11:00", sameCleaner: true }, custT);
const nb1 = r.body.booking?.id;
let nb = await Booking.findById(nb1);
check("pick → reserved for Anna, payment page, NOT confirmed yet", r.status === 201 && r.body.payUrl && nb.status === "payment_pending" && String(nb.requestedWorker) === String(anna._id) && nb.slot === "11:00", [r.status, r.body.message, nb?.status]);
check("customer is paying right now → short checkout hold", nb.holdExpiresAt.getTime() - Date.now() < 60 * 60 * 1000);
let s2 = await BookingSeries.findById(series._id);
check("plan rhythm continues from the chosen date", iso(s2.nextDate) === iso(new Date(new Date(pickDay).getTime() + 7 * DAY_MS)), [iso(s2.nextDate), pickDay]);

// second pick replaces the unpaid one
const pick2 = iso(opt.days[1].date);
r = await call("POST", `/customer/series/${series._id}/next`, { date: pick2, startTime: "09:00", sameCleaner: true }, custT);
const nb2 = r.body.booking?.id;
check("a new pick replaces the unpaid reservation", r.status === 201 && (await Booking.findById(nb1)).status === "cancelled" && (await Booking.findById(nb2)).status === "payment_pending", [r.status, r.body.message]);
r = await call("POST", `/customer/series/${series._id}/next`, { date: day(30), startTime: "09:00" }, custT);
check("a date we did not offer → 409", r.status === 409 && r.body.code === "SLOT_TAKEN");

await pay(nb2);
nb = await Booking.findById(nb2);
check("paid → confirmed; reserved for Anna", nb.status === "confirmed" && String(nb.requestedWorker) === String(anna._id), nb.status);
r = await call("GET", `/customer/series/${series._id}/next-options`, null, custT);
check("options now show the booked next appointment", r.body.options.next?.status === "confirmed" && String(r.body.options.next._id) === String(nb2));
const o2 = r.body.options;
r = await call("POST", `/customer/series/${series._id}/next`, { date: iso(o2.days[0].date), startTime: o2.days[0].times[0].startTime, sameCleaner: true }, custT);
check("paid next appointment → must be moved on its booking page (409 + booking id)", r.status === 409 && r.body.code === "NEXT_ALREADY_BOOKED" && r.body.bookingId === String(nb2), r.body);

// ---------- same cleaner unavailable → other cleaners ----------
await User.updateOne({ _id: anna._id }, { $set: { holidays: [{ from: day(1), to: day(40), note: "Urlaub" }] } });
await Booking.updateOne({ _id: nb2 }, { $set: { status: "completed", "job.completedAt": new Date(), assignedWorker: anna._id } });
r = await call("GET", `/customer/series/${series._id}/next-options`, null, custT);
const o3 = r.body.options;
check("Anna on holiday → other cleaners' times, marked as different", o3.days.length > 0 && o3.days.every((d) => d.times.every((t) => t.sameCleaner === false)), o3.days.slice(0, 2));
await User.updateOne({ _id: anna._id }, { $set: { holidays: [] } });

// ---------- safety net ----------
check("safety net default: 5 days before the plan date", RECURRING.generateDaysAhead === 5);
const s3 = await BookingSeries.findById(series._id);
await BookingSeries.updateOne({ _id: series._id }, { $set: { nextDate: dayDate(4) } });
await EmailMessage.deleteMany({});
const gen = await generateDueOccurrences();
const auto = await Booking.findOne({ series: series._id, preferredDate: dayDate(4), status: "payment_pending" });
check("nothing booked 4 days before → reserved automatically + payment link e-mail", gen.created >= 1 && Boolean(auto) && (await EmailMessage.countDocuments({ template: { $regex: /series|plan|payment/i } })) >= 1, gen);
const start = slotStartInstant(auto.preferredDate, auto.slot);
check("payment due at the latest 24 h before the start", auto.holdExpiresAt.getTime() <= start.getTime() - 24 * 3600e3 + 1000, [auto.holdExpiresAt, start]);
await BookingSeries.updateOne({ _id: series._id }, { $set: { nextDate: dayDate(12) } });
const gen2 = await generateDueOccurrences();
check("plan date 12 days away → nothing created yet (customer can still pick)", gen2.created === 0, gen2);
void s3;

const { failures } = summary();
server.close();
mollie.close?.();
process.exit(failures ? 1 : 0);
