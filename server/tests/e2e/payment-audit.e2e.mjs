// E2E: payment & checkout launch audit (PayPal mocked – no real money).
//   · server-side price (client cannot set the amount), PRICE_CHANGED guard
//   · capture idempotency: return page twice + webhook at the same time
//   · two approved orders of ONE booking captured in parallel → never a double charge
//   · late payment after hold expiry (slot back → confirmed; slot gone → refunded)
//   · cancelled before capture → never charged; declined → retry works
//   · pending capture resolved by PAYMENT.CAPTURE.COMPLETED / DENIED webhooks
//   · webhook: sandbox-only webhook id, forged signature, demo/live mode isolation
//   · refunds: free / late (20 %) cancellation, admin partial/full/over, parallel refunds
//   · gift card purchase refund only up to the unused balance (card balance reduced)
//   · invoices: gapless FX numbers under parallel issuing, number kept when storage fails
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_payment_audit");
delete process.env.ASSIGNMENT_MODE;
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;
process.env.PAYPAL_WEBHOOK_ID = "WH-LIVE-1";

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: GiftCard } = await import(ROOT + "/src/models/gift-card.model.js");
const { default: Counter } = await import(ROOT + "/src/models/counter.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { expireStaleHolds } = await import(ROOT + "/src/services/availability.service.js");
const { issueInvoiceForBooking, loadInvoicePdf } = await import(ROOT + "/src/services/invoice.service.js");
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

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
await User.create({
  name: "Anna Nowak", email: "anna@t.local", phone: "0170 1234567", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  workerProfile: { ...BERLIN_WIDE, address: "Strasse 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: "Anna",
});
await User.create({ name: "Kara Kundin", email: "kara@t.local", phone: "030 1111111", password: pw, role: "consumer", emailVerified: true });
await User.create({ name: "Max Muster", email: "max@t.local", phone: "030 2222222", password: pw, role: "consumer", emailVerified: true });
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const karaT = await login("kara@t.local");
const maxT = await login("max@t.local");
await call("POST", "/admin/slots", { from: day(1), to: day(30), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 1 }, adminT);

const BASE = { serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180 };
const contact = { name: "Kara Kundin", email: "kara@t.local", phone: "030 1111111", postcode: "10115", address: "Invalidenstr. 5" };
const book = async (token, d, start = "09:00", extra = {}) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=180`)).body.data ?? [];
  const slot = slots.find((s) => s.startTime === start) ?? slots[0];
  return call("POST", "/bookings", { ...BASE, ...contact, preferredDate: d, slotId: slot?.windowId, startTime: slot?.startTime ?? start, earlyStartConsent: true, paymentMethod: "paypal", ...extra }, token);
};
const orderOf = (res) => (res.body.checkoutUrl ? new URL(res.body.checkoutUrl).searchParams.get("token") : null);
const capture = (token, bookingId, orderId) => call("POST", "/payments/paypal/capture", { bookingId, orderId }, token);
const webhook = (event) =>
  fetch(`${base}/payments/paypal/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "paypal-transmission-id": `tx-${Math.random()}`, "paypal-transmission-time": new Date().toISOString(), "paypal-transmission-sig": "sig",
      "paypal-cert-url": "https://api.sandbox.paypal.com/cert", "paypal-auth-algo": "SHA256withRSA",
    },
    body: typeof event === "string" ? event : JSON.stringify(event),
  }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) }));
const approvedEvent = (orderId) => ({ id: `WH-${orderId}-${Math.random()}`, event_type: "CHECKOUT.ORDER.APPROVED", resource: { id: orderId, status: "APPROVED" } });
const quote = async (extra = {}) => (await call("POST", "/bookings/quote", { ...BASE, contact, ...extra }, karaT)).body.quote;

// =====================================================================
// 1. Price: always the server quote
// =====================================================================
const q = await quote();
const payable = q?.lines?.payableCents ?? q?.payableCents;
let r = await book(karaT, day(2), "09:00", { amountCents: 100, payableCents: 100, pricing: { payableCents: 100 }, estimate: { totalCents: 100 }, expectedPayableCents: payable });
let pay = await Payment.findOne({ booking: r.body.booking?.id });
check("booking ignores client amounts: PayPal order = server quote", r.status === 201 && pay?.amountCents === payable && payable >= 5000 && paypal.orders.get(orderOf(r))?.amount?.value === (payable / 100).toFixed(2), { s: r.status, payable, pay: pay?.amountCents, order: paypal.orders.get(orderOf(r))?.amount });
const priceBooking = r.body.booking;
r = await book(karaT, day(3), "09:00", { expectedPayableCents: payable - 1000 });
check("stale/forged expectedPayableCents → 409 PRICE_CHANGED, nothing reserved", r.status === 409 && r.body.code === "PRICE_CHANGED", { s: r.status, b: r.body.code });
r = await call("POST", "/payments/checkout", { bookingId: priceBooking.id, method: "paypal", amountCents: 1 }, karaT);
pay = await Payment.find({ booking: priceBooking.id });
check("retry checkout reuses the open order with the server amount", [200, 201].includes(r.status) && pay.every((p) => p.amountCents === payable), { s: r.status, amounts: pay.map((p) => p.amountCents) });
r = await call("POST", "/payments/checkout", { bookingId: priceBooking.id, method: "stripe" }, karaT);
check("disabled method (stripe) refused → 422", r.status === 422 && r.body.code === "PAYMENT_METHOD_DISABLED", { s: r.status, c: r.body.code });
r = await call("POST", "/payments/checkout", { bookingId: priceBooking.id }, maxT);
check("another customer cannot pay/see this booking → 404", r.status === 404, r.status);
r = await capture(maxT, priceBooking.id, orderOf({ body: { checkoutUrl: (await Payment.findOne({ booking: priceBooking.id })).checkoutUrl } }));
check("another customer cannot capture this order → 404", r.status === 404, r.status);

// =====================================================================
// 2. Idempotent capture: return page twice + webhook in parallel
// =====================================================================
{
  const order = (await Payment.findOne({ booking: priceBooking.id })).checkoutSessionId;
  const before = paypal.captures;
  const results = await Promise.all([capture(karaT, priceBooking.id, order), capture(karaT, priceBooking.id, order), webhook(approvedEvent(order))]);
  const b = await Booking.findById(priceBooking.id);
  const payments = await Payment.find({ booking: priceBooking.id, status: "paid" });
  check("return page ×2 + webhook in parallel → exactly ONE capture, booking confirmed + paid",
    paypal.captures - before === 1 && results[0].status === 200 && results[1].status === 200 && results[2].status === 200 && b.status === "confirmed" && b.payment.status === "paid" && payments.length === 1,
    { captures: paypal.captures - before, s: results.map((x) => x.status), status: b.status, pay: b.payment.status });
  check("paid booking has exactly one invoice number", /^FX-\d{4}-\d{6}$/.test(b.invoice?.number ?? ""), b.invoice?.number);
  r = await call("POST", "/payments/checkout", { bookingId: priceBooking.id }, karaT);
  check("paying a paid booking again → 409", r.status === 409, r.status);
}

// =====================================================================
// 3. Two approved orders of the same booking captured in parallel
// =====================================================================
{
  r = await book(karaT, day(4));
  const id = r.body.booking.id;
  const orderA = orderOf(r);
  // Order A is about to expire → the pay page creates order B
  await Payment.updateOne({ checkoutSessionId: orderA }, { $set: { expiresAt: new Date(Date.now() + 60 * 1000) } });
  const rb = await call("POST", "/payments/checkout", { bookingId: id }, karaT);
  const orderB = (await Payment.findOne({ booking: id, checkoutSessionId: { $ne: orderA } }))?.checkoutSessionId;
  check("a second order exists for the same booking", rb.status === 201 && orderB && orderB !== orderA, { s: rb.status, orderB });
  const before = { captures: paypal.captures, refunds: paypal.refunds };
  const [ca, cb] = await Promise.all([capture(karaT, id, orderA), capture(karaT, id, orderB)]);
  const paid = await Payment.find({ booking: id, status: { $in: ["paid", "partially_refunded"] } });
  const refunded = await Payment.find({ booking: id, status: "refunded" });
  const charged = paypal.captures - before.captures - (paypal.refunds - before.refunds);
  check("two orders captured in parallel → customer charged once (second not captured or refunded)",
    charged === 1 && paid.length === 1 && [ca.status, cb.status].includes(200),
    { captures: paypal.captures - before.captures, refunds: paypal.refunds - before.refunds, paid: paid.length, refunded: refunded.length, s: [ca.status, cb.status] });
  const b = await Booking.findById(id);
  check("…booking stays confirmed + paid", b.status === "confirmed" && b.payment.status === "paid", { status: b.status, pay: b.payment.status });
}

// =====================================================================
// 4. Late payment after the hold expired
// =====================================================================
{
  r = await book(karaT, day(5));
  const id = r.body.booking.id;
  const order = orderOf(r);
  await Booking.updateOne({ _id: id }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
  await expireStaleHolds();
  check("hold expiry → booking expired, slot released", (await Booking.findById(id)).status === "expired", (await Booking.findById(id)).status);
  const avail = (await call("GET", `/bookings/availability?date=${day(5)}&duration=180`)).body.data ?? [];
  check("…the slot is bookable again", avail.some((s) => s.startTime === "09:00"), avail.map((s) => s.startTime));
  r = await capture(karaT, id, order);
  const b = await Booking.findById(id);
  check("late approval with the slot still free → slot re-taken, confirmed + paid", r.status === 200 && b.status === "confirmed" && b.payment.status === "paid" && !b.slotReleased, { s: r.status, status: b.status, pay: b.payment.status });

  // Slot taken meanwhile by someone else → refund
  r = await book(karaT, day(6));
  const id2 = r.body.booking.id;
  const order2 = orderOf(r);
  await Booking.updateOne({ _id: id2 }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
  await expireStaleHolds();
  const other = await book(maxT, day(6), "09:00", { ...contact, email: "max@t.local" });
  check("someone else books the released slot", other.status === 201, other.status);
  // Order approved at PayPal before expiry: the webhook arrives late
  const refundsBefore = paypal.refunds;
  const capsBefore = paypal.captures;
  r = await webhook(approvedEvent(order2));
  const b2 = await Booking.findById(id2);
  check("late approval with the slot gone → NOT captured (expired, no charge)",
    r.status === 200 && r.body.outcome === "expired" && paypal.captures === capsBefore && b2.status === "expired" && b2.payment.status !== "paid",
    { b: r.body, captures: paypal.captures - capsBefore, refunds: paypal.refunds - refundsBefore, status: b2.status, pay: b2.payment.status });
}

// =====================================================================
// 5. Cancelled before capture / declined / retry
// =====================================================================
{
  r = await book(karaT, day(7));
  const id = r.body.booking.id;
  const order = orderOf(r);
  const c = await call("POST", `/customer/bookings/${id}/cancel`, {}, karaT);
  const capsBefore = paypal.captures;
  r = await capture(karaT, id, order);
  check("cancelled reservation: capture refused (409) and PayPal never charged", c.status === 200 && r.status === 409 && paypal.captures === capsBefore, { c: c.status, s: r.status });

  r = await book(karaT, day(8));
  const id2 = r.body.booking.id;
  paypal.nextCapture = "DECLINED";
  r = await capture(karaT, id2, orderOf(r));
  let b = await Booking.findById(id2);
  check("declined card → 402, booking still reserved", r.status === 402 && b.status === "payment_pending", { s: r.status, status: b.status });
  r = await call("POST", "/payments/checkout", { bookingId: id2 }, karaT);
  const retryOrder = new URL(r.body.url).searchParams.get("token");
  r = await capture(karaT, id2, retryOrder);
  b = await Booking.findById(id2);
  check("retry after decline → paid + confirmed", r.status === 200 && b.status === "confirmed" && b.payment.status === "paid", { s: r.status, status: b.status, pay: b.payment.status });
}

// =====================================================================
// 6. Pending capture (eCheck / review) resolved by PayPal webhooks
// =====================================================================
{
  r = await book(karaT, day(9));
  const id = r.body.booking.id;
  const order = orderOf(r);
  paypal.nextCapture = "PENDING";
  r = await capture(karaT, id, order);
  let b = await Booking.findById(id);
  const p = await Payment.findOne({ checkoutSessionId: order });
  check("pending capture → booking payment pending, slot kept", r.status === 200 && b.payment.status === "pending" && p.status === "processing" && b.holdExpiresAt === null, { s: r.status, pay: b.payment.status, p: p.status });
  r = await webhook({ id: "WH-CAP-0", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: p.paymentIntentId, status: "COMPLETED" } });
  b = await Booking.findById(id);
  check("capture webhook while PayPal still says PENDING → nothing changes (truth from PayPal, not the event)", r.status === 200 && r.body.outcome === "pending" && b.payment.status === "pending", { b: r.body, pay: b.payment.status });
  paypal.orders.get(order).status = "COMPLETED"; // PayPal finished the review
  r = await webhook({ id: "WH-CAP-1", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: p.paymentIntentId, status: "COMPLETED", amount: { currency_code: "EUR", value: (p.amountCents / 100).toFixed(2) }, supplementary_data: { related_ids: { order_id: order } } } });
  b = await Booking.findById(id);
  check("PAYMENT.CAPTURE.COMPLETED webhook → booking confirmed + paid + invoice", r.status === 200 && b.status === "confirmed" && b.payment.status === "paid" && /^FX-/.test(b.invoice?.number ?? ""), { b: r.body, status: b.status, pay: b.payment.status });
  r = await webhook({ id: "WH-CAP-1b", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: p.paymentIntentId, status: "COMPLETED" } });
  check("…repeated capture webhook → duplicate, nothing changes", r.status === 200 && r.body.duplicate === true, r.body);

  r = await book(karaT, day(10));
  const id2 = r.body.booking.id;
  const order2 = orderOf(r);
  paypal.nextCapture = "PENDING";
  await capture(karaT, id2, order2);
  const p2 = await Payment.findOne({ checkoutSessionId: order2 });
  paypal.orders.get(order2).status = "DECLINED";
  r = await webhook({ id: "WH-CAP-2", event_type: "PAYMENT.CAPTURE.DENIED", resource: { id: p2.paymentIntentId, status: "DECLINED", supplementary_data: { related_ids: { order_id: order2 } } } });
  b = await Booking.findById(id2);
  const p2after = await Payment.findOne({ checkoutSessionId: order2 });
  check("PAYMENT.CAPTURE.DENIED webhook → payment failed, customer can retry within a fresh hold", r.status === 200 && p2after.status === "failed" && b.payment.status === "failed" && b.status === "payment_pending" && b.holdExpiresAt > new Date(), { b: r.body, p: p2after.status, pay: b.payment.status, status: b.status, hold: b.holdExpiresAt });
}

// =====================================================================
// 7. Webhook configuration / verification / mode isolation
// =====================================================================
{
  r = await book(karaT, day(11));
  const id = r.body.booking.id;
  const order = orderOf(r);
  paypal.nextWebhookVerification = "FAILURE";
  // single-key setup: three verification attempts (live, sandbox, current) all fail
  const origVerify = paypal.nextWebhookVerification;
  r = await webhook(approvedEvent(order));
  check("forged/unsigned webhook → 400, nothing captured", r.status === 400 && (await Booking.findById(id)).payment.status !== "paid", { s: r.status, origVerify });

  // Demo-only production setup: only the sandbox webhook id is configured
  delete process.env.PAYPAL_WEBHOOK_ID;
  process.env.PAYPAL_WEBHOOK_ID_SANDBOX = "WH-SANDBOX-1";
  r = await webhook(approvedEvent(order));
  const b = await Booking.findById(id);
  check("only PAYPAL_WEBHOOK_ID_SANDBOX set (demo setup) → webhook works and verifies against the sandbox id",
    r.status === 200 && b.payment.status === "paid" && paypal.lastWebhookVerification?.webhook_id === "WH-SANDBOX-1",
    { s: r.status, pay: b.payment.status, wid: paypal.lastWebhookVerification?.webhook_id });
  delete process.env.PAYPAL_WEBHOOK_ID_SANDBOX;
  r = await webhook(approvedEvent(order));
  check("no webhook id at all → 503", r.status === 503, r.status);
  process.env.PAYPAL_WEBHOOK_ID = "WH-LIVE-1";

  // Mode isolation: production has live AND sandbox keys; an event signed by the
  // LIVE webhook must never settle a demo (sandbox) payment
  r = await book(karaT, day(18));
  const demoId = r.body.booking.id;
  const demoOrder = orderOf(r);
  process.env.PAYPAL_CLIENT_ID = "mock-live-client";
  process.env.PAYPAL_SECRET_KEY = "mock-live-secret";
  const capsBefore = paypal.captures;
  r = await webhook(approvedEvent(demoOrder));
  delete process.env.PAYPAL_CLIENT_ID;
  delete process.env.PAYPAL_SECRET_KEY;
  check("event verified by the LIVE webhook does not touch a sandbox payment", r.status === 200 && r.body.ignored === "mode_mismatch" && paypal.captures === capsBefore && (await Booking.findById(demoId)).payment.status !== "paid", { b: r.body });
  r = await webhook(approvedEvent(demoOrder));
  check("…the same event from the sandbox system settles it", r.status === 200 && r.body.outcome === "paid", r.body);
}

// =====================================================================
// 8. Cancellation refunds (free / late 20 %)
// =====================================================================
const paidBooking = async (d) => {
  const res = await book(karaT, d);
  await capture(karaT, res.body.booking.id, orderOf(res));
  return Booking.findById(res.body.booking.id);
};
{
  const b = await paidBooking(day(12));
  const refundsBefore = paypal.refunds;
  r = await call("POST", `/customer/bookings/${b._id}/cancel`, {}, karaT);
  const p = await Payment.findOne({ booking: b._id, purpose: "booking", status: { $in: ["refunded", "partially_refunded", "paid"] } });
  check("free cancellation (> 24 h) → full refund", r.status === 200 && r.body.refunded === true && p.status === "refunded" && p.refundedCents === p.amountCents && paypal.refunds === refundsBefore + 1, { s: r.status, b: r.body, p: p?.status, rc: p?.refundedCents });

  // Late: move the paid booking to start in 10 h
  const late = await paidBooking(day(13));
  const start = new Date(Date.now() + 10 * 3600e3);
  const berlin = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(start);
  const part = (t) => berlin.find((x) => x.type === t).value;
  await Booking.updateOne({ _id: late._id }, { $set: { preferredDate: new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00Z`), slot: `${part("hour")}:${part("minute")}` } });
  r = await call("GET", `/customer/bookings/${late._id}/cancel-preview`, null, karaT);
  const fee = r.body;
  const price = late.pricing?.totalCents ?? late.estimate.totalCents;
  check("late preview: 20 % fee of the price", fee.tier === "late" && fee.feeCents === Math.round(price * 0.2) && fee.refundCents === late.payment.amountCents - fee.feeCents, fee);
  r = await call("POST", `/customer/bookings/${late._id}/cancel`, {}, karaT);
  check("late cancellation without confirming the fee → 409 FEE_CHANGED", r.status === 409 && r.body.code === "FEE_CHANGED", r.body.code);
  r = await call("POST", `/customer/bookings/${late._id}/cancel`, { confirmFeeCents: fee.feeCents }, karaT);
  const lp = await Payment.findOne({ booking: late._id, purpose: "booking" });
  check("late cancellation → partial refund of paid − 20 %", r.status === 200 && lp.status === "partially_refunded" && lp.refundedCents === fee.refundCents, { s: r.status, p: lp.status, rc: lp.refundedCents, want: fee.refundCents });
  r = await call("POST", `/customer/bookings/${late._id}/cancel`, { confirmFeeCents: fee.feeCents }, karaT);
  const lp2 = await Payment.findOne({ booking: late._id, purpose: "booking" });
  check("cancelling twice → 409, no second refund", r.status === 409 && lp2.refundedCents === fee.refundCents, { s: r.status, rc: lp2.refundedCents });
}

// =====================================================================
// 9. Admin refunds (partial, over, parallel)
// =====================================================================
{
  const b = await paidBooking(day(14));
  const p = await Payment.findOne({ booking: b._id, purpose: "booking", status: "paid" });
  r = await call("POST", `/admin/payments/${p._id}/refund`, { amountCents: p.amountCents + 1 }, adminT);
  check("refund above the paid amount → 422", r.status === 422, r.status);
  r = await call("POST", `/admin/payments/${p._id}/refund`, { amountCents: 1000 }, karaT);
  check("customer cannot refund → 403", r.status === 403, r.status);
  const refundsBefore = paypal.refunds;
  const parallel = await Promise.all([
    call("POST", `/admin/payments/${p._id}/refund`, { amountCents: 1000, reason: "a" }, adminT),
    call("POST", `/admin/payments/${p._id}/refund`, { amountCents: 2000, reason: "b" }, adminT),
  ]);
  const after = await Payment.findById(p._id);
  const providerRefunds = paypal.refunds - refundsBefore;
  check("two parallel partial refunds → DB matches PayPal (both recorded, 30 €)",
    after.refundedCents === 3000 && after.refunds.length === 2 && providerRefunds === 2 && parallel.every((x) => x.status === 200),
    { s: parallel.map((x) => x.status), refunded: after.refundedCents, entries: after.refunds.length, providerRefunds });
  r = await call("POST", `/admin/payments/${p._id}/refund`, {}, adminT);
  const full = await Payment.findById(p._id);
  check("remaining full refund → refunded, sum = amount", r.status === 200 && full.status === "refunded" && full.refundedCents === full.amountCents, { s: r.status, st: full.status, rc: full.refundedCents });
  r = await call("POST", `/admin/payments/${p._id}/refund`, {}, adminT);
  check("refunding a fully refunded payment → 409", r.status === 409, r.status);
}

// =====================================================================
// 10. Gift card purchase refunds
// =====================================================================
{
  r = await call("POST", "/gift-cards", { amountCents: 5000, recipientName: "Eva", recipientEmail: "eva@t.local", senderName: "Kara", paymentMethod: "paypal" }, karaT);
  const cardId = r.body.giftCard?.id ?? r.body.giftCard?._id;
  const order = r.body.checkoutUrl ? new URL(r.body.checkoutUrl).searchParams.get("token") : null;
  r = await call("POST", `/gift-cards/${cardId}/paypal/capture`, { orderId: order }, karaT);
  let card = await GiftCard.findById(cardId);
  check("gift card paid → active with 50 €", r.status === 200 && card.status === "active" && card.balanceCents === 5000, { s: r.status, st: card?.status, bal: card?.balanceCents });
  // 30 € of it spent
  await GiftCard.updateOne({ _id: cardId }, { $inc: { balanceCents: -3000 } });
  const gp = await Payment.findOne({ giftCard: cardId, status: "paid" });
  r = await call("POST", `/admin/payments/${gp._id}/refund`, {}, adminT);
  card = await GiftCard.findById(cardId);
  check("full refund of a partly spent gift card is refused (only the unused 20 € can be refunded)", r.status === 409 || r.status === 422, { s: r.status, bal: card.balanceCents });
  r = await call("POST", `/admin/payments/${gp._id}/refund`, { amountCents: 2000 }, adminT);
  card = await GiftCard.findById(cardId);
  check("refund of the unused balance → card emptied + disabled (cannot be spent after the refund)", r.status === 200 && card.balanceCents === 0 && card.status === "disabled", { s: r.status, bal: card.balanceCents, st: card.status });
}

// =====================================================================
// 11. Invoices: gapless numbering
// =====================================================================
{
  const b1 = await paidBooking(day(15));
  const year = new Date().getFullYear();
  const counterBefore = (await Counter.findById(`invoice-${year}`))?.sequence ?? 0;
  // A second booking paid, then its invoice issued twice in parallel
  const b2 = await paidBooking(day(16));
  const counterAfterPay = (await Counter.findById(`invoice-${year}`))?.sequence ?? 0;
  await Booking.updateOne({ _id: b2._id }, { $unset: { invoice: "" } });
  const fresh = await Booking.findById(b2._id);
  const fresh2 = await Booking.findById(b2._id);
  const [i1, i2] = await Promise.all([issueInvoiceForBooking(fresh), issueInvoiceForBooking(fresh2)]);
  const counterAfter = (await Counter.findById(`invoice-${year}`))?.sequence ?? 0;
  check("parallel invoice issuing → one number, no number burnt (gapless)", i1.invoice.number === i2.invoice.number && counterAfter === counterAfterPay + 1, { n: [i1.invoice.number, i2.invoice.number], counterBefore, counterAfterPay, counterAfter, b1: b1.invoice?.number });

  // Crash between drawing the number and storing the PDF: number kept, PDF re-created on demand
  const b3 = await paidBooking(day(17));
  await Booking.updateOne({ _id: b3._id }, { $unset: { "invoice.pdf": "", "invoice.storageKey": "" } });
  const num = (await Booking.findById(b3._id).select("invoice").lean()).invoice?.number;
  const pdf = await loadInvoicePdf(b3._id);
  check("invoice number without stored PDF → PDF re-created with the same number", num && pdf?.number === num && pdf.pdf.length > 2000, { num, got: pdf?.number });
}

// =====================================================================
// 12. F-009: never confirm an unpaid booking when online payment is unavailable
// =====================================================================
{
  const savedKey = process.env.PAYPALAPIKEY;
  process.env.PAYMENT_REQUIRE_ONLINE = "1"; // production rule
  delete process.env.PAYPALAPIKEY;
  const countBefore = await Booking.countDocuments();
  r = await book(karaT, day(19));
  check("production, PayPal keys missing → 503 ONLINE_PAYMENT_UNAVAILABLE, no booking created", r.status === 503 && r.body.code === "ONLINE_PAYMENT_UNAVAILABLE" && (await Booking.countDocuments()) === countBefore, { s: r.status, b: r.body });
  process.env.PAYPALAPIKEY = savedKey;
  process.env.PAYPAL_MODE = "live"; // switch says live, but only sandbox keys exist
  r = await book(karaT, day(19));
  check("production, current mode (live) has no keys → refused as well", r.status === 503 && r.body.code === "ONLINE_PAYMENT_UNAVAILABLE", { s: r.status, b: r.body.code });
  delete process.env.PAYPAL_MODE;
  r = await book(karaT, day(19));
  check("…keys back → normal PayPal reservation", r.status === 201 && r.body.booking.status === "payment_pending" && !!r.body.checkoutUrl, { s: r.status, st: r.body.booking?.status });
  delete process.env.PAYMENT_REQUIRE_ONLINE;
  delete process.env.PAYPALAPIKEY;
  r = await book(karaT, day(20));
  check("dev/test without keys keeps the invoice fallback (existing suites)", r.status === 201 && r.body.booking.status === "confirmed", { s: r.status, st: r.body.booking?.status });
  process.env.PAYPALAPIKEY = savedKey;
}

// ---------- Done ----------
const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
paypal.close();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
