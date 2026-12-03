// E2E (database level): Fiduxa Rewards points ledger
//   – credits are lots with their own expiry; using points takes the oldest-expiring first
//   – reserve → capture / release / restore / late re-reserve, all idempotent
//   – concurrent redemptions can never spend the same points twice
//   – reversals never make a balance negative (shortfall recorded instead)
//   – pending points, expiry, admin debit, partial release on re-pricing
//   – cached balances always equal the ledger
// Separate test DB, no HTTP, no e-mails, no payments.
import { ROOT, prepareEnv, createChecker } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_rewards_ledger");

const { default: mongoose } = await import(ROOT + "/node_modules/mongoose/index.js");
const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: RewardAccount } = await import(ROOT + "/src/models/reward-account.model.js");
const { default: RewardTransaction } = await import(ROOT + "/src/models/reward-transaction.model.js");
const { default: RewardReservation } = await import(ROOT + "/src/models/reward-reservation.model.js");
const L = await import(ROOT + "/src/services/rewards-ledger.service.js");

await connectDB();
await RewardAccount.db.dropDatabase();
for (const M of [RewardAccount, RewardTransaction, RewardReservation]) await M.syncIndexes();
const { check, summary } = createChecker();
const id = () => new mongoose.Types.ObjectId();
const acc = (c) => RewardAccount.findOne({ customer: c }).lean();
const status = async (c) => {
  const a = await acc(c);
  return { available: a.availablePoints, pending: a.pendingPoints, reserved: a.reservedPoints, redeemed: a.lifetimeRedeemedPoints };
};
const customers = [];
const newCustomer = () => {
  const c = id();
  customers.push(c);
  return c;
};

// ---------- credits + idempotency ----------
const anna = newCustomer();
let r = await L.creditPoints({ customer: anna, type: "earn", points: 30, idempotencyKey: "earn:b1" });
check("credit 30 points → available 30", r.created && (await acc(anna)).availablePoints === 30);
r = await L.creditPoints({ customer: anna, type: "earn", points: 30, idempotencyKey: "earn:b1" });
check("same credit again (duplicate event) → no second credit", !r.created && (await acc(anna)).availablePoints === 30);
check("fractional points are floored", (await L.creditPoints({ customer: anna, type: "earn", points: 0.9, idempotencyKey: "earn:frac" })).created === false);

let err = await L.reservePoints({ customer: anna, booking: id(), points: 100, discountCents: 500 }).catch((e) => e);
check("reserving more than available → 409, balance unchanged", err?.statusCode === 409 && (await acc(anna)).availablePoints === 30 && (await acc(anna)).reservedPoints === 0);

// ---------- FIFO by expiry ----------
const ben = newCustomer();
const soon = await L.creditPoints({ customer: ben, type: "earn", points: 120, validityMonths: 1, idempotencyKey: "earn:ben:soon" });
const late = await L.creditPoints({ customer: ben, type: "earn", points: 200, validityMonths: 12, idempotencyKey: "earn:ben:late" });
check("lots carry their own expiry", soon.tx.expiresAt < late.tx.expiresAt);
const b1 = id();
const resv = await L.reservePoints({ customer: ben, booking: b1, points: 150, discountCents: 750 });
const alloc = Object.fromEntries(resv.allocations.map((a) => [String(a.lot), a.points]));
check("reserve 150 takes 120 from the soon-expiring lot, 30 from the other", alloc[String(soon.tx._id)] === 120 && alloc[String(late.tx._id)] === 30, alloc);
check("balances after reserve: 170 available, 150 reserved", JSON.stringify(await status(ben)) === JSON.stringify({ available: 170, pending: 0, reserved: 150, redeemed: 0 }), await status(ben));
const again = await L.reservePoints({ customer: ben, booking: b1, points: 150, discountCents: 750 });
check("reserving the same booking again returns the same reservation (no double hold)", String(again._id) === String(resv._id) && (await acc(ben)).reservedPoints === 150);

// ---------- capture / restore ----------
await L.captureReservation(b1, { bookingRef: "FX-1" });
check("capture: reserved → redeemed", JSON.stringify(await status(ben)) === JSON.stringify({ available: 170, pending: 0, reserved: 0, redeemed: 150 }));
check("capture twice (duplicate webhook) → no second redeem entry", (await L.captureReservation(b1)) === null && (await RewardTransaction.countDocuments({ type: "redeem", booking: b1 })) === 1);
await L.restoreCaptured(b1, { reason: "cancelled" });
check("restore after cancellation: points back in their lots", (await acc(ben)).availablePoints === 320 && (await RewardTransaction.findById(soon.tx._id)).remainingPoints === 120);
check("restore twice → no change", (await L.restoreCaptured(b1)) === null && (await acc(ben)).availablePoints === 320);

// ---------- release + late payment ----------
const b2 = id();
await L.reservePoints({ customer: ben, booking: b2, points: 100, discountCents: 500 });
await L.releaseReservation(b2, { reason: "hold expired" });
check("release (expired hold): points available again", (await acc(ben)).availablePoints === 320 && (await acc(ben)).reservedPoints === 0);
check("release twice → no change", (await L.releaseReservation(b2)) === null && (await acc(ben)).availablePoints === 320);
check("late payment: points taken again", (await L.reacquireReservation(b2)) === true && (await acc(ben)).reservedPoints === 100);
await L.captureReservation(b2);
check("late payment captured with attempt 1", (await RewardTransaction.countDocuments({ idempotencyKey: `redeem:${b2}:1` })) === 1);

// ---------- concurrency ----------
const cara = newCustomer();
await L.creditPoints({ customer: cara, type: "earn", points: 100, idempotencyKey: "earn:cara" });
const results = await Promise.allSettled(Array.from({ length: 6 }, () => L.reservePoints({ customer: cara, booking: id(), points: 100, discountCents: 500 })));
check("6 parallel redemptions of the same 100 points → exactly 1 succeeds", results.filter((x) => x.status === "fulfilled").length === 1, results.map((x) => x.status));
check("…and the balance is never negative", (await acc(cara)).availablePoints === 0 && (await acc(cara)).reservedPoints === 100);
const dora = newCustomer();
await L.creditPoints({ customer: dora, type: "earn", points: 300, idempotencyKey: "earn:dora" });
const same = id();
await Promise.allSettled(Array.from({ length: 4 }, () => L.reservePoints({ customer: dora, booking: same, points: 100, discountCents: 500 })));
check("4 parallel reserves for ONE booking → points held once", (await acc(dora)).reservedPoints === 100 && (await acc(dora)).availablePoints === 200 && (await RewardReservation.countDocuments({ booking: same })) === 1);

// ---------- re-pricing ----------
await L.shrinkReservation(same, { points: 60, discountCents: 300 });
check("booking re-priced: reservation shrinks 100 → 60, 40 back", (await acc(dora)).reservedPoints === 60 && (await acc(dora)).availablePoints === 240);

// ---------- reversals ----------
const emil = newCustomer();
const e1 = await L.creditPoints({ customer: emil, type: "earn", points: 100, idempotencyKey: "earn:emil:1", booking: id() });
let rev = await L.reverseCredit({ original: e1.tx, points: 100, idempotencyKey: "rev:emil:1", reason: "refund" });
check("full reversal of unused points → 0 left, no shortfall", rev.points === -100 && rev.shortfallPoints === 0 && (await acc(emil)).availablePoints === 0);
check("same reversal again → ignored", (await L.reverseCredit({ original: e1.tx, points: 100, idempotencyKey: "rev:emil:1" })) === null);
const e2 = await L.creditPoints({ customer: emil, type: "earn", points: 150, idempotencyKey: "earn:emil:2" });
await L.reservePoints({ customer: emil, booking: id(), points: 120, discountCents: 600 });
rev = await L.reverseCredit({ original: e2.tx, points: 150, idempotencyKey: "rev:emil:2", reason: "refund" });
check("reversal after points were spent: takes the 30 left, records 120 shortfall", rev.points === -30 && rev.shortfallPoints === 120 && (await acc(emil)).availablePoints === 0, rev);

// ---------- pending ----------
const finn = newCustomer();
const p1 = await L.creditPoints({ customer: finn, type: "earn", points: 80, status: "pending", holdReason: "cash", idempotencyKey: "earn:finn" });
check("pending credit counts as pending, not available, no expiry yet", (await acc(finn)).pendingPoints === 80 && (await acc(finn)).availablePoints === 0 && p1.tx.expiresAt === null);
check("pending points cannot be used", (await L.reservePoints({ customer: finn, booking: id(), points: 80, discountCents: 400 }).catch((e) => e))?.statusCode === 409);
rev = await L.reverseCredit({ original: p1.tx, points: 30, idempotencyKey: "rev:finn" });
check("partial reversal of pending points: 80 → 50 pending", rev.points === -30 && (await acc(finn)).pendingPoints === 50);
await L.makeAvailable(p1.tx._id);
const madeAvail = await RewardTransaction.findById(p1.tx._id).lean();
check("cash verified → 50 available, expiry set from now", (await acc(finn)).availablePoints === 50 && (await acc(finn)).pendingPoints === 0 && madeAvail.expiresAt > new Date());
check("making available twice → no change", (await L.makeAvailable(p1.tx._id)) === false && (await acc(finn)).availablePoints === 50);

// ---------- expiry ----------
const gina = newCustomer();
await L.creditPoints({ customer: gina, type: "earn", points: 40, validityMonths: 1, idempotencyKey: "earn:gina:1" });
await L.creditPoints({ customer: gina, type: "earn", points: 60, validityMonths: 12, idempotencyKey: "earn:gina:2" });
const in2Months = L.addMonths(new Date(), 2);
const expired = (await L.expireDueLots(in2Months)).filter((t) => String(t.customer) === String(gina));
check("expiry after 1 month: only the 40-point lot expires", expired.length === 1 && expired[0].points === -40 && (await acc(gina)).availablePoints === 60);
check("expiry job again → nothing new", (await L.expireDueLots(in2Months)).filter((t) => String(t.customer) === String(gina)).length === 0);
check("addMonths keeps month ends (31 Jan + 1 → 28/29 Feb)", L.addMonths(new Date(Date.UTC(2027, 0, 31)), 1).toISOString().slice(0, 10) === "2027-02-28");

// ---------- admin debit ----------
err = await L.debitPoints({ customer: gina, points: 61, reason: "test", idempotencyKey: "adj:gina:1" }).catch((e) => e);
check("admin debit beyond available → 409", err?.statusCode === 409 && (await acc(gina)).availablePoints === 60);
await L.debitPoints({ customer: gina, points: 10, reason: "correction", idempotencyKey: "adj:gina:2" });
await L.debitPoints({ customer: gina, points: 10, reason: "correction", idempotencyKey: "adj:gina:2" });
check("admin debit 10 (sent twice) → 50 left", (await acc(gina)).availablePoints === 50);

// ---------- cache == ledger ----------
const drift = [];
for (const c of customers) {
  const diff = await L.recalculateAccount(c);
  if (Object.keys(diff).length) drift.push({ c: String(c), diff });
}
check("cached balances equal the ledger for every test customer", drift.length === 0, drift);
await RewardAccount.updateOne({ customer: anna }, { $set: { availablePoints: 999 } });
const fixed = await L.recalculateAccount(anna, { fix: true });
check("drift is detected and repaired from the ledger", fixed.availablePoints?.cached === 999 && (await acc(anna)).availablePoints === 30);

const { failures } = summary();
await mongoose.disconnect();
process.exit(failures ? 1 : 0);
