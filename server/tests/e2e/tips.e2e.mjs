// E2E: cleaner tips after a completed job – PayPal (MOCK) capture → Tip record,
// 100 % in the cleaner's pending payout, idempotent capture, one tip per booking,
// access rules, monthly statistics, not revenue, refund, demo money, payout. NO real money.
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, ALWAYS_AVAILABLE, BERLIN_WIDE, confirmOffer } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_tips");
delete process.env.ASSIGNMENT_MODE;
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;
// production-like: live AND sandbox keys, live by default (sandbox = demo money)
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
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: Payout } = await import(ROOT + "/src/models/payout.model.js");
const { default: Tip } = await import(ROOT + "/src/models/tip.model.js");
const { default: Email } = await import(ROOT + "/src/models/email.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { payoutDueAt } = await import(ROOT + "/src/services/payout.service.js");
const { lastMonthKeys } = await import(ROOT + "/src/services/tip.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const call = apiClient(`http://127.0.0.1:${server.address().port}/api/v1`);
const { check, summary } = createChecker();
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const mkWorker = (name, email) =>
  User.create({
    name, email, password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
    workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: name,
  });
const anna = await mkWorker("Anna Nowak", "anna@t.local");
const ben = await mkWorker("Ben Weber", "ben@t.local");
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const annaT = await login("anna@t.local");
const benT = await login("ben@t.local");
const carlT = (await call("POST", "/auth/register", { name: "Carl Kunde", email: "carl@t.local", password: "Password12345" })).body.token;
const doraT = (await call("POST", "/auth/register", { name: "Dora Kundin", email: "dora@t.local", password: "Password12345" })).body.token;
const carl = await User.findOne({ email: "carl@t.local" });
await call("POST", "/admin/slots", { from: day(1), to: day(20), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);

const orderOf = (url) => new URL(url).searchParams.get("token");
const bookPaid = async (token, email, d, startTime) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=180`)).body.data;
  const t = slots.find((s) => s.startTime === startTime) ?? slots[0];
  const res = await call("POST", "/bookings", {
    serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180, name: "Kunde", email, phone: "030123456",
    postcode: "10115", address: "Invalidenstr. 5", preferredDate: d, slotId: t.windowId, startTime: t.startTime,
    earlyStartConsent: true, paymentMethod: "paypal",
  }, token);
  await call("POST", "/payments/paypal/capture", { bookingId: res.body.booking.id, orderId: orderOf(res.body.checkoutUrl) }, token);
  return res.body.booking.id;
};
const assignAndStart = async (id, workerId, workerToken) => {
  await call("PATCH", `/admin/bookings/${id}/assign`, { workerId: String(workerId) }, adminT);
  await confirmOffer(id); // the cleaner confirms the office's assignment
  await Booking.updateOne({ _id: id }, { preferredDate: todayInBerlin() });
  await call("POST", `/worker/jobs/${id}/start`, null, workerToken);
};
const complete = (id, workerToken) => call("POST", `/worker/jobs/${id}/complete`, { note: "ok" }, workerToken);
const earnings = async () => (await call("GET", "/worker/earnings", null, annaT)).body.summary;
const finance = async () => (await call("GET", "/admin/finance?period=month", null, adminT)).body;
const analytics = async () => (await call("GET", `/admin/analytics?from=${day(-40)}&to=${day(40)}`, null, adminT)).body;

// ---------- Not completed → no tip ----------
const job1 = await bookPaid(carlT, "carl@t.local", day(2), "09:00");
await assignAndStart(job1, anna._id, annaT);
let r = await call("GET", `/customer/bookings/${job1}`, null, carlT);
check("in progress: no tip offered (canTip false)", r.status === 200 && r.body.canTip === false && r.body.tip === null, { canTip: r.body.canTip, tip: r.body.tip });
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 1000 }, carlT);
check("tip on a not-completed booking → 409 TIP_NOT_COMPLETED", r.status === 409 && r.body.code === "TIP_NOT_COMPLETED", [r.status, r.body]);
r = await complete(job1, annaT);
let b1 = await Booking.findById(job1);
check("job completed, cleaner earning recorded", r.status === 200 && b1.status === "completed" && b1.workerPayout?.status === "pending", [r.status, b1.status, b1.workerPayout]);
const jobPay = b1.workerPayout.amountCents;
const bookingPaid = b1.payment.amountCents;

// Revenue snapshot before any tip
const finBefore = await finance();
const anaBefore = await analytics();
const earnBefore = await earnings();

r = await call("GET", `/customer/bookings/${job1}`, null, carlT);
check("completed: tip offered with 5/10/15 € and 1–200 € limits", r.body.canTip === true && JSON.stringify(r.body.tipOptions?.presetAmountsCents) === "[500,1000,1500]" && r.body.tipOptions.minCents === 100 && r.body.tipOptions.maxCents === 20000, r.body.tipOptions);

// ---------- Access & validation ----------
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 1000 }, doraT);
check("another customer cannot tip someone else's booking (404)", r.status === 404, r.status);
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 1000 }, annaT);
check("the cleaner cannot tip via the customer endpoint (404)", r.status === 404, r.status);
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 50 }, carlT);
check("tip below 1 € → 422", r.status === 422 && r.body.code === "TIP_AMOUNT_INVALID", [r.status, r.body.code]);
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 20001 }, carlT);
check("tip above 200 € → 422", r.status === 422, r.status);
check("no tip record created by rejected attempts", (await Tip.countDocuments()) === 0, await Tip.countDocuments());

// ---------- Tip → PayPal → capture ----------
// First attempt 5 €, then the customer changes to 10 € – the old order can no longer be captured
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 500 }, carlT);
const oldOrder = orderOf(r.body.checkoutUrl);
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 1000 }, carlT);
check("tip started: PayPal checkout url", r.status === 201 && /token=/.test(r.body.checkoutUrl ?? ""), [r.status, r.body]);
const order1 = orderOf(r.body.checkoutUrl);
const tipPayment = await Payment.findOne({ checkoutSessionId: order1 });
check("separate Payment with purpose tip over exactly 10 €", tipPayment?.purpose === "tip" && tipPayment.amountCents === 1000 && String(tipPayment.booking) === String(job1) && tipPayment.mode === "live", tipPayment);
r = await call("POST", `/customer/bookings/${job1}/tip/capture`, { orderId: oldOrder }, carlT);
check("replaced (older) tip order cannot be captured – not charged", r.status === 409 && r.body.code === "TIP_PAYMENT_EXPIRED", [r.status, r.body]);
r = await call("POST", "/payments/paypal/capture", { bookingId: job1, orderId: order1 }, carlT);
check("tip order cannot be captured through the booking payment endpoint", r.status === 404, r.status);
r = await call("POST", `/customer/bookings/${job1}/tip/capture`, { orderId: order1 }, doraT);
check("another customer cannot capture the tip (404)", r.status === 404, r.status);

const capturesBefore = paypal.captures;
r = await call("POST", `/customer/bookings/${job1}/tip/capture`, { orderId: order1 }, carlT);
check("capture → tip paid (confirmation for the customer)", r.status === 200 && r.body.outcome === "paid" && r.body.tip?.status === "paid" && r.body.tip.amountCents === 1000, [r.status, r.body]);
let tip1 = await Tip.findOne({ booking: job1 });
check("Tip record: booking, customer, cleaner, 10 €, payment, live, payout pending", tip1 && String(tip1.customer) === String(carl._id) && String(tip1.worker) === String(anna._id) && tip1.amountCents === 1000 && String(tip1.payment) === String(tipPayment._id) && tip1.mode === "live" && tip1.demo === false && tip1.payout.status === "pending" && tip1.paidAt, tip1);
check("tip is paid out with the next regular payout (5th of next month)", tip1.payout.dueAt?.getTime() === payoutDueAt(tip1.paidAt).getTime(), tip1.payout);

// Double capture → credited once
r = await call("POST", `/customer/bookings/${job1}/tip/capture`, { orderId: order1 }, carlT);
check("second capture → already paid, no second PayPal capture", r.status === 200 && r.body.outcome === "already_paid" && paypal.captures === capturesBefore + 1, [r.status, r.body.outcome, paypal.captures - capturesBefore]);
const parallel = await Promise.all([1, 2, 3].map(() => call("POST", `/customer/bookings/${job1}/tip/capture`, { orderId: order1 }, carlT)));
check("parallel captures are all idempotent", parallel.every((x) => x.status === 200), parallel.map((x) => x.status));
check("exactly one tip record and one paid tip payment", (await Tip.countDocuments({ booking: job1 })) === 1 && (await Payment.countDocuments({ purpose: "tip", status: "paid" })) === 1, null);
r = await call("POST", `/customer/bookings/${job1}/tip`, { amountCents: 500 }, carlT);
check("one tip per booking: second tip → 409 TIP_ALREADY_GIVEN", r.status === 409 && r.body.code === "TIP_ALREADY_GIVEN", [r.status, r.body.code]);
r = await call("GET", `/customer/bookings/${job1}`, null, carlT);
check("booking page shows the tip, no further tip offered", r.body.canTip === false && r.body.tip?.status === "paid" && r.body.tip.amountCents === 1000, [r.body.canTip, r.body.tip]);

// 100 % to the cleaner, booking money untouched
b1 = await Booking.findById(job1);
check("booking payment and cleaner job pay unchanged by the tip", b1.payment.amountCents === bookingPaid && b1.payment.status === "paid" && b1.workerPayout.amountCents === jobPay, [b1.payment, b1.workerPayout.amountCents]);
let earn = await earnings();
check("cleaner pending amount includes 100 % of the tip (no commission, no fee)", earn.pendingCents === earnBefore.pendingCents + 1000 && earn.tipsOpenCents === 1000, { before: earnBefore.pendingCents, after: earn.pendingCents, tips: earn.tipsOpenCents });
check("'earned this month' (cleaning) stays without tips", earn.thisMonthCents === earnBefore.thisMonthCents, [earn.thisMonthCents, earnBefore.thisMonthCents]);
const mail = await Email.findOne({ template: "tip.received", to: "anna@t.local" });
check("cleaner gets 'Du hast Trinkgeld erhalten'", Boolean(mail) && /Trinkgeld erhalten/.test(mail.subject), mail?.subject);

// ---------- Second tip (other customer, other job) + a tip from last month ----------
const job2 = await bookPaid(doraT, "dora@t.local", day(3), "09:00");
await assignAndStart(job2, anna._id, annaT);
await complete(job2, annaT);
r = await call("POST", `/customer/bookings/${job2}/tip`, { amountCents: 750 }, doraT);
r = await call("POST", `/customer/bookings/${job2}/tip/capture`, { orderId: orderOf(r.body.checkoutUrl) }, doraT);
check("own amount (7.50 €) tip paid", r.status === 200 && r.body.tip?.amountCents === 750, [r.status, r.body]);
const months = lastMonthKeys(12);
const [ly, lm] = months[10].split("-").map(Number);
const lastMonthPaidAt = new Date(Date.UTC(ly, lm - 1, 15, 12));
await Tip.create({ booking: new Tip.base.Types.ObjectId(), customer: carl._id, worker: anna._id, amountCents: 300, status: "paid", paidAt: lastMonthPaidAt, mode: "live", payout: { status: "pending", dueAt: payoutDueAt(lastMonthPaidAt) } });

r = await call("GET", "/worker/tips", null, annaT);
check("stats: tips this month 17.50 € from 2 customers", r.status === 200 && r.body.thisMonth.cents === 1750 && r.body.thisMonth.count === 2 && r.body.thisMonth.customers === 2 && r.body.thisMonth.month === months[11], r.body.thisMonth);
check("stats: 12-month history, last month 3 €, current month 17.50 €", r.body.months.length === 12 && r.body.months[10].cents === 300 && r.body.months[10].customers === 1 && r.body.months[11].cents === 1750 && r.body.last12MonthsCents === 2050, r.body.months?.slice(9));
check("stats: open (waiting for payout) 20.50 €, recent list", r.body.openCents === 2050 && r.body.paidOutCents === 0 && r.body.recent.length === 3 && r.body.recent[0].reference, { open: r.body.openCents, recent: r.body.recent?.length });
r = await call("GET", "/worker/tips", null, benT);
check("stats are per cleaner (Ben has none)", r.body.thisMonth.cents === 0 && r.body.months.every((m) => m.cents === 0), r.body.thisMonth);
r = await call("GET", "/worker/tips", null, carlT);
check("customers cannot read cleaner tip stats", r.status === 403, r.status);

// ---------- Not revenue ----------
const finAfter = await finance();
const anaAfter = await analytics();
const p0 = finBefore.periods.month;
const p1 = finAfter.periods.month;
// job2 adds revenue of its own; compare against the booking figures only
const b2 = await Booking.findById(job2);
const job2Gross = b2.pricing?.totalCents ?? b2.estimate?.totalCents;
check("finance: gross revenue grows only by the new job, not by tips", p1.grossCents === p0.grossCents + job2Gross, { before: p0.grossCents, after: p1.grossCents, job2Gross });
check("finance: commission = revenue − cleaner pay, tips not included", p1.commissionCents === p1.grossCents - p1.cleanerPayCents && p1.cleanerPayCents === p0.cleanerPayCents + b2.workerPayout.amountCents, { p0, p1 });
check("finance: tips shown only as pass-through (17.50 € this month)", finAfter.tips?.cents === 1750 && finAfter.tips.count === 2, finAfter.tips);
check("analytics: revenue not affected by tips", anaAfter.revenue.collectedCents - anaBefore.revenue.collectedCents === (b2.pricing?.payableCents ?? job2Gross), { before: anaBefore.revenue, after: anaAfter.revenue });

// ---------- Admin: open payouts list tips separately ----------
r = await call("GET", "/admin/payouts/open", null, adminT);
let group = r.body.groups.find((g) => String(g.worker._id) === String(anna._id));
check("admin open payouts: tips listed separately and included in the amounts", group?.tipsCents === 2050 && group.tips.length === 3 && r.body.totals.tipsCents === 2050, group && { tipsCents: group.tipsCents, tips: group.tips.length });

// ---------- Refund of a tip by the admin ----------
const tip2 = await Tip.findOne({ booking: job2 });
const tip2Payment = await Payment.findById(tip2.payment);
r = await call("POST", `/admin/payments/${tip2Payment._id}/refund`, { amountCents: 100 }, adminT);
check("partial tip refund → 422 (full only)", r.status === 422 && r.body.code === "TIP_REFUND_FULL_ONLY", [r.status, r.body]);
const earnBeforeRefund = await earnings();
r = await call("POST", `/admin/payments/${tip2Payment._id}/refund`, {}, adminT);
const tip2After = await Tip.findById(tip2._id);
const b2After = await Booking.findById(job2);
check("tip refunded: Tip refunded, removed from pending payout", r.status === 200 && tip2After.status === "refunded" && tip2After.payout.status === "cancelled", [r.status, tip2After.status, tip2After.payout]);
check("tip refund does not touch the booking payment or hold the job pay", b2After.payment.status === "paid" && b2After.workerPayout.status === "pending", [b2After.payment.status, b2After.workerPayout.status]);
earn = await earnings();
check("cleaner pending amount drops by the refunded tip", earn.pendingCents === earnBeforeRefund.pendingCents - 750 && earn.tipsOpenCents === 1300, [earnBeforeRefund.pendingCents, earn.pendingCents, earn.tipsOpenCents]);
check("finance refunds do not count tip refunds", (await finance()).refunds.cents === finAfter.refunds.cents, null);

// ---------- Demo money: never paid out ----------
const job3 = await bookPaid(carlT, "carl@t.local", day(4), "09:00");
await assignAndStart(job3, anna._id, annaT);
await complete(job3, annaT);
r = await call("PUT", "/admin/payment-mode", { mode: "sandbox" }, adminT);
check("admin switches payments to demo", r.status === 200 && r.body.mode === "sandbox", r.body);
const earnBeforeDemo = await earnings();
await Email.deleteMany({ template: "tip.received" });
r = await call("POST", `/customer/bookings/${job3}/tip`, { amountCents: 1500 }, carlT);
r = await call("POST", `/customer/bookings/${job3}/tip/capture`, { orderId: orderOf(r.body.checkoutUrl) }, carlT);
const tip3 = await Tip.findOne({ booking: job3 });
check("demo tip captured but marked demo, no payout", r.status === 200 && tip3.demo === true && tip3.mode === "sandbox" && tip3.payout.status === "none", tip3);
earn = await earnings();
check("demo tip not in the cleaner's pending amount", earn.pendingCents === earnBeforeDemo.pendingCents && earn.tipsOpenCents === earnBeforeDemo.tipsOpenCents, [earnBeforeDemo.pendingCents, earn.pendingCents]);
check("no 'tip received' mail for demo money", (await Email.countDocuments({ template: "tip.received" })) === 0, null);
r = await call("GET", "/worker/tips", null, annaT);
check("demo tip not in the cleaner's statistics", r.body.thisMonth.cents === 1000 && r.body.thisMonth.count === 1, r.body.thisMonth);
await call("PUT", "/admin/payment-mode", { mode: "live" }, adminT);

// ---------- Regular payout includes the tips ----------
await Booking.updateMany({ assignedWorker: anna._id, "workerPayout.status": "pending" }, { "workerPayout.dueAt": new Date(Date.now() - 1000) });
await Tip.updateMany({ worker: anna._id, "payout.status": "pending" }, { "payout.dueAt": new Date(Date.now() - 1000) });
earn = await earnings();
r = await call("POST", "/admin/payouts", { workerId: String(anna._id), method: "bank" }, adminT);
const payout = await Payout.findById(r.body.payout?._id);
const tip1Paid = await Tip.findById(tip1._id);
check("payout amount = job pay + 100 % of the tips (10 € + 3 €)", r.status === 201 && payout.amountCents === earn.dueCents && payout.tipsCents === 1300 && payout.tips.length === 2, { status: r.status, amount: payout?.amountCents, due: earn.dueCents, tips: payout?.tipsCents });
check("tips marked paid with the payout; refunded and demo tips excluded", tip1Paid.payout.status === "paid" && String(tip1Paid.payout.payout) === String(payout._id) && !payout.tips.map(String).includes(String(tip3._id)) && !payout.tips.map(String).includes(String(tip2._id)) && (await Tip.findById(tip3._id)).payout.status === "none", tip1Paid.payout);
r = await call("POST", "/admin/payouts", { workerId: String(anna._id), method: "bank" }, adminT);
check("no second payout of the same tips (409)", r.status === 409, r.status);
r = await call("GET", "/worker/tips", null, annaT);
check("stats after payout: paid out 13 €, nothing open", r.body.paidOutCents === 1300 && r.body.openCents === 0, { paid: r.body.paidOutCents, open: r.body.openCents });
r = await call("GET", "/worker/earnings", null, annaT);
check("earnings: payout record shows its tips", r.body.payouts[0]?.tipsCents === 1300 && r.body.payouts[0].tipCount === 2, r.body.payouts[0]);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
