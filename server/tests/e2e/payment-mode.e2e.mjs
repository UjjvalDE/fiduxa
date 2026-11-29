// E2E: payment mode switch – live (real money) / demo (PayPal sandbox), PayPal mocked
import { createHash } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_payment_mode");
delete process.env.ASSIGNMENT_MODE; // default: auto
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;
// production-like: live AND sandbox keys, live by default
process.env.PAYPAL_MODE = "live";
process.env.PAYPAL_CLIENT_ID = "mock-live-client";
process.env.PAYPAL_SECRET_KEY = "mock-live-secret";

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
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: GiftCard } = await import(ROOT + "/src/models/gift-card.model.js");
const { default: AuditLog } = await import(ROOT + "/src/models/audit-log.model.js");
const { issueInvoiceForBooking } = await import(ROOT + "/src/services/invoice.service.js");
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

const orderOf = (res) => new URL(res.body.checkoutUrl).searchParams.get("token");
const payBooking = async (token, d, start) => {
  const res = await book(token, d, start, contact("carl@t.local"));
  const cap = await call("POST", "/payments/paypal/capture", { bookingId: res.body.booking.id, orderId: orderOf(res) }, token);
  return { res, cap, booking: await Booking.findById(res.body.booking.id) };
};

// ---------- Default: live ----------
let r = await call("GET", "/admin/payment-mode", null, adminT);
check("admin sees mode live, both key sets configured", r.body.mode === "live" && r.body.keys.live && r.body.keys.sandbox && r.body.demoActive === false, r.body);
const cfgPath = "/pricing";
r = await call("GET", cfgPath);
check("public config: no demo notice while live", JSON.stringify(r.body).includes('"paymentDemo":false'), cfgPath);

let live = await payBooking(carlT, day(3), "09:00");
check("live booking paid, payment + booking remember mode live", live.cap.status === 200 && live.booking.payment.status === "paid" && live.booking.payment.mode === "live" && (await Payment.findOne({ booking: live.booking._id })).mode === "live", [live.cap.status, live.booking.payment]);
let inv = await issueInvoiceForBooking(live.booking);
check("live booking → real invoice number FX-…", /^FX-\d{4}-\d{6}$/.test(inv.invoice.number), inv.invoice.number);

// ---------- Access ----------
r = await call("PUT", "/admin/payment-mode", { mode: "sandbox" }, carlT);
check("customers cannot switch the payment mode", r.status === 403, r.status);
r = await call("PUT", "/admin/payment-mode", { mode: "test" }, adminT);
check("invalid mode → 400", r.status === 400, r.status);

// ---------- Switch to demo ----------
r = await call("PUT", "/admin/payment-mode", { mode: "sandbox" }, adminT);
check("admin switches to demo", r.status === 200 && r.body.mode === "sandbox", r.body);
check("switch is audit-logged", Boolean(await AuditLog.findOne({ action: "settings.paymentMode" })), null);
r = await call("GET", cfgPath);
check("public config: demo notice on", JSON.stringify(r.body).includes('"paymentDemo":true'), null);
let demo = await payBooking(doraT, day(4), "09:00");
check("demo booking paid, remembers mode sandbox", demo.cap.status === 200 && demo.booking.payment.mode === "sandbox" && (await Payment.findOne({ booking: demo.booking._id })).mode === "sandbox", [demo.cap.status, demo.booking.payment]);
inv = await issueInvoiceForBooking(demo.booking);
check("demo booking → separate TEST-… invoice number", /^TEST-\d{4}-\d{6}$/.test(inv.invoice.number), inv.invoice.number);
const live2 = await payBooking(carlT, day(5), "09:00"); // still demo
const inv2 = await issueInvoiceForBooking(live2.booking);
check("TEST series does not use up real numbers (next TEST is 000002)", inv2.invoice.number.endsWith("-000002") && inv2.invoice.number.startsWith("TEST-"), inv2.invoice.number);

// Demo money never pays a cleaner
demo.booking.assignedWorker = anna._id;
demo.booking.status = "completed";
await recordWorkerEarning(demo.booking);
check("no cleaner earning from a demo payment", !demo.booking.workerPayout?.status, demo.booking.workerPayout);

// ---------- Order started in demo, switch flipped before capture ----------
const open = await book(doraT, day(6), "09:00", contact("dora@t.local"));
r = await call("PUT", "/admin/payment-mode", { mode: "live" }, adminT);
const capOpen = await call("POST", "/payments/paypal/capture", { bookingId: open.body.booking.id, orderId: orderOf(open) }, doraT);
const openBooking = await Booking.findById(open.body.booking.id);
check("payment started in demo still completes as demo after switching to live", capOpen.status === 200 && openBooking.payment.mode === "sandbox", [capOpen.status, openBooking.payment]);

// ---------- Demo gift card is refused once live ----------
r = await call("PUT", "/admin/payment-mode", { mode: "sandbox" }, adminT);
r = await call("POST", "/gift-cards", { amountCents: 2000, recipientName: "Eva", recipientEmail: "eva@t.local", senderName: "Carl", paymentMethod: "paypal" }, carlT);
const cardId = r.body.giftCard?.id ?? r.body.giftCard?._id ?? r.body.id;
const gcOrder = r.body.checkoutUrl ? new URL(r.body.checkoutUrl).searchParams.get("token") : null;
const gcCap = await call("POST", `/gift-cards/${cardId}/paypal/capture`, { orderId: gcOrder }, carlT);
let card = await GiftCard.findById(cardId);
check("gift card bought in demo mode is marked demo", gcCap.status === 200 && card?.demo === true && card.status === "active", [r.status, gcCap.status, card?.demo, card?.status]);
r = await call("POST", "/bookings/quote", { ...base, giftCardCodes: [card.code], contact: contact("carl@t.local") }, carlT);
check("…usable while demo mode is on", r.body.quote?.giftCards?.[0]?.ok === true, r.body.quote?.giftCards);
await call("PUT", "/admin/payment-mode", { mode: "live" }, adminT);
r = await call("POST", "/bookings/quote", { ...base, giftCardCodes: [card.code], contact: contact("carl@t.local") }, carlT);
check("…refused once payments are live (demo_card)", r.body.quote?.giftCards?.[0]?.reason === "demo_card", r.body.quote?.giftCards);

// ---------- Keys missing ----------
delete process.env.PAYPALAPIKEY;
r = await call("PUT", "/admin/payment-mode", { mode: "sandbox" }, adminT);
check("cannot switch to a mode without keys (409)", r.status === 409 && r.body.code === "PAYPAL_KEYS_MISSING", [r.status, r.body.code]);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
