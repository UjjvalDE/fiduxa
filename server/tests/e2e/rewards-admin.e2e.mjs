// E2E: Fiduxa Rewards admin API
//   – admins only (customers/cleaners 403, anonymous 401)
//   – customer search + profile; adjustments need a reason, are idempotent,
//     never go negative, large ones are flagged; everything audited
//   – suspend (earnings held) / restore (released); release pending cash points
//   – reverse a transaction (history kept); recalculate balances
//   – referrals: list/detail with blocking reasons, review → approve → rewarded,
//     reject → rewards reversed
//   – campaigns: validation, double points applied to earning, overlap protection,
//     pause/end, results
//   – flags, overview cards + series, monthly report, CSV exports without e-mails
import { createHash, randomUUID } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_rewards_admin");
delete process.env.ASSIGNMENT_MODE;

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: Referral } = await import(ROOT + "/src/models/referral.model.js");
const { default: RewardAccount } = await import(ROOT + "/src/models/reward-account.model.js");
const { default: RewardTransaction } = await import(ROOT + "/src/models/reward-transaction.model.js");
const { default: RewardFlag } = await import(ROOT + "/src/models/reward-flag.model.js");
const { default: AuditLog } = await import(ROOT + "/src/models/audit-log.model.js");
const { default: Settings } = await import(ROOT + "/src/models/settings.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { REWARDS } = await import(ROOT + "/src/config/pricing.js");
const { earnForBooking } = await import(ROOT + "/src/services/rewards.service.js");
const { attachReferral } = await import(ROOT + "/src/services/referral.service.js");
const { DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await Settings.updateOne({ key: "platform" }, { $set: { rewards: { ...REWARDS, enabled: true, referralsEnabled: true, redemptionEnabled: true } } }, { upsert: true });
await loadSettings();
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const call = apiClient(base);
const { check, summary } = createChecker();
const sha = (v) => createHash("sha256").update(v).digest("hex");
const csv = async (path, token) => {
  const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, type: res.headers.get("content-type"), text: await res.text() };
};

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
await User.create({ name: "Wanda Worker", email: "wanda@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true, workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"] } });
const mk = (name, email, extra = {}) => User.create({ name, email, password: pw, role: "consumer", emailVerified: true, ...extra });
const kim = await mk("Kim Kunde", "kim@t.local");
const lea = await mk("Lea Freundin", "lea@t.local");
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const kimT = await login("kim@t.local");
const workerT = await login("wanda@t.local");

/** A completed + paid online cleaning (no payment provider needed) */
let n = 0;
const paidCleaning = async (customer, cents, extra = {}) => {
  n++;
  const b = await Booking.create({
    reference: `FID-T-${String(n).padStart(4, "0")}`, customer: customer._id, serviceId: "home-cleaning", areaM2: 60, condition: "normal", frequency: "one-time",
    preferredDate: new Date(), slot: "09:00", status: "completed", customerDetails: { name: customer.name, email: customer.email, phone: "030123", address: "Weg 1", postcode: "10115" },
    estimate: { totalCents: cents, durationMinutes: 180 }, pricing: { priceCents: cents, totalCents: cents, payableCents: cents },
    payment: { method: "mollie", status: "paid", amountCents: cents, paidAt: new Date() }, ...extra,
  });
  await Payment.create({ booking: b._id, customer: customer._id, purpose: "booking", provider: "mollie", status: "paid", amountCents: cents, currency: "EUR", checkoutSessionId: `tr_t${n}`, paidAt: new Date() });
  return b;
};

// ---------- access ----------
check("anonymous → 401", (await call("GET", "/admin/rewards/overview")).status === 401);
check("customer → 403", (await call("GET", "/admin/rewards/overview", null, kimT)).status === 403);
check("cleaner → 403", (await call("GET", "/admin/rewards/customers", null, workerT)).status === 403);

// ---------- customers ----------
await earnForBooking(await paidCleaning(kim, 8000));
let r = await call("GET", "/admin/rewards/customers?search=kim", null, adminT);
check("search customers by name/e-mail", r.status === 200 && r.body.customers.length === 1 && r.body.customers[0].availablePoints === 80, r.body.customers?.[0]);
r = await call("GET", `/admin/rewards/customers/${kim._id}`, null, adminT);
check("customer profile: balances, expiry schedule, history", r.body.account.availablePoints === 80 && r.body.expirySchedule.length === 1 && r.body.expirySchedule[0].expiresAt, r.body.account);

r = await call("POST", `/admin/rewards/customers/${kim._id}/adjust`, { points: 50, requestId: randomUUID() }, adminT);
check("adjustment without reason → 422", r.status === 422, r.status);
const reqId = randomUUID();
r = await call("POST", `/admin/rewards/customers/${kim._id}/adjust`, { points: 50, reason: "Goodwill after a complaint", requestId: reqId }, adminT);
await call("POST", `/admin/rewards/customers/${kim._id}/adjust`, { points: 50, reason: "Goodwill after a complaint", requestId: reqId }, adminT);
check("credit +50 with reason (double submit counted once)", r.status === 200 && (await RewardAccount.findOne({ customer: kim._id })).availablePoints === 130);
r = await call("POST", `/admin/rewards/customers/${kim._id}/adjust`, { points: -500, reason: "Too much", requestId: randomUUID() }, adminT);
check("debit beyond the balance → 409 (never negative)", r.status === 409);
r = await call("POST", `/admin/rewards/customers/${kim._id}/adjust`, { points: -30, reason: "Wrong credit corrected", requestId: randomUUID() }, adminT);
check("debit −30 → 100", r.status === 200 && (await RewardAccount.findOne({ customer: kim._id })).availablePoints === 100);
await call("POST", `/admin/rewards/customers/${kim._id}/adjust`, { points: 1500, reason: "Large compensation", requestId: randomUUID() }, adminT);
check("large adjustment is flagged for review", (await RewardFlag.countDocuments({ kind: "adjustment", customer: kim._id })) === 1);
check("adjustments are in the audit log with reason + before/after", (await AuditLog.countDocuments({ action: /^rewards\.points_(credited|debited)$/, entityId: kim._id, "after.reason": { $exists: true } })) === 3);

// ---------- suspend / restore ----------
r = await call("POST", `/admin/rewards/customers/${kim._id}/suspend`, { reason: "Investigating duplicate accounts" }, adminT);
check("suspend rewards (with reason)", r.status === 200 && r.body.account.status === "suspended");
const held = await earnForBooking(await paidCleaning(kim, 4000));
check("while suspended: new points are held (pending)", held.status === "pending" && held.holdReason === "suspended");
r = await call("POST", "/bookings/quote", { serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180, usePoints: true }, kimT);
check("while suspended: points cannot be redeemed", r.body.quote.rewards.reason === "suspended");
r = await call("POST", `/admin/rewards/customers/${kim._id}/restore`, { reason: "Checked – legitimate" }, adminT);
check("restore → held points become available", r.status === 200 && (await RewardTransaction.findById(held._id)).status === "available");

// ---------- release pending cash / reverse ----------
const cashB = await paidCleaning(kim, 5000, { payment: { method: "cash", status: "paid", amountCents: 5000, cashCollectedCents: 5000 } });
const cashTx = await earnForBooking(cashB);
check("cash cleaning → pending", cashTx.status === "pending" && cashTx.holdReason === "cash");
r = await call("POST", `/admin/rewards/transactions/${cashTx._id}/release`, { reason: "Cash received in the office" }, adminT);
check("admin confirms the cash → available, booking marked verified", r.status === 200 && (await RewardTransaction.findById(cashTx._id)).status === "available" && (await Booking.findById(cashB._id)).payment.cashVerifiedAt);
r = await call("POST", `/admin/rewards/transactions/${cashTx._id}/reverse`, { points: 20, reason: "Price corrected", requestId: randomUUID() }, adminT);
check("reverse 20 of 50 → reversal entry, original kept", r.status === 200 && r.body.reversal.points === -20 && (await RewardTransaction.findById(cashTx._id)).points === 50);
r = await call("POST", `/admin/rewards/customers/${kim._id}/recalculate`, null, adminT);
check("recalculate: cache already equals the ledger", r.status === 200 && Object.keys(r.body.diff).length === 0, r.body.diff);

// ---------- referrals ----------
await RewardAccount.updateOne({ customer: kim._id }, { $set: { referralCode: "KMCDEF23" } });
await attachReferral({ user: lea, code: "KMCDEF23", source: "code_at_signup" });
let ref = await Referral.findOne({ referred: lea._id }).lean();
r = await call("POST", `/admin/rewards/referrals/${ref._id}/review`, { reason: "Same street as the inviter" }, adminT);
check("admin marks a referral for review", r.status === 200 && (await Referral.findById(ref._id)).review.status === "open");
const leaB = await paidCleaning(lea, 9000);
await earnForBooking(leaB);
ref = await Referral.findById(ref._id).lean();
check("on review → completed, not rewarded", ref.status === "completed" && !(await RewardTransaction.exists({ referral: ref._id })));
r = await call("GET", `/admin/rewards/referrals/${ref._id}`, null, adminT);
check("detail shows the exact blocking reason", r.body.blockers.includes("on_review"), r.body.blockers);
r = await call("POST", `/admin/rewards/referrals/${ref._id}/approve`, { reason: "Different households – checked" }, adminT);
check("approve → normal checks pass → rewarded", r.status === 200 && r.body.rewarded === true && (await Referral.findById(ref._id)).status === "rewarded");
const kimBefore = (await RewardAccount.findOne({ customer: kim._id })).availablePoints;
r = await call("POST", `/admin/rewards/referrals/${ref._id}/reject`, { reason: "Proven duplicate person" }, adminT);
check("reject after reward → both rewards reversed", r.status === 200 && r.body.reversed === 2 && (await RewardAccount.findOne({ customer: kim._id })).availablePoints === kimBefore - REWARDS.referrerPoints);
r = await call("GET", "/admin/rewards/referrals?status=rejected", null, adminT);
check("referral list filter", r.body.referrals.length === 1 && r.body.referrals[0].referrer.email === "kim@t.local");

// ---------- campaigns ----------
const start = new Date(Date.now() - DAY_MS).toISOString();
const end = new Date(Date.now() + 7 * DAY_MS).toISOString();
r = await call("POST", "/admin/rewards/campaigns", { name: "Double points", type: "multiplier", pointsMultiplier: 1, startAt: start, endAt: end }, adminT);
check("campaign validation: multiplier must be > 1", r.status === 422);
r = await call("POST", "/admin/rewards/campaigns", { name: "Double points week", type: "multiplier", pointsMultiplier: 2, startAt: start, endAt: end, budgetPoints: 10000 }, adminT);
const camp = r.body.campaign;
check("campaign created as draft", r.status === 201 && camp.status === "draft");
r = await call("POST", `/admin/rewards/campaigns/${camp._id}/status`, { status: "active" }, adminT);
check("campaign activated", r.status === 200);
const dbl = await earnForBooking(await paidCleaning(kim, 6000));
check("double points applied to earning (60 € → 120 points)", dbl.points === 120 && String(dbl.campaign) === String(camp._id), dbl.points);
r = await call("POST", "/admin/rewards/campaigns", { name: "Triple", type: "multiplier", pointsMultiplier: 3, startAt: start, endAt: end }, adminT);
const r2 = await call("POST", `/admin/rewards/campaigns/${r.body.campaign._id}/status`, { status: "active" }, adminT);
check("overlapping non-stackable campaign cannot be activated", r2.status === 409 && r2.body.code === "CAMPAIGN_CONFLICT", r2.body);
r = await call("GET", `/admin/rewards/campaigns/${camp._id}/results`, null, adminT);
check("campaign results", r.body.results.pointsIssued === 120 && r.body.results.customers === 1, r.body.results);
await call("POST", `/admin/rewards/campaigns/${camp._id}/status`, { status: "paused" }, adminT);
const normal = await earnForBooking(await paidCleaning(kim, 6000));
check("paused campaign → standard points again", normal.points === 60);
await call("POST", `/admin/rewards/campaigns/${camp._id}/status`, { status: "ended" }, adminT);
r = await call("PATCH", `/admin/rewards/campaigns/${camp._id}`, { name: "Changed" }, adminT);
check("ended campaigns cannot be edited", r.status === 409);
check("earned points keep their campaign values after the campaign ends", (await RewardTransaction.findById(dbl._id)).points === 120);

// ---------- flags / overview / reports / exports / audit ----------
r = await call("GET", "/admin/rewards/flags", null, adminT);
const flag = r.body.flags[0];
check("open flags listed", r.status === 200 && r.body.flags.length >= 1);
r = await call("PATCH", `/admin/rewards/flags/${flag._id}`, { status: "legitimate", note: "Compensation was approved by the owner" }, adminT);
check("flag marked legitimate with a note", r.status === 200 && (await RewardFlag.findById(flag._id)).status === "legitimate");
r = await call("GET", "/admin/rewards/overview", null, adminT);
const c = r.body.cards;
const accounts = await RewardAccount.find().lean();
const sum = (k) => accounts.reduce((s, a) => s + a[k], 0);
check("overview cards match the database", c.pointsAvailable === sum("availablePoints") && c.members === accounts.length && c.outstandingLiabilityCents === (sum("availablePoints") + sum("pendingPoints") + sum("reservedPoints")) * 5 && c.referralsTotal === 1, c);
check("overview has a time series", Array.isArray(r.body.series) && r.body.series.some((s) => s.pointsIssued > 0));
r = await call("GET", "/admin/rewards/reports", null, adminT);
check("monthly report", r.status === 200 && r.body.months.length >= 1 && r.body.outstanding.points === c.pointsAvailable + c.pointsPending + c.pointsReserved);
let file = await csv("/admin/rewards/transactions/export.csv", adminT);
check("transactions CSV: download, no e-mail addresses", file.status === 200 && /text\/csv/.test(file.type) && file.text.includes("Kim Kunde") && !file.text.includes("@t.local"));
file = await csv("/admin/rewards/reports/export.csv", adminT);
check("report CSV", file.status === 200 && file.text.includes("Points issued"));
check("customers cannot download exports", (await csv("/admin/rewards/transactions/export.csv", kimT)).status === 403);
r = await call("GET", "/admin/rewards/audit", null, adminT);
check("rewards audit log lists admin actions", r.body.entries.length >= 10 && r.body.entries.every((e) => e.action.startsWith("rewards.")));
r = await call("GET", "/admin/rewards/transactions?group=admin", null, adminT);
check("ledger filter: admin adjustments", r.body.transactions.length === 3 && r.body.transactions.every((t) => t.type.startsWith("adjust_")));

const { failures } = summary();
server.close();
process.exit(failures ? 1 : 0);
