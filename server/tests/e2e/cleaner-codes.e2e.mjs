// E2E: cleaner discount codes
//   – a cleaner creates a code (5/10/15/20 %, max 5 active), shares a link
//   – public lookup shows the cleaner's first name and the discount
//   – availability with the code = only times when THAT cleaner is free
//   – booking with the code: requestedWorker set, assigned to that cleaner only,
//     409 CLEANER_NOT_FREE when they are busy
//   – once per customer; deactivated codes stop working
//   – payout: platform commission on the undiscounted price, discount from the cleaner's share
// Separate test DB, PayPal mock, no real e-mails.
import { createHash } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_cleaner_codes");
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
const { autoAssign } = await import(ROOT + "/src/services/auto-assign.service.js");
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
await call("POST", "/admin/slots", { from: day(1), to: day(20), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);

const mkWorker = (name, email, start, end) =>
  User.create({
    name, email, password: pw, role: "worker", workerStatus: "approved", emailVerified: true,
    availability: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start, end })),
    workerProfile: { address: "Str 1, 10115 Berlin", serviceAreas: ["Berlin"], petsOk: true, ...BERLIN_WIDE },
    bankAccountLast4: "1234", bankAccountHolder: name,
  });
const anna = await mkWorker("Anna Nowak", "anna@t.local", "08:00", "18:00"); // free all day
const ben = await mkWorker("Ben Weber", "ben@t.local", "08:00", "12:00"); // mornings only
const benT = await login("ben@t.local");

const register = async (name, email) => {
  const r = await call("POST", "/auth/register", { name, email, password: "Password12345", phone: "030 1111111" });
  const token = `verify-${email}`;
  await User.updateOne({ email }, { emailVerificationTokenHash: sha(token), emailVerificationExpires: new Date(Date.now() + 3600e3) });
  await call("POST", "/auth/verify-email", { token });
  return r.body.token;
};
const carlT = await register("Carl Kunde", "carl@t.local");
const doraT = await register("Dora Kundin", "dora@t.local");

const base = { serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180 }; // 3 h × €25 = €75
const contact = (email) => ({ name: "Kunde", email, phone: "030 1111111", postcode: "10115", address: "Invalidenstr. 5" });
const slotsOf = async (d, extra = "") => (await call("GET", `/bookings/availability?date=${d}&duration=180${extra}`)).body.data ?? [];
const book = async (token, d, start, extra = {}) => {
  const all = await slotsOf(d);
  const t = all.find((s) => s.startTime === start);
  return call("POST", "/bookings", { ...base, ...contact("x@t.local"), preferredDate: d, slotId: t.windowId, startTime: start, earlyStartConsent: true, paymentMethod: "paypal", ...extra }, token);
};

// ---------- Cleaner creates a code ----------
let r = await call("POST", "/worker/discount-codes", { discountPct: 7 }, benT);
check("only 5/10/15/20 % allowed", r.status === 422, [r.status, r.body]);
r = await call("POST", "/worker/discount-codes", { discountPct: 10 }, benT);
const benCode = r.body.data?.code;
check("code created: BEN-XXXX, 10 %, share link to /buchung?code=", r.status === 201 && /^BEN-[A-HJ-NP-Z2-9]{4}$/.test(benCode) && r.body.data.discountPct === 10 && r.body.data.shareUrl.endsWith(`/buchung?code=${benCode}`), r.body);
r = await call("GET", "/worker/discount-codes", null, benT);
check("cleaner lists own codes", r.body.data?.length === 1 && r.body.data[0].status === "active" && r.body.rules.maxActivePerCleaner === 5, r.body);
r = await call("POST", "/worker/discount-codes", { discountPct: 10 }, carlT);
check("customers cannot create cleaner codes", r.status === 403, r.status);

r = await call("GET", `/bookings/cleaner-code/${benCode.toLowerCase()}`);
check("public lookup: first name + discount (case-insensitive)", r.status === 200 && r.body.data.cleaner.name === "Ben" && r.body.data.discountValue === 10 && !JSON.stringify(r.body).includes("ben@t.local"), r.body);
r = await call("GET", "/bookings/cleaner-code/NOPE-1234");
check("unknown code → 404", r.status === 404, r.status);

// ---------- Availability: only Ben's free times ----------
const d = day(3);
const all = (await slotsOf(d)).map((s) => s.startTime);
const withCode = (await slotsOf(d, `&cleanerCode=${benCode}`)).map((s) => s.startTime);
check("without code: afternoon offered (Anna)", all.includes("14:00"), all);
check("with code: only Ben's hours (08:00–12:00 → last start 09:00)", withCode.length > 0 && withCode.every((t) => t <= "09:00") && withCode.includes("09:00"), withCode);

// ---------- Logged in via the session cookie only (browser after a reload) ----------
{
  const port = server.address().port;
  const login = await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "carl@t.local", password: "Password12345" }) });
  const cookie = (login.headers.getSetCookie?.() ?? [login.headers.get("set-cookie")]).filter(Boolean).map((c) => c.split(";")[0]).join("; ");
  const res = await fetch(`http://127.0.0.1:${port}/api/v1/bookings/quote`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ ...base, promoCode: benCode }) });
  const q = (await res.json()).quote;
  check("cookie-only session is recognised by the quote (no 'please log in')", Boolean(cookie) && q?.codeResult?.ok === true && q.lines.promotionDiscountCents === 750, { cookie: Boolean(cookie), code: q?.codeResult });
}

// ---------- Quote + booking ----------
r = await call("POST", "/bookings/quote", { ...base, promoCode: benCode, contact: contact("carl@t.local") }, carlT);
const q = r.body.quote;
check("quote: 10 % off (€7.50), cleaner shown", q?.lines.promotionDiscountCents === 750 && q.lines.totalCents === 6750 && q.codeResult?.cleaner?.name === "Ben" && q.promotion?.kind === "cleaner", q && { l: q.lines, c: q.codeResult });
r = await book(carlT, d, "14:00", { ...contact("carl@t.local"), promoCode: benCode });
check("Ben busy at 14:00 → 409 CLEANER_NOT_FREE", r.status === 409 && r.body.code === "CLEANER_NOT_FREE" && r.body.cleaner?.name === "Ben", [r.status, r.body]);
r = await book(carlT, d, "09:00", { ...contact("carl@t.local"), promoCode: benCode });
check("booking at 09:00 with code created", r.status === 201, [r.status, r.body.message]);
let booking = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id);
check("booking belongs to Ben (requestedWorker), cleaner-funded promo", String(booking?.requestedWorker) === String(ben._id) && booking.pricing.promotion.funding === "cleaner", booking?.pricing?.promotion);
await confirmBooking(booking, { note: "test paid", paid: true });
await autoAssign(booking._id);
booking = await Booking.findById(booking._id);
// Cleaner confirmation: the code booking is OFFERED to Ben (not Anna); final once he accepts
check("auto-assignment offers the job to Ben, not Anna (waiting for his confirmation)",
  !booking.assignedWorker && booking.assignment.state === "offered" && String(booking.assignment.offer?.worker) === String(ben._id) && booking.assignment.offer.source === "auto",
  booking.assignment);
r = await call("POST", `/worker/jobs/${booking._id}/offer/accept`, {}, benT);
booking = await Booking.findById(booking._id);
check("Ben confirms → the job is his", r.status === 200 && String(booking.assignedWorker) === String(ben._id), [r.status, r.body, String(booking.assignedWorker)]);

// Ben is now busy at 09:00 on d → with code no 09:00 any more
const after = (await slotsOf(d, `&cleanerCode=${benCode}`)).map((s) => s.startTime);
check("Ben's taken time disappears for his code", !after.includes("09:00"), after);

r = await call("POST", "/bookings/quote", { ...base, promoCode: benCode, contact: contact("carl@t.local") }, carlT);
check("same customer cannot use the code twice", r.body.quote?.codeResult?.ok === false && r.body.quote.codeResult.reason === "already_used", r.body.quote?.codeResult);

// ---------- Payout: discount from the cleaner's share ----------
booking.status = "completed";
await recordWorkerEarning(booking);
const p = booking.workerPayout;
// new tier 25 %: commission on €75 = €18.75 (platform unchanged); Ben: 75 − 18.75 − 7.50 = €48.75
check("payout: platform keeps full commission, Ben pays the €7.50 discount", p.amountCents === 4875 && p.commissionCents === 1875 && p.cleanerDiscountCents === 750 && p.grossCents === 6750, p);

// ---------- Deactivate + limits ----------
const id = (await Promotion.findOne({ code: benCode }))._id;
r = await call("PATCH", `/worker/discount-codes/${id}`, { active: false }, benT);
check("cleaner deactivates code", r.status === 200 && r.body.data.status === "inactive", r.body);
r = await call("GET", `/bookings/cleaner-code/${benCode}`);
check("deactivated code → 404", r.status === 404, r.status);
r = await call("POST", "/bookings/quote", { ...base, promoCode: benCode, contact: contact("dora@t.local") }, doraT);
check("deactivated code refused in quote", r.body.quote?.codeResult?.ok === false && r.body.quote.lines.promotionDiscountCents === 0, r.body.quote?.codeResult);
r = await call("PATCH", `/worker/discount-codes/${id}`, { active: false }, await login("anna@t.local"));
check("other cleaner cannot change Ben's code", r.status === 404, r.status);
for (let i = 0; i < 5; i++) await call("POST", "/worker/discount-codes", { discountPct: 5 }, benT);
r = await call("POST", "/worker/discount-codes", { discountPct: 5 }, benT);
check("max 5 active codes per cleaner", r.status === 409 && r.body.code === "CLEANER_CODE_LIMIT", [r.status, r.body.code]);

// Paused cleaner: their code stops working
await User.updateOne({ _id: ben._id }, { isActive: false });
const live = (await call("GET", "/worker/discount-codes", null, benT)).body.data?.find((c) => c.status === "active")?.code;
r = await call("GET", `/bookings/cleaner-code/${live}`);
check("inactive cleaner: code not usable", r.status === 404, r.status);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
