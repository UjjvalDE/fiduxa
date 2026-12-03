// Fiduxa Rewards – the points ledger. The ONLY place that changes balances.
//
// Production MongoDB is a standalone server (no multi-document transactions),
// so every step is an atomic single-document update guarded by a condition,
// and every ledger entry has a unique idempotencyKey (retries / duplicate
// webhooks become no-ops) – the same pattern as gift cards (gift-card.service).
// RewardAccount balances are a cache; recalculate() rebuilds them from the
// ledger, and the daily job checks for drift.
//
// Lots: credits (earn, referral, bonus, admin credit) keep `remainingPoints`
// and their own `expiresAt`. Using points takes from the lots that expire
// first (FIFO), so expiry is exact per earning entry.
import RewardAccount from "../models/reward-account.model.js";
import RewardReservation from "../models/reward-reservation.model.js";
import RewardTransaction, { REWARD_LOT_TYPES } from "../models/reward-transaction.model.js";
import { REWARDS } from "../config/pricing.js";
import { httpError } from "../utils/helpers.js";

const LIFETIME_EARNED_TYPES = ["earn", "referral_referrer", "referral_friend", "campaign_bonus", "adjust_credit"];

export const addMonths = (date, months) => {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // 31 Jan + 1 month → end of February, not 3 March
  if (d.getUTCDate() < day) d.setUTCDate(0);
  return d;
};

/** Account of a customer (created on first use) */
export const getAccount = async (customerId) =>
  RewardAccount.findOneAndUpdate(
    { customer: customerId },
    { $setOnInsert: { customer: customerId } },
    { upsert: true, returnDocument: "after" }
  );

const touch = { lastTransactionAt: () => new Date() };

const isDuplicate = (error) => error?.code === 11000;

/** Create a ledger entry; returns null when the idempotency key was used already */
const insertEntry = async (entry) => {
  try {
    return await RewardTransaction.create(entry);
  } catch (error) {
    if (isDuplicate(error)) return null;
    throw error;
  }
};

// ---------------------------------------------------------------------------
// Credits (lots)
// ---------------------------------------------------------------------------

/**
 * Credit points as a new lot. `status`: "available" (usable now) or "pending"
 * (e.g. cash not verified). Returns { tx, created }.
 */
export const creditPoints = async ({
  customer,
  type,
  points,
  status = "available",
  holdReason = null,
  booking = null,
  bookingRef = "",
  referral = null,
  campaign = null,
  description = "",
  reason = "",
  actor = null,
  basis,
  idempotencyKey,
  validityMonths = REWARDS.validityMonths,
}) => {
  if (!REWARD_LOT_TYPES.includes(type)) throw new Error(`Not a credit type: ${type}`);
  const pts = Math.floor(points);
  if (!(pts > 0)) return { tx: null, created: false };
  await getAccount(customer);
  const now = new Date();
  const available = status === "available";
  const tx = await insertEntry({
    customer,
    type,
    points: pts,
    status: available ? "available" : "pending",
    holdReason: available ? null : holdReason,
    booking,
    bookingRef,
    referral,
    campaign,
    remainingPoints: pts,
    availableAt: available ? now : null,
    // Validity counts from when the points become usable (frozen per lot)
    expiresAt: available ? addMonths(now, validityMonths) : null,
    basis: { ...basis, validityMonths },
    description,
    reason,
    actor,
    idempotencyKey,
  });
  if (!tx) return { tx: await RewardTransaction.findOne({ idempotencyKey }), created: false };
  await RewardAccount.updateOne(
    { customer },
    {
      $inc: {
        [available ? "availablePoints" : "pendingPoints"]: pts,
        ...(LIFETIME_EARNED_TYPES.includes(type) && { lifetimeEarnedPoints: pts }),
      },
      $set: { lastTransactionAt: touch.lastTransactionAt() },
    }
  );
  return { tx, created: true };
};

/** Pending lot → available (cash verified, review cleared, account restored). Idempotent. */
export const makeAvailable = async (txId) => {
  const lot = await RewardTransaction.findOne({ _id: txId, status: "pending" }).lean();
  if (!lot) return false;
  const months = lot.basis?.validityMonths ?? REWARDS.validityMonths;
  const now = new Date();
  const claimed = await RewardTransaction.findOneAndUpdate(
    { _id: txId, status: "pending" },
    { $set: { status: "available", holdReason: null, availableAt: now, expiresAt: addMonths(now, months) } },
    { returnDocument: "after" }
  );
  if (!claimed) return false;
  const pts = claimed.remainingPoints ?? 0;
  if (pts > 0) {
    await RewardAccount.updateOne(
      { customer: claimed.customer },
      { $inc: { pendingPoints: -pts, availablePoints: pts }, $set: { lastTransactionAt: now } }
    );
  }
  return true;
};

// ---------------------------------------------------------------------------
// Taking points from lots (FIFO by expiry)
// ---------------------------------------------------------------------------

/** Give lot allocations back (cancel/rollback) */
const restoreAllocations = async (allocations) => {
  for (const a of allocations ?? []) {
    if (a.points > 0) await RewardTransaction.updateOne({ _id: a.lot }, { $inc: { remainingPoints: a.points } });
  }
};

/**
 * Take `points` from the customer's available lots, soonest expiry first.
 * Caller must already have moved the points out of `availablePoints`.
 * Throws 409 (and restores) when the lots do not hold enough (cache drift).
 */
const allocateFromLots = async (customer, points, { preferLot = null } = {}) => {
  const allocations = [];
  let need = points;
  for (let round = 0; need > 0 && round < 5; round++) {
    const lots = await RewardTransaction.find({ customer, status: "available", remainingPoints: { $gt: 0 } })
      .sort({ expiresAt: 1, createdAt: 1 })
      .select("_id remainingPoints")
      .lean();
    if (preferLot) lots.sort((a, b) => (String(a._id) === String(preferLot) ? -1 : String(b._id) === String(preferLot) ? 1 : 0));
    if (!lots.length) break;
    for (const lot of lots) {
      if (need <= 0) break;
      const take = Math.min(need, lot.remainingPoints);
      const ok = await RewardTransaction.updateOne(
        { _id: lot._id, status: "available", remainingPoints: { $gte: take } },
        { $inc: { remainingPoints: -take } }
      );
      if (ok.modifiedCount === 1) {
        allocations.push({ lot: lot._id, points: take });
        need -= take;
      }
    }
  }
  if (need > 0) {
    await restoreAllocations(allocations);
    throw httpError(409, "Your points balance has changed. Please check the price again.");
  }
  return allocations;
};

/** Move points out of "available" (guarded – never negative). Returns false if not enough. */
const holdAvailable = async (customer, points, { allowSuspended = false } = {}) => {
  const res = await RewardAccount.updateOne(
    { customer, availablePoints: { $gte: points }, ...(!allowSuspended && { status: "active" }) },
    { $inc: { availablePoints: -points, reservedPoints: points } }
  );
  return res.modifiedCount === 1;
};

// ---------------------------------------------------------------------------
// Checkout reservations
// ---------------------------------------------------------------------------

/**
 * Reserve points for a booking (before payment). Idempotent per booking:
 * a second call for the same booking returns the existing reservation.
 */
export const reservePoints = async ({ customer, booking, points, discountCents }) => {
  const existing = await RewardReservation.findOne({ booking }).lean();
  if (existing && existing.status !== "released") return existing;
  if (existing) throw httpError(409, "Points for this booking were released already.");
  if (!(await holdAvailable(customer, points))) {
    throw httpError(409, "You do not have enough points available anymore. Please check the price again.");
  }
  let allocations;
  try {
    allocations = await allocateFromLots(customer, points);
  } catch (error) {
    await RewardAccount.updateOne({ customer }, { $inc: { availablePoints: points, reservedPoints: -points } });
    throw error;
  }
  try {
    return (await RewardReservation.create({ customer, booking, points, discountCents, allocations })).toObject();
  } catch (error) {
    // Same booking reserved in parallel → undo ours, keep the other one
    await restoreAllocations(allocations);
    await RewardAccount.updateOne({ customer }, { $inc: { availablePoints: points, reservedPoints: -points } });
    if (isDuplicate(error)) return RewardReservation.findOne({ booking }).lean();
    throw error;
  }
};

/** Booking paid/confirmed: the reserved points are used. Idempotent (duplicate webhooks). */
export const captureReservation = async (bookingId, { bookingRef = "" } = {}) => {
  const resv = await RewardReservation.findOneAndUpdate(
    { booking: bookingId, status: "reserved" },
    { $set: { status: "captured", capturedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!resv) return null;
  await RewardAccount.updateOne(
    { customer: resv.customer },
    { $inc: { reservedPoints: -resv.points, lifetimeRedeemedPoints: resv.points }, $set: { lastTransactionAt: new Date() } }
  );
  await insertEntry({
    customer: resv.customer,
    type: "redeem",
    points: -resv.points,
    status: "posted",
    booking: bookingId,
    bookingRef,
    allocations: resv.allocations,
    description: `Discount ${(resv.discountCents / 100).toFixed(2)} €`,
    idempotencyKey: `redeem:${bookingId}:${resv.attempt}`,
  });
  return resv;
};

/** Booking expired/cancelled/failed before payment: points go back. Idempotent. */
export const releaseReservation = async (bookingId, { reason = "" } = {}) => {
  const resv = await RewardReservation.findOneAndUpdate(
    { booking: bookingId, status: "reserved" },
    { $set: { status: "released", releasedAt: new Date(), releaseReason: reason } },
    { returnDocument: "after" }
  );
  if (!resv) return null;
  await restoreAllocations(resv.allocations);
  await RewardAccount.updateOne({ customer: resv.customer }, { $inc: { reservedPoints: -resv.points, availablePoints: resv.points } });
  return resv;
};

/**
 * Captured points given back (booking cancelled/refunded after payment).
 * The points return to the lots they came from (with their original expiry).
 */
export const restoreCaptured = async (bookingId, { reason = "", actor = null, bookingRef = "" } = {}) => {
  const resv = await RewardReservation.findOneAndUpdate(
    { booking: bookingId, status: "captured", restoredPoints: 0 },
    [{ $set: { restoredPoints: "$points" } }],
    { returnDocument: "after", updatePipeline: true }
  );
  if (!resv) return null;
  await restoreAllocations(resv.allocations);
  await RewardAccount.updateOne(
    { customer: resv.customer },
    { $inc: { availablePoints: resv.points, lifetimeRedeemedPoints: -resv.points }, $set: { lastTransactionAt: new Date() } }
  );
  await insertEntry({
    customer: resv.customer,
    type: "restore",
    points: resv.points,
    status: "posted",
    booking: bookingId,
    bookingRef,
    allocations: resv.allocations,
    description: "Points returned",
    reason,
    actor,
    idempotencyKey: `restore:${bookingId}:${resv.attempt}`,
  });
  return resv;
};

/** Late payment after the reservation was released: take the points again (or false). */
export const reacquireReservation = async (bookingId) => {
  const resv = await RewardReservation.findOne({ booking: bookingId }).lean();
  if (!resv || resv.status !== "released") return true; // nothing to do
  if (!(await holdAvailable(resv.customer, resv.points))) return false;
  let allocations;
  try {
    allocations = await allocateFromLots(resv.customer, resv.points);
  } catch {
    await RewardAccount.updateOne({ customer: resv.customer }, { $inc: { availablePoints: resv.points, reservedPoints: -resv.points } });
    return false;
  }
  const updated = await RewardReservation.updateOne(
    { _id: resv._id, status: "released" },
    { $set: { status: "reserved", allocations, releasedAt: null, releaseReason: "" }, $inc: { attempt: 1 } }
  );
  if (updated.modifiedCount !== 1) {
    await restoreAllocations(allocations);
    await RewardAccount.updateOne({ customer: resv.customer }, { $inc: { availablePoints: resv.points, reservedPoints: -resv.points } });
  }
  return true;
};

/** Booking re-priced: keep at most `points` reserved, give the rest back. */
export const shrinkReservation = async (bookingId, { points, discountCents }) => {
  const resv = await RewardReservation.findOne({ booking: bookingId, status: "reserved" }).lean();
  if (!resv || points >= resv.points) return resv;
  const giveBack = resv.points - points;
  // Return from the lots that expire last (keep the soon-expiring ones used)
  const allocations = resv.allocations.map((a) => ({ ...a }));
  let left = giveBack;
  const returned = [];
  for (let i = allocations.length - 1; i >= 0 && left > 0; i--) {
    const take = Math.min(left, allocations[i].points);
    allocations[i].points -= take;
    returned.push({ lot: allocations[i].lot, points: take });
    left -= take;
  }
  const res = await RewardReservation.updateOne(
    { _id: resv._id, status: "reserved", points: resv.points },
    { $set: { points, discountCents, allocations: allocations.filter((a) => a.points > 0) } }
  );
  if (res.modifiedCount !== 1) return RewardReservation.findById(resv._id).lean();
  await restoreAllocations(returned);
  await RewardAccount.updateOne({ customer: resv.customer }, { $inc: { reservedPoints: -giveBack, availablePoints: giveBack } });
  return RewardReservation.findById(resv._id).lean();
};

// ---------------------------------------------------------------------------
// Reversals, admin adjustments, expiry
// ---------------------------------------------------------------------------

/**
 * Take back up to `points` of an earlier credit (refund, cancellation, admin
 * correction). Pending points are simply reduced; available points come from
 * that lot first, then from other lots. What was already spent is NOT taken
 * (no negative balance) – it is recorded as `shortfallPoints`.
 * Returns the reversal entry (or null if this key was processed already).
 */
export const reverseCredit = async ({ original, points, reason = "", actor = null, idempotencyKey, description = "" }) => {
  const orig = await RewardTransaction.findById(original._id ?? original).lean();
  if (!orig || !(points > 0)) return null;
  const want = Math.min(Math.floor(points), orig.points);
  // Reserve the key first so concurrent calls cannot both take points
  const entry = await insertEntry({
    customer: orig.customer,
    type: "reverse",
    points: 0,
    status: "posted",
    booking: orig.booking,
    bookingRef: orig.bookingRef,
    referral: orig.referral,
    reversalOf: orig._id,
    description,
    reason,
    actor,
    idempotencyKey,
  });
  if (!entry) return null;

  let taken = 0;
  let allocations = [];
  if (orig.status === "pending") {
    const res = await RewardTransaction.findOneAndUpdate(
      { _id: orig._id, status: "pending", remainingPoints: { $gte: 1 } },
      [{ $set: { remainingPoints: { $max: [0, { $subtract: ["$remainingPoints", want] }] } } }],
      { returnDocument: "before", updatePipeline: true }
    );
    if (res) {
      taken = Math.min(want, res.remainingPoints);
      await RewardAccount.updateOne({ customer: orig.customer }, { $inc: { pendingPoints: -taken } });
    }
  } else {
    // As much as is still available (that lot first)
    const account = await RewardAccount.findOne({ customer: orig.customer }).lean();
    const possible = Math.min(want, account?.availablePoints ?? 0);
    if (possible > 0 && (await holdAvailable(orig.customer, possible, { allowSuspended: true }))) {
      try {
        allocations = await allocateFromLots(orig.customer, possible, { preferLot: orig._id });
        taken = possible;
      } catch {
        taken = 0;
      }
      // The held points leave "reserved" again (they are gone, not reserved)
      await RewardAccount.updateOne(
        { customer: orig.customer },
        { $inc: { reservedPoints: -possible, ...(taken ? {} : { availablePoints: possible }) } }
      );
    }
  }
  const shortfall = want - taken;
  await RewardTransaction.updateOne(
    { _id: entry._id },
    { $set: { points: -taken, shortfallPoints: shortfall, ...(allocations.length && { allocations }) } }
  );
  if (taken > 0) {
    await RewardAccount.updateOne(
      { customer: orig.customer },
      { $inc: { lifetimeReversedPoints: taken }, $set: { lastTransactionAt: new Date() } }
    );
  }
  return RewardTransaction.findById(entry._id).lean();
};

/** Admin debit (with reason). Never below zero. */
export const debitPoints = async ({ customer, points, reason, actor, idempotencyKey, description = "Admin correction" }) => {
  const pts = Math.floor(points);
  if (!(pts > 0)) throw httpError(422, "Points must be positive.");
  if (!(await holdAvailable(customer, pts, { allowSuspended: true }))) {
    throw httpError(409, "The customer does not have that many available points.");
  }
  let allocations;
  try {
    allocations = await allocateFromLots(customer, pts);
  } finally {
    await RewardAccount.updateOne({ customer }, { $inc: { reservedPoints: -pts, ...(allocations ? {} : { availablePoints: pts }) } });
  }
  const tx = await insertEntry({
    customer,
    type: "adjust_debit",
    points: -pts,
    status: "posted",
    allocations,
    description,
    reason,
    actor,
    idempotencyKey,
  });
  if (!tx) {
    // Retry of the same request → give the points back
    await restoreAllocations(allocations);
    await RewardAccount.updateOne({ customer }, { $inc: { availablePoints: pts } });
    return RewardTransaction.findOne({ idempotencyKey }).lean();
  }
  await RewardAccount.updateOne({ customer }, { $set: { lastTransactionAt: new Date() } });
  return tx.toObject();
};

/**
 * Expire lots whose validity is over. Idempotent (one "expire" entry per lot).
 * Returns the expire entries created (for the "points expired" e-mail).
 */
export const expireDueLots = async (now = new Date(), { limit = 500 } = {}) => {
  const due = await RewardTransaction.find({ status: "available", remainingPoints: { $gt: 0 }, expiresAt: { $lte: now } })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .lean();
  const created = [];
  for (const lot of due) {
    const claimed = await RewardTransaction.findOneAndUpdate(
      { _id: lot._id, status: "available", remainingPoints: lot.remainingPoints },
      { $set: { remainingPoints: 0 } },
      { returnDocument: "before" }
    );
    if (!claimed) continue; // changed meanwhile – next run
    const pts = claimed.remainingPoints;
    const tx = await insertEntry({
      customer: lot.customer,
      type: "expire",
      points: -pts,
      status: "posted",
      allocations: [{ lot: lot._id, points: pts }],
      reversalOf: lot._id,
      description: "Points expired",
      idempotencyKey: `expire:${lot._id}:${lot.expiresAt.getTime()}`,
    });
    if (!tx) continue;
    await RewardAccount.updateOne(
      { customer: lot.customer },
      { $inc: { availablePoints: -pts, lifetimeExpiredPoints: pts }, $set: { lastTransactionAt: now } }
    );
    created.push(tx.toObject());
  }
  return created;
};

/** Rebuild the cached balances of one account from the ledger (repair / checks). */
export const ledgerBalances = async (customer) => {
  const [lots, reserved, sums] = await Promise.all([
    RewardTransaction.aggregate([
      { $match: { customer, type: { $in: REWARD_LOT_TYPES }, status: { $in: ["available", "pending"] }, remainingPoints: { $gt: 0 } } },
      { $group: { _id: "$status", points: { $sum: "$remainingPoints" } } },
    ]),
    RewardReservation.aggregate([{ $match: { customer, status: "reserved" } }, { $group: { _id: null, points: { $sum: "$points" } } }]),
    RewardTransaction.aggregate([{ $match: { customer } }, { $group: { _id: "$type", points: { $sum: "$points" } } }]),
  ]);
  const lot = Object.fromEntries(lots.map((l) => [l._id, l.points]));
  const sum = Object.fromEntries(sums.map((s) => [s._id, s]));
  const pick = (t) => sum[t]?.points ?? 0;
  // Reversals (also of pending points) count in lifetimeReversed, not against lifetimeEarned
  return {
    availablePoints: lot.available ?? 0,
    pendingPoints: lot.pending ?? 0,
    reservedPoints: reserved[0]?.points ?? 0,
    lifetimeEarnedPoints: LIFETIME_EARNED_TYPES.reduce((n, t) => n + pick(t), 0),
    lifetimeRedeemedPoints: -pick("redeem") - pick("restore"),
    lifetimeExpiredPoints: -pick("expire"),
    lifetimeReversedPoints: -pick("reverse"),
  };
};

/** Compare cache and ledger; with `fix` the cache is overwritten. Returns the differences. */
export const recalculateAccount = async (customer, { fix = false } = {}) => {
  const [account, ledger] = await Promise.all([getAccount(customer), ledgerBalances(customer)]);
  const diff = Object.fromEntries(
    Object.entries(ledger).filter(([k, v]) => (account[k] ?? 0) !== v).map(([k, v]) => [k, { cached: account[k] ?? 0, ledger: v }])
  );
  if (fix && Object.keys(diff).length) await RewardAccount.updateOne({ customer }, { $set: ledger });
  return diff;
};
