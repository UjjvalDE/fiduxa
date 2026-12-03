// E2E: Fiduxa Rewards referrals (Mollie MOCK – no real money)
//   – every customer gets one permanent, random referral code + link
//   – link visit → registration with the code → verified → booked → completed → rewarded
//   – inviter +200, friend +100, exactly once (repeated events / completions)
//   – invalid code, self-referral, existing customer, second referral owner,
//     expired attribution, code entered later in the account
//   – suspicious (same phone as the inviter) → review, no rewards until cleared
//   – cash: rewards only after the cash is verified
//   – qualifying cleaning fully refunded → referral rewards taken back
//   – customer API shows progress with privacy-friendly names only
import { createHash } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, startMollieMock, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_rewards_referrals");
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
const { default: Referral } = await import(ROOT + "/src/models/referral.model.js");
const { default: ReferralVisit } = await import(ROOT + "/src/models/referral-visit.model.js");
const { default: RewardAccount } = await import(ROOT + "/src/models/reward-account.model.js");
const { default: RewardTransaction } = await import(ROOT + "/src/models/reward-transaction.model.js");
const { default: RewardFlag } = await import(ROOT + "/src/models/reward-flag.model.js");
const { default: Settings } = await import(ROOT + "/src/models/settings.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { REWARDS } = await import(ROOT + "/src/config/pricing.js");
const { completeJob } = await import(ROOT + "/src/services/job-completion.service.js");
const { releaseVerifiedCashPoints, earnForBooking } = await import(ROOT + "/src/services/rewards.service.js");
const { qualifyReferral } = await import(ROOT + "/src/services/referral.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await Settings.updateOne(
  { key: "platform" },
  { $set: { "policies.cash.minTier": "new", "policies.paymentMethods.enabled": ["mollie", "cash"], rewards: { ...REWARDS, enabled: true, referralsEnabled: true, redemptionEnabled: true } } },
  { upsert: true }
);
await loadSettings();
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const call = apiClient(base);
const { check, summary } = createChecker();
const sha = (v) => createHash("sha256").update(v).digest("hex");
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
await call("POST", "/admin/slots", { from: day(1), to: day(30), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 8 }, adminT);

const register = async (name, email, extra = {}) => {
  const r = await call("POST", "/auth/register", { name, email, password: "Password12345", phone: extra.phone, ...extra });
  return { token: r.body.token, user: await User.findOne({ email }) };
};
const verify = async (user) => {
  await User.updateOne({ _id: user._id }, { $set: { emailVerificationTokenHash: sha(`tok-${user._id}`), emailVerificationExpires: new Date(Date.now() + DAY_MS) } });
  return call("POST", "/auth/verify-email", { token: `tok-${user._id}` });
};
const book = async (token, d, extra = {}) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=180`)).body.data;
  return call("POST", "/bookings", {
    serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180, name: "Kunde", email: "kunde@t.local", phone: extra.phone ?? "030999000",
    postcode: "10115", address: extra.address ?? "Invalidenstr. 5", preferredDate: d, slotId: slots[0].windowId, startTime: slots[0].startTime,
    earlyStartConsent: true, paymentMethod: "mollie", ...extra,
  }, token);
};
const payAndComplete = async (bookingId, { cash = false } = {}) => {
  if (!cash) {
    const p = await Payment.findOne({ booking: bookingId, purpose: "booking" }).sort({ createdAt: -1 });
    mollie.setStatus(p.checkoutSessionId, "paid");
    await webhook(p.checkoutSessionId);
  }
  await Booking.updateOne({ _id: bookingId }, { $set: { assignedWorker: anna._id, status: "confirmed" } });
  const b = await Booking.findById(bookingId);
  await completeJob(b, cash ? { actor: anna._id, source: "worker", cashCollectedCents: b.payment.amountCents } : { actor: anna._id, source: "admin" });
};
const pointsOf = async (user) => (await RewardAccount.findOne({ customer: user._id }).lean()) ?? { availablePoints: 0, pendingPoints: 0 };

// ---------- the inviter ----------
const { token: maxT, user: max } = await register("Max Mustermann", "max@t.local", { phone: "030111111" });
await verify(max);
let r = await call("GET", "/rewards/me", null, maxT);
const code = r.body.referral?.code;
check("customer gets a referral code + link", /^[A-HJ-NP-Z2-9]{8}$/.test(code ?? "") && r.body.referral.link.endsWith(`/ref/${code}`), r.body.referral);
r = await call("GET", "/rewards/me", null, maxT);
check("the code is permanent", r.body.referral.code === code);
check("code contains no personal data", !/MAX|MUST/.test(code));

// ---------- link visit ----------
r = await call("POST", "/rewards/ref/visit", { code: code.toLowerCase() });
check("visit with a valid code → visit id, no owner details", r.body.valid === true && r.body.visitId && !JSON.stringify(r.body).includes("Max"), r.body);
const visitId = r.body.visitId;
r = await call("POST", "/rewards/ref/visit", { code: "ZZZZZZZZ" });
check("unknown code → invalid", r.body.valid === false);

// ---------- friend via link ----------
const { token: miaT, user: mia } = await register("Mia Schulz", "mia@t.local", { referralCode: code, referralVisitId: visitId });
let ref = await Referral.findOne({ referred: mia._id }).lean();
check("registration with the link → referral 'registered', linked to the inviter", ref?.status === "registered" && String(ref.referrer) === String(max._id) && ref.source === "link");
check("visit marked as used", String((await ReferralVisit.findById(visitId)).usedBy) === String(mia._id));
await verify(mia);
check("email verified → 'verified'", (await Referral.findById(ref._id)).status === "verified");

r = await book(miaT, day(3));
check("friend books", r.status === 201, [r.status, r.body?.message]);
const miaB1 = r.body.booking.id;
const p1 = await Payment.findOne({ booking: miaB1, purpose: "booking" });
mollie.setStatus(p1.checkoutSessionId, "paid");
await webhook(p1.checkoutSessionId);
check("booking confirmed → 'booked'", (await Referral.findById(ref._id)).status === "booked");
await payAndComplete(miaB1);
ref = await Referral.findById(ref._id).lean();
check("first paid + completed cleaning → 'rewarded'", ref.status === "rewarded" && String(ref.qualifyingBooking) === String(miaB1), ref.status);
check("inviter +200 points", (await pointsOf(max)).availablePoints === 200);
const miaEarn = await RewardTransaction.findOne({ idempotencyKey: `earn:${miaB1}` }).lean();
check("friend +100 bonus on top of the cleaning points", (await pointsOf(mia)).availablePoints === 100 + miaEarn.points);
await qualifyReferral({ customer: mia._id, booking: await Booking.findById(miaB1).lean() });
await earnForBooking(miaB1);
check("repeated events → rewards still issued once", (await RewardTransaction.countDocuments({ referral: ref._id })) === 2 && (await pointsOf(max)).availablePoints === 200);

// ---------- second booking does not reward again ----------
r = await book(miaT, day(4));
await payAndComplete(r.body.booking.id);
check("friend's second cleaning → no second referral reward", (await RewardTransaction.countDocuments({ type: "referral_referrer" })) === 1);

// ---------- edge cases ----------
r = await call("POST", "/rewards/me/referral-code", { code }, maxT);
check("self-referral rejected", r.status === 409 && r.body.code === "REFERRAL_SELF_REFERRAL", r.body);
r = await call("POST", "/rewards/me/referral-code", { code }, miaT);
check("second referral owner rejected", r.status === 409 && r.body.code === "REFERRAL_ALREADY_REFERRED", r.body);
const { token: oldT, user: old } = await register("Olga Bestand", "olga@t.local");
await verify(old);
r = await book(oldT, day(5));
const op = await Payment.findOne({ booking: r.body.booking.id, purpose: "booking" });
mollie.setStatus(op.checkoutSessionId, "paid");
await webhook(op.checkoutSessionId);
r = await call("POST", "/rewards/me/referral-code", { code }, oldT);
check("existing customer (has a booking) cannot be referred", r.status === 409 && r.body.code === "REFERRAL_EXISTING_CUSTOMER", r.body);
const { token: lateT, user: lateU } = await register("Lena Spaet", "lena@t.local");
r = await call("POST", "/rewards/me/referral-code", { code: "WRONG123" }, lateT);
check("invalid code → 409", r.status === 409 && r.body.code === "REFERRAL_INVALID_CODE");
r = await call("POST", "/rewards/me/referral-code", { code }, lateT);
check("new customer can enter the code later in the account", r.status === 201 && (await Referral.findOne({ referred: lateU._id })).source === "code_in_account");
// expired link
const oldVisit = await ReferralVisit.create({ code, referrer: max._id, createdAt: new Date(Date.now() - 40 * DAY_MS) });
const { user: tom } = await register("Tom Alt", "tom@t.local", { referralCode: code, referralVisitId: String(oldVisit._id) });
check("link older than 30 days → no referral", !(await Referral.exists({ referred: tom._id })));
const { user: noCode } = await register("Nina Ohne", "nina@t.local", { referralCode: "!!" });
check("garbage code never blocks the registration", Boolean(noCode) && !(await Referral.exists({ referred: noCode._id })));

// ---------- suspicious → review ----------
const { token: twinT, user: twin } = await register("Max Zwilling", "max.zwilling@t.local", { referralCode: code, phone: "030 111111" });
ref = await Referral.findOne({ referred: twin._id }).lean();
check("same phone as the inviter → on review + flag", ref.review.status === "open" && (await RewardFlag.countDocuments({ referral: ref._id, kind: "self_referral" })) === 1, ref.review);
await verify(twin);
r = await book(twinT, day(6), { phone: "030777777" });
await payAndComplete(r.body.booking.id);
ref = await Referral.findById(ref._id).lean();
check("completed but on review → no referral rewards yet", ref.status === "completed" && (await RewardTransaction.countDocuments({ referral: ref._id })) === 0, ref.status);

// ---------- cash: rewards only after verification ----------
const { token: cashT, user: cashU } = await register("Cora Bar", "cora@t.local", { referralCode: code });
await verify(cashU);
r = await book(cashT, day(7), { paymentMethod: "cash" });
const cashB = r.body.booking.id;
await payAndComplete(cashB, { cash: true });
ref = await Referral.findOne({ referred: cashU._id }).lean();
check("cash cleaning reported by the cleaner → referral waits (status completed? no: booked)", ref.status === "booked" && (await RewardTransaction.countDocuments({ referral: ref._id })) === 0, ref.status);
await Booking.updateOne({ _id: cashB }, { $set: { "workerPayout.status": "paid" } });
await releaseVerifiedCashPoints();
ref = await Referral.findById(ref._id).lean();
check("cash verified → referral rewarded", ref.status === "rewarded" && (await pointsOf(max)).availablePoints === 400, { status: ref.status, max: (await pointsOf(max)).availablePoints });

// ---------- full refund of the qualifying cleaning ----------
const pay = await Payment.findOne({ booking: miaB1, purpose: "booking" });
r = await call("POST", `/admin/payments/${pay._id}/refund`, { reason: "complaint" }, adminT);
check("admin refunds Mia's qualifying cleaning in full", r.status === 200, [r.status, r.body?.message]);
ref = await Referral.findOne({ referred: mia._id }).lean();
check("→ referral rejected, both rewards taken back", ref.status === "rejected" && ref.rejectionReason === "qualifying_booking_refunded" && (await pointsOf(max)).availablePoints === 200, { status: ref.status, max: (await pointsOf(max)).availablePoints });

// ---------- customer view ----------
r = await call("GET", "/rewards/me/referrals", null, maxT);
const names = r.body.referrals?.map((x) => x.friend) ?? [];
check("inviter sees progress with privacy-friendly names only", names.includes("Mia S.") && !JSON.stringify(r.body).includes("mia@t.local") && !JSON.stringify(r.body).includes("Schulz"), names);
check("totals: successful + points from referrals", r.body.totals.successful === 1 && r.body.totals.points === 200, r.body.totals);
r = await call("GET", "/rewards/me/referrals", null, miaT);
check("customers only see their own referrals", r.body.referrals.length === 0);
r = await call("GET", "/rewards/me", null, adminT);
check("admin/worker tokens cannot use the customer endpoints", r.status === 403);

const { failures } = summary();
server.close();
process.exit(failures ? 1 : 0);
