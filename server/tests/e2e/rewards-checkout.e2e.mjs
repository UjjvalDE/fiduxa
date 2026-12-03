// E2E: Fiduxa Rewards at checkout + earning (Mollie MOCK – no real money)
//   – quote: points option vs. best promotion, never both, server-side amounts
//   – booking with points: reserved → captured only when paid (duplicate webhook safe)
//   – invoice shows the points discount before VAT; cleaner pay is NOT reduced by points
//   – completed + paid cleaning earns floor(€ paid) points, once
//   – partial refund → difference reversed; failed payment + expired hold → points back;
//     cancellation after payment → used points returned
//   – cash: reserved until the cash is recorded, earned points pending until verified
//   – feature switches: redemption off / rewards off
//   – two parallel bookings cannot spend the same points
import { ROOT, prepareEnv, createChecker, apiClient, startMollieMock, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_rewards_checkout");
delete process.env.LEGACY_PAYPAL_TESTS;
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
const { default: RewardAccount } = await import(ROOT + "/src/models/reward-account.model.js");
const { default: RewardTransaction } = await import(ROOT + "/src/models/reward-transaction.model.js");
const { default: RewardReservation } = await import(ROOT + "/src/models/reward-reservation.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { REWARDS } = await import(ROOT + "/src/config/pricing.js");
const { creditPoints, recalculateAccount } = await import(ROOT + "/src/services/rewards-ledger.service.js");
const { releaseVerifiedCashPoints } = await import(ROOT + "/src/services/rewards.service.js");
const { completeJob } = await import(ROOT + "/src/services/job-completion.service.js");
const { expireStaleHolds } = await import(ROOT + "/src/services/availability.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
// Cash allowed in this suite (as in the commission suite)
await (await import(ROOT + "/src/models/settings.model.js")).default.updateOne(
  { key: "platform" },
  { $set: { "policies.cash.minTier": "new", "policies.paymentMethods.enabled": ["mollie", "cash"] } },
  { upsert: true }
);
await loadSettings();
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const call = apiClient(base);
const { check, summary } = createChecker();
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const webhook = async (id) =>
  (await fetch(`${base}/payments/mollie/webhook`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${encodeURIComponent(id)}` })).status;

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const anna = await User.create({
  name: "Anna Nowak", email: "anna@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: "Anna Nowak",
});
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const carlT = (await call("POST", "/auth/register", { name: "Carl Kunde", email: "carl@t.local", password: "Password12345" })).body.token;
const carl = await User.findOne({ email: "carl@t.local" });
await call("POST", "/admin/slots", { from: day(1), to: day(30), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 8 }, adminT);

const property = { serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180 };
const quote = async (token, extra = {}) => (await call("POST", "/bookings/quote", { ...property, ...extra }, token)).body.quote;
const book = async (token, d, extra = {}) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=180`)).body.data;
  const t = slots[0];
  return call("POST", "/bookings", {
    ...property, name: "Carl Kunde", email: "carl@t.local", phone: "030123456", postcode: "10115", address: "Invalidenstr. 5",
    preferredDate: d, slotId: t.windowId, startTime: t.startTime, earlyStartConsent: true, paymentMethod: "mollie", ...extra,
  }, token);
};
const paymentOf = (bookingId) => Payment.findOne({ booking: bookingId, purpose: "booking" }).sort({ createdAt: -1 });
const acc = async () => RewardAccount.findOne({ customer: carl._id }).lean();
const setRewards = (patch) => call("PUT", "/admin/settings", { rewards: { ...REWARDS, ...patch } }, adminT);
const complete = async (bookingId, opts = {}) => {
  await Booking.updateOne({ _id: bookingId }, { $set: { assignedWorker: anna._id, status: "confirmed" } });
  const b = await Booking.findById(bookingId);
  return completeJob(b, { actor: anna._id, source: opts.cashCollectedCents !== undefined ? "worker" : "admin", ...opts });
};

// ---------- switches ----------
let q = await quote(carlT, { usePoints: true });
check("rewards off (default): quote offers no points", q.rewards?.enabled === false && q.rewards.reason === "disabled" && q.lines.rewardsDiscountCents === 0, q.rewards);
let r = await setRewards({ enabled: true, redemptionEnabled: true });
check("admin switches rewards + redemption on (settings section 'rewards')", r.status === 200, [r.status, r.body?.message]);

// ---------- quote ----------
q = await quote(carlT, { usePoints: true });
check("no points yet → not eligible (no_points), price unchanged", q.rewards.eligible === false && q.rewards.reason === "no_points" && q.rewards.applied === false);
await creditPoints({ customer: carl._id, type: "adjust_credit", points: 60, reason: "test", idempotencyKey: "test:carl:60" });
q = await quote(carlT, { usePoints: true });
check("60 points < 100 minimum → below_minimum", q.rewards.reason === "below_minimum" && q.rewards.applied === false);
await creditPoints({ customer: carl._id, type: "adjust_credit", points: 940, reason: "test", idempotencyKey: "test:carl:940" });
const plain = await quote(carlT);
const price = plain.lines.priceCents;
const capPoints = Math.floor(Math.floor(price * 0.2) / 5);
check("quote without the switch: points offered, not applied", plain.rewards.eligible && !plain.rewards.applied && plain.rewards.points === Math.min(1000, capPoints) && plain.lines.totalCents === price - plain.lines.promotionDiscountCents, plain.rewards);
q = await quote(carlT, { usePoints: true });
check("quote with points: 20 % cap, € = points × 0.05, promotion not stacked",
  q.rewards.applied && q.rewards.points === capPoints && q.lines.rewardsDiscountCents === capPoints * 5 && q.lines.promotionDiscountCents === 0 && q.promotion === null &&
    q.lines.totalCents === price - capPoints * 5,
  { price, lines: q.lines });
check("VAT is calculated on the price after the points discount", q.lines.vatCents === Math.round(q.lines.totalCents - q.lines.totalCents / 1.19), q.lines);
check("quote says which option is better", ["points", "promotion", "equal"].includes(q.rewards.better), q.rewards.better);

// ---------- booking with points → paid ----------
r = await book(carlT, day(3), { usePoints: true, expectedPayableCents: q.lines.payableCents });
check("booking with points accepted", r.status === 201, [r.status, r.body?.message]);
const b1 = r.body.booking?.id;
let resv = await RewardReservation.findOne({ booking: b1 }).lean();
check("points reserved for the booking (not captured before payment)", resv?.status === "reserved" && resv.points === capPoints && (await acc()).reservedPoints === capPoints && (await acc()).availablePoints === 1000 - capPoints);
let bk = await Booking.findById(b1).lean();
check("booking stores points + discount; payable = price − discount", bk.pricing.rewardsPoints === capPoints && bk.pricing.rewardsDiscountCents === capPoints * 5 && bk.payment.amountCents === price - capPoints * 5);
const p1 = await paymentOf(b1);
mollie.setStatus(p1.checkoutSessionId, "paid");
await webhook(p1.checkoutSessionId);
await webhook(p1.checkoutSessionId); // duplicate
resv = await RewardReservation.findOne({ booking: b1 }).lean();
check("payment settled → points captured once (duplicate webhook ignored)", resv.status === "captured" && (await RewardTransaction.countDocuments({ booking: b1, type: "redeem" })) === 1 && (await acc()).reservedPoints === 0 && (await acc()).lifetimeRedeemedPoints === capPoints);
bk = await Booking.findById(b1).lean();
check("invoice records the points discount", bk.invoice?.rewardsDiscountCents === capPoints * 5, bk.invoice);

// ---------- completion → earn; cleaner pay unchanged ----------
await complete(b1);
bk = await Booking.findById(b1).lean();
const paidCents = price - capPoints * 5;
let earn = await RewardTransaction.findOne({ idempotencyKey: `earn:${b1}` }).lean();
check("completed + paid → earns floor(€ paid) points", earn?.points === Math.floor(paidCents / 100) && earn.status === "available", earn);
const wp = bk.workerPayout;
const base100 = bk.pricing.totalCents + bk.pricing.rewardsDiscountCents;
check("cleaner pay is calculated on the price BEFORE the points discount", wp && wp.amountCents === base100 - Math.round((base100 * wp.commissionPct) / 100), wp);
const { earnForBooking } = await import(ROOT + "/src/services/rewards.service.js");
await earnForBooking(b1);
check("earning again (repeated completion event) → still one entry", (await RewardTransaction.countDocuments({ booking: b1, type: "earn" })) === 1);

// ---------- partial refund → reversal ----------
const pay1 = await paymentOf(b1);
r = await call("POST", `/admin/payments/${pay1._id}/refund`, { amountCents: 2000, reason: "complaint" }, adminT);
check("admin partial refund of €20", r.status === 200, [r.status, r.body?.message]);
const rev = await RewardTransaction.findOne({ reversalOf: earn._id, type: "reverse" }).lean();
const target = Math.floor((paidCents - 2000) / 100);
check("partial refund → points recalculated, difference reversed", rev && -rev.points === earn.points - target, { earn: earn.points, target, rev: rev?.points });

// ---------- failed payment + expired hold → points back ----------
let before = await acc();
q = await quote(carlT, { usePoints: true });
r = await book(carlT, day(5), { usePoints: true, expectedPayableCents: q.lines.payableCents });
const b2 = r.body.booking?.id;
const p2 = await paymentOf(b2);
mollie.setStatus(p2.checkoutSessionId, "failed");
await webhook(p2.checkoutSessionId);
check("failed payment: points stay reserved while the customer may retry", (await RewardReservation.findOne({ booking: b2 })).status === "reserved");
await Booking.updateOne({ _id: b2 }, { $set: { holdExpiresAt: new Date(Date.now() - 60_000) } });
await expireStaleHolds();
check("hold expired (abandoned checkout) → reservation released, balance as before", (await RewardReservation.findOne({ booking: b2 })).status === "released" && (await acc()).availablePoints === before.availablePoints && (await acc()).reservedPoints === 0);

// ---------- paid, then cancelled → used points returned ----------
before = await acc();
q = await quote(carlT, { usePoints: true });
r = await book(carlT, day(12), { usePoints: true, expectedPayableCents: q.lines.payableCents });
const b3 = r.body.booking?.id;
const p3 = await paymentOf(b3);
mollie.setStatus(p3.checkoutSessionId, "paid");
await webhook(p3.checkoutSessionId);
check("third booking paid with points", (await RewardReservation.findOne({ booking: b3 })).status === "captured");
r = await call("POST", `/customer/bookings/${b3}/cancel`, { reason: "Plans changed" }, carlT);
check("customer cancels (free, > 24 h) → refund", r.status === 200, [r.status, r.body?.message]);
check("cancellation → used points returned", (await acc()).availablePoints === before.availablePoints && (await RewardTransaction.countDocuments({ booking: b3, type: "restore" })) === 1);
check("cancelled booking earns nothing", (await RewardTransaction.countDocuments({ booking: b3, type: "earn" })) === 0);

// ---------- cash ----------
before = await acc();
q = await quote(carlT, { usePoints: true, paymentMethod: "cash" });
r = await book(carlT, day(7), { usePoints: true, paymentMethod: "cash", expectedPayableCents: q.lines.payableCents });
const b4 = r.body.booking?.id;
check("cash booking with points accepted", r.status === 201, [r.status, r.body?.message]);
check("cash: points stay reserved until the cash is collected", (await RewardReservation.findOne({ booking: b4 }))?.status === "reserved");
const cashDue = (await Booking.findById(b4).lean()).payment.amountCents;
await complete(b4, { cashCollectedCents: cashDue });
check("cash recorded at completion → points captured", (await RewardReservation.findOne({ booking: b4 })).status === "captured");
earn = await RewardTransaction.findOne({ idempotencyKey: `earn:${b4}` }).lean();
check("cash cleaning: earned points are PENDING (cleaner's report is not proof)", earn?.status === "pending" && earn.holdReason === "cash" && (await acc()).pendingPoints === earn.points);
check("…and cannot be released before the cash is verified", (await releaseVerifiedCashPoints()) === 0);
await Booking.updateOne({ _id: b4 }, { $set: { "workerPayout.status": "paid" } });
check("cleaner payout with the cash netted settled → points become available", (await releaseVerifiedCashPoints()) === 1 && (await RewardTransaction.findById(earn._id)).status === "available" && (await acc()).pendingPoints === 0);

// ---------- parallel bookings ----------
await setRewards({ enabled: true, redemptionEnabled: true });
const dora = (await call("POST", "/auth/register", { name: "Dora Kundin", email: "dora@t.local", password: "Password12345" })).body.token;
const doraU = await User.findOne({ email: "dora@t.local" });
await creditPoints({ customer: doraU._id, type: "adjust_credit", points: capPoints, reason: "test", idempotencyKey: "test:dora" });
q = await quote(dora, { usePoints: true });
const both = await Promise.all([book(dora, day(8), { usePoints: true, expectedPayableCents: q.lines.payableCents }), book(dora, day(9), { usePoints: true, expectedPayableCents: q.lines.payableCents })]);
const okCount = both.filter((x) => x.status === 201).length;
const doraAcc = await RewardAccount.findOne({ customer: doraU._id }).lean();
check("two parallel bookings with the same points → only one gets them", okCount === 1 && doraAcc.reservedPoints === capPoints && doraAcc.availablePoints === 0, both.map((x) => [x.status, x.body?.code ?? x.body?.message]));

// ---------- switches again ----------
await setRewards({ enabled: true, redemptionEnabled: false });
q = await quote(carlT, { usePoints: true });
check("redemption switched off → no points at checkout", q.rewards.reason === "disabled" && q.lines.rewardsDiscountCents === 0);
await setRewards({ enabled: false });
q = await quote(carlT);
r = await book(carlT, day(10));
const b5 = r.body.booking?.id;
const p5 = await paymentOf(b5);
mollie.setStatus(p5.checkoutSessionId, "paid");
await webhook(p5.checkoutSessionId);
await complete(b5);
check("rewards switched off → completed cleaning earns nothing", (await RewardTransaction.countDocuments({ booking: b5 })) === 0);

// ---------- ledger consistency ----------
const drift = { carl: await recalculateAccount(carl._id), dora: await recalculateAccount(doraU._id) };
check("cached balances equal the ledger after all flows", !Object.keys(drift.carl).length && !Object.keys(drift.dora).length, drift);

const { failures } = summary();
server.close();
mollie.close?.();
process.exit(failures ? 1 : 0);
