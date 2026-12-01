// E2E: Mollie payments (MOCK – no real money): booking checkout, webhook +
// return page settlement, failures, amount mismatch, double payment refund,
// cancellation refund, gift card, tip, demo/live keys, lost-webhook safety net,
// PayPal no longer offered (checkout + cleaner payouts).
import { ROOT, prepareEnv, createChecker, apiClient, startMollieMock, ALWAYS_AVAILABLE, BERLIN_WIDE, confirmOffer } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_mollie");
delete process.env.LEGACY_PAYPAL_TESTS; // this suite runs the real (Mollie) configuration
delete process.env.ASSIGNMENT_MODE;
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
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: GiftCard } = await import(ROOT + "/src/models/gift-card.model.js");
const { default: Tip } = await import(ROOT + "/src/models/tip.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { reconcileMolliePayments } = await import(ROOT + "/src/controllers/payment.controller.js");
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
// Mollie posts the webhook form-encoded: id=tr_…
const webhook = async (id) => {
  const res = await fetch(`${base}/payments/mollie/webhook`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${encodeURIComponent(id)}` });
  return res.status;
};

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const anna = await User.create({
  name: "Anna Nowak", email: "anna@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: "Anna Nowak",
});
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const annaT = await login("anna@t.local");
const carlT = (await call("POST", "/auth/register", { name: "Carl Kunde", email: "carl@t.local", password: "Password12345" })).body.token;
const doraT = (await call("POST", "/auth/register", { name: "Dora Kundin", email: "dora@t.local", password: "Password12345" })).body.token;
await call("POST", "/admin/slots", { from: day(1), to: day(20), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);

const book = async (token, d, startTime, extra = {}) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=180`)).body.data;
  const t = slots.find((s) => s.startTime === startTime) ?? slots[0];
  return call("POST", "/bookings", {
    serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180, name: "Kunde", email: "kunde@t.local", phone: "030123456",
    postcode: "10115", address: "Invalidenstr. 5", preferredDate: d, slotId: t.windowId, startTime: t.startTime, earlyStartConsent: true,
    paymentMethod: "mollie", ...extra,
  }, token);
};
const paymentOf = async (bookingId) => Payment.findOne({ booking: bookingId, purpose: "booking" }).sort({ createdAt: -1 });
const ret = (paymentId, token) => call("POST", "/payments/mollie/return", { paymentId: String(paymentId) }, token);

// ---------- Config: Mollie only ----------
let r = await call("GET", "/payments/config");
check("payment config offers Mollie only", r.status === 200 && JSON.stringify(r.body.methods) === '["mollie"]' && r.body.onlinePaymentAvailable === true, r.body);
r = await book(carlT, day(3), "09:00", { paymentMethod: "paypal" });
check("PayPal can no longer be chosen → 422 PAYMENT_METHOD_DISABLED", r.status === 422 && r.body.code === "PAYMENT_METHOD_DISABLED", [r.status, r.body]);

// ---------- Booking: checkout → return (open) → webhook paid ----------
r = await book(carlT, day(3), "09:00");
const b1 = r.body.booking?.id;
let p1 = await paymentOf(b1);
const m1 = mollie.payments.get(p1?.checkoutSessionId);
check("booking → Mollie checkout url, Payment recorded (mollie, sandbox, created, exact amount)",
  r.status === 201 && /mollie\.com\/checkout/.test(r.body.checkoutUrl ?? "") && p1?.provider === "mollie" && p1.mode === "sandbox" && p1.status === "created" &&
  m1 && m1.cents === p1.amountCents && m1.mode === "test",
  [r.status, r.body.checkoutUrl, p1, m1 && { cents: m1.cents, mode: m1.mode }]);
check("redirect carries our Payment id; no webhook URL for a localhost site; booking metadata",
  m1?.redirectUrl === `http://localhost:3000/zahlung/mollie?payment=${p1._id}` && m1.webhookUrl === null && m1.metadata?.bookingId === b1 && m1.locale === "de_DE",
  m1 && { redirect: m1.redirectUrl, webhook: m1.webhookUrl, meta: m1.metadata });
let bk = await Booking.findById(b1);
check("booking stays payment_pending (method mollie, unpaid)", bk.status === "payment_pending" && bk.payment.method === "mollie" && bk.payment.status === "unpaid", [bk.status, bk.payment]);
r = await call("POST", "/payments/checkout", { bookingId: b1 }, carlT);
check("second checkout click reuses the open Mollie payment", (await Payment.countDocuments({ booking: b1 })) === 1, [r.status, r.body]);

r = await ret(p1._id, carlT);
check("return while still open → status open, nothing confirmed", r.status === 200 && r.body.status === "open" && (await Booking.findById(b1)).status === "payment_pending", r.body);
r = await ret(p1._id, doraT);
check("another customer cannot use the return endpoint for it → 404", r.status === 404, r.status);

mollie.setStatus(p1.checkoutSessionId, "paid");
check("webhook with the Mollie id → 200", (await webhook(p1.checkoutSessionId)) === 200, null);
bk = await Booking.findById(b1);
p1 = await Payment.findById(p1._id);
check("webhook settles from Mollie's state: payment paid, booking confirmed + paid by mollie",
  p1.status === "paid" && p1.paymentIntentId === p1.checkoutSessionId && bk.status === "confirmed" && bk.payment.status === "paid" && bk.payment.method === "mollie",
  [p1.status, bk.status, bk.payment]);
const paidAt = p1.paidAt.getTime();
check("repeated webhook is idempotent", (await webhook(p1.checkoutSessionId)) === 200 && (await Payment.findById(p1._id)).paidAt.getTime() === paidAt, null);
r = await ret(p1._id, carlT);
check("return after payment → paid + next success page", r.status === 200 && r.body.status === "paid" && r.body.purpose === "booking" && r.body.next === `/zahlung/erfolg?booking=${b1}`, r.body);
check("webhook: unknown id → 200, malformed id → 400", (await webhook("tr_unknown123")) === 200 && (await webhook("../../etc")) === 400, null);

// ---------- Failure + amount mismatch ----------
r = await book(carlT, day(3), "13:00");
const b2 = r.body.booking.id;
let p2 = await paymentOf(b2);
mollie.setStatus(p2.checkoutSessionId, "canceled");
r = await ret(p2._id, carlT);
bk = await Booking.findById(b2);
check("customer cancelled at Mollie → status canceled, booking payment failed, short new hold to retry",
  r.body.status === "canceled" && bk.status === "payment_pending" && bk.payment.status === "failed" && bk.holdExpiresAt > new Date(),
  [r.body, bk.status, bk.payment.status]);
r = await call("POST", "/payments/checkout", { bookingId: b2 }, carlT);
const p2b = await paymentOf(b2);
check("retry creates a NEW Mollie payment", [200, 201].includes(r.status) && String(p2b._id) !== String(p2._id) && p2b.status === "created", [r.status, r.body]);
mollie.setStatus(p2b.checkoutSessionId, "paid", { cents: p2b.amountCents - 100 });
r = await ret(p2b._id, carlT);
check("amount differs at Mollie → not confirmed (failed)", r.body.status === "failed" && (await Booking.findById(b2)).payment.status !== "paid" && (await Payment.findById(p2b._id)).failureReason.startsWith("Amount mismatch"), r.body);

// ---------- Double payment (two tabs) → second one refunded ----------
r = await book(doraT, day(4), "09:00");
const b3 = r.body.booking.id;
const p3a = await paymentOf(b3);
await Payment.updateOne({ _id: p3a._id }, { expiresAt: new Date(Date.now() - 1000) }); // first tab's payment can no longer be reused
await call("POST", "/payments/checkout", { bookingId: b3 }, doraT);
const p3b = await paymentOf(b3);
mollie.setStatus(p3a.checkoutSessionId, "paid");
mollie.setStatus(p3b.checkoutSessionId, "paid");
await webhook(p3a.checkoutSessionId);
await webhook(p3b.checkoutSessionId);
const refundsAfterDouble = mollie.refunds.filter((x) => x.payment === p3b.checkoutSessionId);
check("both tabs paid → booking paid once, the second payment refunded in full at Mollie",
  String(p3a._id) !== String(p3b._id) && (await Booking.findById(b3)).payment.status === "paid" &&
  refundsAfterDouble.length === 1 && refundsAfterDouble[0].cents === p3b.amountCents && (await Payment.findById(p3b._id)).status === "refunded",
  { refunds: mollie.refunds, p3b: (await Payment.findById(p3b._id))?.status });

// ---------- Cancellation (free, > 24 h ahead) → refund at Mollie ----------
r = await call("POST", `/customer/bookings/${b3}/cancel`, {}, doraT);
const p3aAfter = await Payment.findById(p3a._id);
const cancelRefund = mollie.refunds.find((x) => x.payment === p3a.checkoutSessionId);
check("free cancellation refunds the Mollie payment with the test key", r.status === 200 && cancelRefund?.cents === p3a.amountCents && cancelRefund.mode === "test" && p3aAfter.status === "refunded",
  [r.status, r.body.message, cancelRefund, p3aAfter.status]);

// ---------- Lost webhook → safety-net job ----------
r = await book(carlT, day(5), "09:00");
const b4 = r.body.booking.id;
const p4 = await paymentOf(b4);
mollie.setStatus(p4.checkoutSessionId, "paid");
await Payment.collection.updateOne({ _id: p4._id }, { $set: { createdAt: new Date(Date.now() - 5 * 60 * 1000) } });
const rec = await reconcileMolliePayments();
check("reconcile job settles a paid payment whose webhook never came", rec.paid >= 1 && (await Booking.findById(b4)).status === "confirmed", rec);

// ---------- Gift card ----------
r = await call("POST", "/gift-cards", { amountCents: 5000, recipientName: "Eva", recipientEmail: "eva@t.local", senderName: "Carl", paymentMethod: "mollie" }, carlT);
const gcPay = await Payment.findOne({ purpose: "gift_card" }).sort({ createdAt: -1 });
check("gift card → Mollie checkout, payment over 50 €", [200, 201].includes(r.status) && /mollie\.com\/checkout/.test(r.body.checkoutUrl ?? "") && gcPay?.provider === "mollie" && gcPay.amountCents === 5000, [r.status, r.body]);
mollie.setStatus(gcPay.checkoutSessionId, "paid");
r = await ret(gcPay._id, carlT);
const card = await GiftCard.findById(gcPay.giftCard);
check("gift card paid via return page → active, next = gift card success page",
  r.body.status === "paid" && r.body.purpose === "gift_card" && r.body.next === `/gutscheine/bezahlt?card=${card._id}&provider=mollie` && card.status === "active" && card.payment.method === "mollie",
  [r.body, card?.status, card?.payment]);

// ---------- Tip ----------
await call("PATCH", `/admin/bookings/${b1}/assign`, { workerId: String(anna._id) }, adminT);
await confirmOffer(b1);
await Booking.updateOne({ _id: b1 }, { preferredDate: todayInBerlin() });
await call("POST", `/worker/jobs/${b1}/start`, null, annaT);
await call("POST", `/worker/jobs/${b1}/complete`, { note: "ok" }, annaT);
r = await call("GET", `/customer/bookings/${b1}`, null, carlT);
check("completed job: tip offered (Mollie available)", r.body.canTip === true, { canTip: r.body.canTip, status: r.body.booking?.status });
r = await call("POST", `/customer/bookings/${b1}/tip`, { amountCents: 1000 }, carlT);
const tipPay = await Payment.findOne({ purpose: "tip" }).sort({ createdAt: -1 });
check("tip → Mollie checkout over exactly 10 €", r.status === 201 && /mollie\.com\/checkout/.test(r.body.checkoutUrl ?? "") && tipPay?.provider === "mollie" && tipPay.amountCents === 1000, [r.status, r.body]);
mollie.setStatus(tipPay.checkoutSessionId, "paid");
await webhook(tipPay.checkoutSessionId);
r = await ret(tipPay._id, carlT);
const tip = await Tip.findOne({ booking: b1 });
check("tip credited once (webhook + return), next = tip page", tip?.status === "paid" && tip.amountCents === 1000 && r.body.status === "paid" && r.body.next === `/konto/buchungen/${b1}/trinkgeld?provider=mollie`, [tip?.status, r.body]);

// ---------- Demo / live keys ----------
r = await call("PUT", "/admin/payment-mode", { mode: "live" }, adminT);
check("switching to live without a live key → 409", r.status === 409, [r.status, r.body]);
process.env.MOLLIE_LIVE_KEY = "test_wrongkind";
check("a test key in MOLLIE_LIVE_KEY is never used as live", (await call("PUT", "/admin/payment-mode", { mode: "live" }, adminT)).status === 409, null);
process.env.MOLLIE_LIVE_KEY = "live_mocklivekey123";
r = await call("GET", "/admin/payment-mode", null, adminT);
check("admin sees both Mollie keys configured", r.body.keys?.live === true && r.body.keys?.sandbox === true, r.body);
r = await call("PUT", "/admin/payment-mode", { mode: "live" }, adminT);
check("admin switches to live", r.status === 200 && r.body.mode === "live", r.body);
r = await book(doraT, day(6), "09:00");
const p5 = await paymentOf(r.body.booking.id);
check("live mode: new payment uses the LIVE key, remembered as live", p5?.mode === "live" && mollie.payments.get(p5.checkoutSessionId)?.mode === "live", p5 && { mode: p5.mode });
mollie.setStatus(p5.checkoutSessionId, "paid");
r = await ret(p5._id, doraT);
check("live payment settled with the live key", r.body.status === "paid", r.body);
mollie.setStatus(p1.checkoutSessionId, "paid");
r = await call("POST", `/admin/payments/${p1._id}/refund`, { amountCents: 500, reason: "test" }, adminT);
const oldRefund = mollie.refunds.find((x) => x.payment === p1.checkoutSessionId);
check("older demo payment is still refunded with the TEST key after switching to live", oldRefund?.mode === "test" && oldRefund.cents === 500, [r.status, r.body, oldRefund]);
await call("PUT", "/admin/payment-mode", { mode: "sandbox" }, adminT);
r = await call("POST", "/gift-cards", { amountCents: 2000, recipientName: "Eva", recipientEmail: "eva@t.local", senderName: "Dora", paymentMethod: "mollie" }, doraT);
const demoCard = await GiftCard.findOne({ senderName: "Dora" }).sort({ createdAt: -1 });
check("test-mode payment while a live key exists = demo money (gift card marked demo)", demoCard?.demo === true, demoCard && { demo: demoCard.demo });

// ---------- Cleaner payouts: bank only ----------
r = await call("PUT", "/worker/payout-method", { type: "paypal", paypalEmail: "anna@paypal.test" }, annaT);
check("cleaners can no longer choose PayPal payouts → 409", r.status === 409 && r.body.code === "PAYPAL_PAYOUTS_REMOVED", [r.status, r.body]);
r = await call("PUT", "/worker/payout-method", { type: "bank" }, annaT);
check("bank payout method still saved", r.status === 200 && r.body.payoutMethod?.type === "bank", [r.status, r.body]);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await mollie.close();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
