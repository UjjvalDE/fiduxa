import { createHash } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_booking_calendar");
delete process.env.ASSIGNMENT_MODE; // default: auto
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
const { default: Promotion } = await import(ROOT + "/src/models/promotion.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { confirmBooking } = await import(ROOT + "/src/services/booking-lifecycle.service.js");
const { ensureDefaultWindows } = await import(ROOT + "/src/services/availability.service.js");
const { default: AvailabilitySlot } = await import(ROOT + "/src/models/availability-slot.model.js");
const { OPERATIONS } = await import(ROOT + "/src/config/pricing.js");
const { recordWorkerEarning } = await import(ROOT + "/src/services/payout.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const call = apiClient(`http://127.0.0.1:${server.address().port}/api/v1`);
const { check, summary } = createChecker();
const sha = (v) => createHash("sha256").update(v).digest("hex");
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const adminT = await login("admin@t.local");

const mkWorker = (name, email, weekdays, start, end) =>
  User.create({
    name, email, password: pw, role: "worker", workerStatus: "approved", emailVerified: true,
    availability: weekdays.map((weekday) => ({ weekday, start, end })),
    workerProfile: { address: "Str 1, 10115 Berlin", serviceAreas: ["Berlin"], petsOk: true, ...BERLIN_WIDE },
    bankAccountLast4: "1234", bankAccountHolder: name,
  });
await mkWorker("Anna Nowak", "anna@t.local", [1, 2, 3, 4, 5], "08:00", "20:00"); // Mon–Fri only

// ---------- Default windows ----------
let created = await ensureDefaultWindows();
check("default window created for every day today … +122 (no admin windows needed)", created === OPERATIONS.maxBookingDaysAhead + 1 && OPERATIONS.maxBookingDaysAhead === 122, created);
check("second run creates nothing (idempotent)", (await ensureDefaultWindows()) === 0, null);

// ---------- Days follow the cleaner's weekdays ----------
const isoWd = (iso) => ((new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7) + 1;
let r = await call("GET", `/bookings/availability/days?duration=180&postcode=10115&serviceId=home-cleaning`);
const days = (r.body.data ?? []).map((d) => d.date);
check("weekends not offered (cleaner works Mon–Fri)", days.length > 0 && days.every((d) => isoWd(d) <= 5), days.filter((d) => isoWd(d) > 5));
const far = days.filter((d) => d > day(90));
check("days beyond the old 90-day limit are bookable (up to 4 months)", far.length > 0 && days.every((d) => d <= day(122)), { far: far.length, last: days.at(-1) });
const weekday100 = [100, 101, 102].map(day).find((d) => isoWd(d) <= 5);
r = await call("GET", `/bookings/availability?date=${weekday100}&duration=180`);
check("times on day ~100 follow the cleaner's hours (08:00 … 17:00 start)", r.body.data?.[0]?.startTime === "08:00" && r.body.data.at(-1).startTime === "17:00", r.body.data?.map((s) => s.startTime));
r = await call("GET", `/bookings/availability?date=${day(130)}&duration=180`);
check("more than 4 months ahead → 400", r.status === 400, r.status);

// ---------- Same day: only starts ≥ 3 h from now ----------
r = await call("GET", `/bookings/availability?date=${day(0)}&duration=120`);
const soonest = Date.now() + 3 * 3600e3 - 60e3;
const { slotStartInstant } = await import(ROOT + "/src/utils/helpers.js");
check("today is bookable, but only start times at least 3 h ahead", r.status === 200 && (r.body.data ?? []).every((s) => slotStartInstant(new Date(day(0) + "T00:00:00Z"), s.startTime).getTime() >= soonest), r.body.data?.map((s) => s.startTime));
r = await call("GET", `/bookings/availability?date=${day(-1)}&duration=120`);
check("yesterday → 400", r.status === 400, r.status);

// ---------- Admin closes a day ----------
const closeDay = days[2];
await AvailabilitySlot.updateOne({ date: new Date(closeDay + "T00:00:00Z") }, { $set: { active: false } });
await ensureDefaultWindows();
const { bumpAvailability } = await import(ROOT + "/src/services/availability.service.js");
bumpAvailability();
r = await call("GET", `/bookings/availability/days?duration=180&postcode=10115&serviceId=home-cleaning`);
check("a day closed by the admin stays closed (not re-opened by the default windows)", !(r.body.data ?? []).some((d) => d.date === closeDay), closeDay);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
