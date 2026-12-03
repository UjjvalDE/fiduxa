// E2E: booking types (admin: Einstellungen → Buchungsarten) – one-time only,
// recurring only, or both (default). New quotes / bookings with a frequency
// that is not offered are refused with 422 FREQUENCY_NOT_OFFERED; existing
// recurring plans keep generating occurrences; the admin booking list can be
// filtered by one-time / recurring.
import { ROOT, prepareEnv, createChecker, apiClient, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_booking_types");
process.env.ASSIGNMENT_MODE = "board";
process.env.EMAIL_TRANSPORT = "json";

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: BookingSeries } = await import(ROOT + "/src/models/booking-series.model.js");
const { default: Settings } = await import(ROOT + "/src/models/settings.model.js");
const { default: AuditLog } = await import(ROOT + "/src/models/audit-log.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { generateDueOccurrences } = await import(ROOT + "/src/jobs/recurring.js");
const { OPERATIONS, RECURRING } = await import(ROOT + "/src/config/pricing.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
// Fixture: cash bookings confirm at once (no payment provider in this suite)
await Settings.updateOne({ key: "platform" }, { $set: { "policies.cash.minTier": "new", "policies.paymentMethods.enabled": ["paypal", "stripe", "cash"] } }, { upsert: true });
await loadSettings();
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const call = apiClient(base);
const { check, summary } = createChecker();
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
await User.create({
  name: "Anna Nowak", email: "anna@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  workerProfile: { ...BERLIN_WIDE, address: "Strasse 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: "Anna Nowak",
});
const adminT = (await call("POST", "/auth/login", { email: "admin@t.local", password: "Password12345" })).body.token;
let r = await call("POST", "/auth/register", { name: "Kunde Klara", email: "klara@t.local", password: "Password12345" });
const custT = r.body.token;
await call("POST", "/admin/slots", { from: day(1), to: day(40), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);

const property = { serviceId: "home-cleaning", areaM2: 60 };
const quote = (frequency, extra = {}) => call("POST", "/bookings/quote", { ...property, frequency, ...extra }, custT);
const book = async (d, frequency, extra = {}) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=120`)).body.data;
  const slot = slots[0];
  return call("POST", "/bookings", {
    ...property, frequency, name: "Kunde", email: "k@t.local", phone: "030123456",
    postcode: "10115", address: "Invalidenstr. 5", preferredDate: d, slotId: slot.windowId, startTime: slot.startTime,
    earlyStartConsent: true, paymentMethod: "cash", ...extra,
  }, custT);
};
const settings = async () => (await call("GET", "/admin/settings", null, adminT)).body.settings;
const setTypes = async (bookingTypes) => {
  const { booking } = await settings();
  return call("PUT", "/admin/settings", { booking: { ...booking, bookingTypes } }, adminT);
};
const notOffered = (res) => res.status === 422 && res.body.code === "FREQUENCY_NOT_OFFERED";

// ---------- Default: both ----------
r = await call("GET", "/pricing");
check("default: public pricing offers both (all four frequencies)",
  r.body.pricing?.bookingTypes === "both" && JSON.stringify(r.body.pricing.offeredFrequencies) === JSON.stringify(["one-time", "weekly", "biweekly", "monthly"]), r.body.pricing);
check("default: admin settings show bookingTypes = both", (await settings()).booking.bookingTypes === "both");
check("default: one-time and weekly quotes work", (await quote("one-time")).status === 200 && (await quote("weekly")).status === 200);
r = await book(day(3), "weekly");
const weeklyId = r.body.booking?.id;
check("default: weekly booking confirmed and starts a plan", r.status === 201 && (await BookingSeries.countDocuments({ createdFrom: weeklyId })) === 1, r.body);
const plan = await BookingSeries.findOne({ createdFrom: weeklyId });

// ---------- Validation ----------
r = await setTypes("weekly-only");
check("unknown booking type → rejected, setting unchanged", r.status >= 400 && r.status < 500 && OPERATIONS.bookingTypes === "both", { status: r.status });

// ---------- One-time only ----------
r = await setTypes("one-time");
check("admin switches to one-time only", r.status === 200 && r.body.settings.booking.bookingTypes === "one-time" && OPERATIONS.bookingTypes === "one-time", r.body);
const audit = await AuditLog.findOne({ action: "settings.updated" }).sort({ createdAt: -1 });
check("settings save is audit-logged (before both → after one-time)",
  audit?.before?.booking?.bookingTypes === "both" && audit?.after?.booking?.bookingTypes === "one-time", audit && { before: audit.before, after: audit.after });
const stored = await Settings.findOne({ key: "platform" }).lean();
check("setting persisted in the settings document", stored.booking?.bookingTypes === "one-time", stored.booking);
OPERATIONS.bookingTypes = "both";
await loadSettings();
check("setting applied again on load (restart)", OPERATIONS.bookingTypes === "one-time");

r = await call("GET", "/pricing");
check("public pricing: only one-time offered", r.body.pricing.bookingTypes === "one-time" && JSON.stringify(r.body.pricing.offeredFrequencies) === '["one-time"]', r.body.pricing);
for (const f of ["weekly", "biweekly", "monthly"]) {
  r = await quote(f);
  check(`one-time only: ${f} quote → 422 FREQUENCY_NOT_OFFERED`, notOffered(r), r.body);
}
r = await call("POST", "/bookings/quote", { ...property, frequency: "weekly" });
check("one-time only: anonymous weekly quote refused too", notOffered(r), r.body);
check("one-time only: one-time quote works", (await quote("one-time")).status === 200);
const seriesBefore = await BookingSeries.countDocuments();
r = await book(day(5), "weekly");
check("one-time only: weekly booking → 422, no booking / plan created",
  notOffered(r) && (await BookingSeries.countDocuments()) === seriesBefore && (await Booking.countDocuments({ frequency: "weekly", series: null })) === 0, r.body);
r = await book(day(5), "one-time");
const oneTimeId = r.body.booking?.id;
check("one-time only: one-time booking confirmed", r.status === 201 && r.body.booking.status === "confirmed", r.body);
r = await call("POST", "/bookings/estimate", { ...property, frequency: "weekly" });
check("plain estimate (also used to re-price existing bookings) still answers", r.status === 200, r.body);

// Office (manual) booking: same rule
const tom = (await call("POST", "/admin/customers", { name: "Telefon Tom", email: "tom@t.local", phone: "0301234", locale: "de" }, adminT)).body.customer;
const slotsD6 = (await call("GET", `/bookings/availability?date=${day(6)}&duration=120`)).body.data;
const manual = {
  customerId: tom.id, ...property, preferredDate: day(6), slotId: slotsD6[0].windowId, startTime: slotsD6[0].startTime,
  paymentMethod: "cash", customerDetails: { phone: "0301234", postcode: "10115", address: "Torstr. 1" },
};
r = await call("POST", "/admin/bookings", { ...manual, frequency: "monthly" }, adminT);
check("one-time only: manual office booking with a recurring frequency → 422", notOffered(r), r.body);

// Running plan keeps working
RECURRING.generateDaysAhead = 14; // these checks use the plan lead time of 14 days (default is now 5)
r = await generateDueOccurrences();
const occ = await Booking.findOne({ series: plan._id, seriesIndex: 1 });
check("existing weekly plan still generates its next occurrence", occ && occ.status === "confirmed" && occ.frequency === "weekly", { r, occ: occ && occ.status });
check("existing plan stays active", (await BookingSeries.findById(plan._id)).status === "active");
r = await call("PATCH", `/customer/series/${plan._id}`, { action: "pause" }, custT);
check("customer can still pause the running plan", r.status === 200, r.body);
r = await call("PATCH", `/customer/series/${plan._id}`, { action: "resume" }, custT);
check("…and resume it", r.status === 200 && r.body.series?.status === "active", r.body);

// Older admin clients (booking section without bookingTypes) keep the choice
const { booking: bookingSection } = await settings();
const { bookingTypes: _omit, ...legacyBooking } = bookingSection;
r = await call("PUT", "/admin/settings", { booking: { ...legacyBooking, maxBookingDaysAhead: 120 } }, adminT);
check("saving the booking section without bookingTypes keeps one-time only", r.status === 200 && r.body.settings.booking.bookingTypes === "one-time" && OPERATIONS.bookingTypes === "one-time", r.body.settings?.booking);

// ---------- Recurring only ----------
r = await setTypes("recurring");
check("admin switches to recurring only", r.status === 200 && OPERATIONS.bookingTypes === "recurring");
r = await call("GET", "/pricing");
check("public pricing: only recurring frequencies", JSON.stringify(r.body.pricing.offeredFrequencies) === '["weekly","biweekly","monthly"]', r.body.pricing);
check("recurring only: one-time quote → 422", notOffered(await quote("one-time")));
r = await call("POST", "/bookings/quote", { serviceId: "deep-cleaning", areaM2: 60, frequency: "one-time" }, custT);
check("recurring only: one-time-only service (deep cleaning) cannot be quoted", r.status === 422, r.body);
r = await book(day(8), "one-time");
check("recurring only: one-time booking → 422", notOffered(r), r.body);
check("recurring only: biweekly quote works", (await quote("biweekly")).status === 200);
r = await book(day(8), "biweekly");
const biweeklyId = r.body.booking?.id;
check("recurring only: biweekly booking confirmed and starts a plan", r.status === 201 && (await BookingSeries.countDocuments({ createdFrom: biweeklyId })) === 1, r.body);

// ---------- Admin list filter ----------
r = await call("GET", "/admin/bookings?type=recurring&limit=100", null, adminT);
const recurringRefs = r.body.bookings ?? [];
check("admin filter recurring: only weekly/biweekly/monthly (incl. plan occurrences)",
  r.status === 200 && recurringRefs.length >= 3 && recurringRefs.every((b) => b.frequency !== "one-time") &&
  [weeklyId, biweeklyId, String(occ._id)].every((id) => recurringRefs.some((b) => String(b._id) === id)), recurringRefs.map((b) => b.frequency));
r = await call("GET", "/admin/bookings?type=one-time&limit=100", null, adminT);
check("admin filter one-time: only one-time bookings",
  r.status === 200 && r.body.bookings.length >= 1 && r.body.bookings.every((b) => b.frequency === "one-time") && r.body.bookings.some((b) => String(b._id) === oneTimeId), r.body.bookings?.map((b) => b.frequency));
r = await call("GET", "/admin/bookings?limit=100", null, adminT);
const all = r.body.pagination?.total;
const rec = (await call("GET", "/admin/bookings?type=recurring", null, adminT)).body.pagination?.total;
const one = (await call("GET", "/admin/bookings?type=one-time", null, adminT)).body.pagination?.total;
check("no filter = all bookings (one-time + recurring)", all === rec + one && all > 0, { all, rec, one });
r = await call("GET", "/admin/bookings?type=daily", null, adminT);
check("unknown type filter → 400", r.status === 400, r.body);

// ---------- Back to both ----------
r = await setTypes("both");
check("back to both: one-time and monthly quotes work again", r.status === 200 && (await quote("one-time")).status === 200 && (await quote("monthly")).status === 200);

server.close();
const { failures } = summary();
console.log(failures ? `${failures} check(s) FAILED` : "ALL PASSED");
process.exit(failures ? 1 : 0);
