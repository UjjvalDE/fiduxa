// Fiduxa Rewards – business rules on top of the ledger (rewards-ledger.service).
// Money is always integer cents, points always integers. Every amount the
// customer sees is calculated here on the server; the frontend only displays.
import Booking from "../models/booking.model.js";
import Payment from "../models/payment.model.js";
import RewardAccount from "../models/reward-account.model.js";
import RewardCampaign from "../models/reward-campaign.model.js";
import RewardTransaction from "../models/reward-transaction.model.js";
import { creditPoints, makeAvailable, reverseCredit } from "./rewards-ledger.service.js";
import { logger } from "../utils/logger.js";
import { isDemoPaymentMode } from "./paypal-mode.js";
import { REWARDS } from "../config/pricing.js";

export const pointsToCents = (points, valueCents = REWARDS.pointValueCents) => Math.floor(points) * valueCents;

export const serviceEligible = (serviceId, services = REWARDS.eligibleServices) =>
  !services?.length || services.includes(serviceId);

/**
 * Can this customer use points on a booking with this price (after the
 * recurring discount, before promotions)? Returns the maximum discount.
 *   reason: disabled | login | suspended | service | no_points | below_minimum | price_too_low
 */
export const redemptionOption = async ({ user, priceCents, serviceId }) => {
  const base = {
    enabled: Boolean(REWARDS.enabled && REWARDS.redemptionEnabled),
    eligible: false,
    reason: null,
    availablePoints: 0,
    minPoints: REWARDS.minRedeemPoints,
    maxPct: REWARDS.maxRedeemPct,
    pointValueCents: REWARDS.pointValueCents,
    points: 0,
    discountCents: 0,
  };
  if (!base.enabled) return { ...base, reason: "disabled" };
  if (!user?._id || user.role !== "consumer") return { ...base, reason: "login" };
  const account = await RewardAccount.findOne({ customer: user._id }).lean();
  const availablePoints = account?.availablePoints ?? 0;
  const out = { ...base, availablePoints };
  if (account?.status === "suspended") return { ...out, reason: "suspended" };
  if (!serviceEligible(serviceId)) return { ...out, reason: "service" };
  if (availablePoints <= 0) return { ...out, reason: "no_points" };
  if (availablePoints < REWARDS.minRedeemPoints) return { ...out, reason: "below_minimum" };
  // Cap: maxPct of the cleaning price, in whole points
  const capCents = Math.floor((priceCents * REWARDS.maxRedeemPct) / 100);
  const capPoints = Math.floor(capCents / REWARDS.pointValueCents);
  const points = Math.min(availablePoints, capPoints);
  if (points < REWARDS.minRedeemPoints) return { ...out, reason: "price_too_low", maxPointsForPrice: capPoints };
  return { ...out, eligible: true, points, discountCents: pointsToCents(points) };
};

// ---------------------------------------------------------------------------
// Earning points for a completed cleaning
// ---------------------------------------------------------------------------

const PAID_STATES = ["paid", "partially_refunded", "refunded"];

/**
 * Money the customer actually paid for THIS cleaning, in cents: the booking's
 * own payments (online or cash) minus refunds. Not counted: tips and extra
 * payments (price adjustments – separate Payment purposes), the gift-card part
 * (prepaid money, often issued for free) and anything above the booked price.
 */
export const eligibleCentsForBooking = async (booking) => {
  const payments = await Payment.find({ booking: booking._id, purpose: "booking", status: { $in: PAID_STATES } })
    .select("amountCents refundedCents")
    .lean();
  let paid = payments.reduce((n, p) => n + Math.max(0, (p.amountCents ?? 0) - (p.refundedCents ?? 0)), 0);
  // Older bookings without a separate payment record: the booking's own paid amount
  if (!payments.length && booking.payment?.status === "paid" && booking.payment?.method !== "gift_card") {
    paid = booking.payment?.cashCollectedCents ?? booking.payment?.amountCents ?? 0;
  }
  const booked = booking.pricing?.payableCents ?? booking.payment?.amountCents ?? paid;
  return Math.max(0, Math.min(paid, booked));
};

/** Integer-safe: floor(cents/100 × pointsPerEuro × multiplier) */
export const pointsFor = (eligibleCents, pointsPerEuro = REWARDS.pointsPerEuro, multiplier = 1) =>
  Math.floor((eligibleCents * Math.round(pointsPerEuro * 1000) * Math.round(multiplier * 1000)) / (100 * 1000 * 1000));

/** Running earning campaigns for this cleaning (best multiplier unless stackable, plus bonuses) */
export const earningCampaigns = async ({ serviceId, eligibleCents, now = new Date() }) => {
  const running = await RewardCampaign.find({
    status: "active",
    type: { $in: ["multiplier", "bonus"] },
    startAt: { $lte: now },
    endAt: { $gt: now },
  }).lean();
  const fits = running.filter(
    (c) =>
      (!c.eligibleServices?.length || c.eligibleServices.includes(serviceId)) &&
      eligibleCents >= (c.minBookingCents ?? 0) &&
      (!c.maxUses || c.uses < c.maxUses) &&
      (!c.budgetPoints || c.issuedPoints < c.budgetPoints)
  );
  const multipliers = fits.filter((c) => c.type === "multiplier").sort((a, b) => b.pointsMultiplier - a.pointsMultiplier);
  const bonuses = fits.filter((c) => c.type === "bonus").sort((a, b) => b.bonusPoints - a.bonusPoints);
  // No stacking unless every campaign involved allows it
  const pickedMultiplier = multipliers[0] ?? null;
  const stack = (list, first) => (first ? [first, ...list.filter((c) => c !== first && c.stackable && first.stackable)] : []);
  if (pickedMultiplier && bonuses.length && !(pickedMultiplier.stackable && bonuses[0].stackable)) {
    // Conflict: keep the multiplier (standard rule), skip non-stackable bonuses
    return { multiplier: pickedMultiplier, bonuses: bonuses.filter((b) => b.stackable && pickedMultiplier.stackable) };
  }
  return { multiplier: pickedMultiplier, bonuses: stack(bonuses, bonuses[0]) };
};

/** Take `points` from a campaign's budget/usage (atomic). Returns false when exhausted. */
const consumeCampaign = async (campaign, points, customer) => {
  if (campaign.maxPerCustomerPoints) {
    const [used] = await RewardTransaction.aggregate([
      { $match: { customer, campaign: campaign._id, points: { $gt: 0 } } },
      { $group: { _id: null, n: { $sum: "$points" } } },
    ]);
    if ((used?.n ?? 0) + points > campaign.maxPerCustomerPoints) return false;
  }
  const res = await RewardCampaign.updateOne(
    {
      _id: campaign._id,
      status: "active",
      ...(campaign.budgetPoints ? { $expr: { $lte: [{ $add: ["$issuedPoints", points] }, "$budgetPoints"] } } : {}),
      ...(campaign.maxUses ? { uses: { $lt: campaign.maxUses } } : {}),
    },
    { $inc: { issuedPoints: points, uses: 1 } }
  );
  return res.modifiedCount === 1;
};

/** Yearly cap (0 = none): how many more points this customer may earn this calendar year */
const yearlyRoom = async (customer, now = new Date()) => {
  if (!REWARDS.maxPointsPerCustomerPerYear) return Infinity;
  const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const [row] = await RewardTransaction.aggregate([
    { $match: { customer, type: { $in: ["earn", "campaign_bonus"] }, createdAt: { $gte: start } } },
    { $group: { _id: null, n: { $sum: "$points" } } },
  ]);
  return Math.max(0, REWARDS.maxPointsPerCustomerPerYear - (row?.n ?? 0));
};

/** Cash bookings: is the cash proven (not only the cleaner's own report)? */
export const cashVerified = (booking) =>
  booking.payment?.method !== "cash" ||
  (booking.payment?.status === "paid" &&
    !booking.feedback?.cashMismatch &&
    // The cleaner's payout with the cash netted was settled, or the office recorded/confirmed it
    (booking.workerPayout?.status === "paid" || Boolean(booking.payment?.cashVerifiedAt)));

/**
 * Award points for a completed + paid cleaning. Safe to call any number of
 * times (one "earn" entry per booking). Returns the earn entry or null.
 * backfill: one-time start bonus for cleanings from before the programme
 * (no campaigns, no e-mail, works before the programme is switched on).
 */
export const earnForBooking = async (bookingOrId, { backfill = false } = {}) => {
  if (!REWARDS.enabled && !backfill) return null;
  const booking =
    bookingOrId?._id && bookingOrId.status ? bookingOrId : await Booking.findById(bookingOrId?._id ?? bookingOrId).lean();
  if (!booking || booking.status !== "completed" || !booking.customer) return null;
  if (!["paid", "partially_refunded"].includes(booking.payment?.status)) return null;
  if (!serviceEligible(booking.serviceId)) return null;
  // Demo-mode payments (production in test mode) are not real money → no points
  if (isDemoPaymentMode(booking.payment?.mode)) return null;
  if (await RewardTransaction.exists({ idempotencyKey: `earn:${booking._id}` })) return null;

  const eligibleCents = await eligibleCentsForBooking(booking);
  if (eligibleCents <= 0 || eligibleCents < (REWARDS.minEligibleSpendCents ?? 0)) return null;

  const now = new Date();
  const { multiplier, bonuses } = backfill ? { multiplier: null, bonuses: [] } : await earningCampaigns({ serviceId: booking.serviceId, eligibleCents, now });
  const basePoints = pointsFor(eligibleCents);
  let points = basePoints;
  let usedMultiplier = null;
  if (multiplier) {
    const boosted = pointsFor(eligibleCents, REWARDS.pointsPerEuro, multiplier.pointsMultiplier);
    if (boosted > basePoints && (await consumeCampaign(multiplier, boosted - basePoints, booking.customer))) {
      points = boosted;
      usedMultiplier = multiplier;
    }
  }
  const room = await yearlyRoom(booking.customer, now);
  points = Math.min(points, room);
  if (points <= 0) return null;

  const account = await RewardAccount.findOne({ customer: booking.customer }).lean();
  const suspended = account?.status === "suspended";
  const cashOk = cashVerified(booking);
  const pending = suspended || !cashOk;
  const { tx, created } = await creditPoints({
    customer: booking.customer,
    type: "earn",
    points,
    status: pending ? "pending" : "available",
    holdReason: suspended ? "suspended" : !cashOk ? "cash" : null,
    booking: booking._id,
    bookingRef: booking.reference,
    campaign: usedMultiplier?._id ?? null,
    description: backfill ? "Start bonus: earlier cleaning" : "Cleaning completed",
    basis: {
      ...(backfill && { backfill: true }),
      eligibleCents,
      pointsPerEuro: REWARDS.pointsPerEuro,
      pointValueCents: REWARDS.pointValueCents,
      campaignMultiplier: usedMultiplier?.pointsMultiplier ?? 1,
    },
    idempotencyKey: `earn:${booking._id}`,
  });
  if (!created) return null;
  if (backfill) {
    // No e-mail per old cleaning (could be dozens) – the points simply appear in the account
    await RewardTransaction.updateOne({ _id: tx._id }, { $set: { notifiedAt: new Date() } });
    return tx;
  }

  for (const bonus of bonuses) {
    const pts = Math.min(bonus.bonusPoints, await yearlyRoom(booking.customer, now));
    if (pts > 0 && (await consumeCampaign(bonus, pts, booking.customer))) {
      await creditPoints({
        customer: booking.customer,
        type: "campaign_bonus",
        points: pts,
        status: pending ? "pending" : "available",
        holdReason: suspended ? "suspended" : !cashOk ? "cash" : null,
        booking: booking._id,
        bookingRef: booking.reference,
        campaign: bonus._id,
        description: bonus.name,
        idempotencyKey: `bonus:${bonus._id}:${booking._id}`,
      });
    }
  }
  await afterPointsChanged({ customer: booking.customer, booking, earnTx: tx });
  return tx;
};

/**
 * Hooks after points of a booking changed (referral step, e-mails). Loaded
 * lazily to keep the import graph free of cycles; never throws.
 */
export const afterPointsChanged = async (event) => {
  try {
    const { onRewardEvent } = await import("./rewards-events.service.js");
    await onRewardEvent(event);
  } catch (error) {
    logger.error({ err: error.message }, "Rewards follow-up failed");
  }
};

/** Pending cash points of bookings whose cash is now proven → available. Returns how many. */
export const releaseVerifiedCashPoints = async ({ limit = 200 } = {}) => {
  const pending = await RewardTransaction.find({ status: "pending", holdReason: "cash" }).limit(limit).lean();
  let released = 0;
  for (const tx of pending) {
    const booking = await Booking.findById(tx.booking).select("payment workerPayout feedback status customer reference serviceId").lean();
    if (!booking || !cashVerified(booking)) continue;
    if (await makeAvailable(tx._id)) {
      released++;
      await afterPointsChanged({ customer: tx.customer, booking, earnTx: { ...tx, status: "available" }, madeAvailable: true });
    }
  }
  return released;
};

/**
 * A booking payment was refunded (fully or partly): recalculate the points of
 * that cleaning with the rules frozen on the earn entry and take back the
 * difference. Idempotent per refunded total.
 */
export const syncPointsAfterRefund = async (bookingId) => {
  const booking = await Booking.findById(bookingId).lean();
  if (!booking) return null;
  const earn = await RewardTransaction.findOne({ idempotencyKey: `earn:${bookingId}` }).lean();
  const result = { reversed: 0 };
  if (earn) {
    const eligibleCents = await eligibleCentsForBooking(booking);
    const target = pointsFor(eligibleCents, earn.basis?.pointsPerEuro ?? REWARDS.pointsPerEuro, earn.basis?.campaignMultiplier ?? 1);
    const [done] = await RewardTransaction.aggregate([
      { $match: { reversalOf: earn._id, type: "reverse" } },
      { $group: { _id: null, taken: { $sum: "$points" }, short: { $sum: "$shortfallPoints" } } },
    ]);
    const alreadyBack = -(done?.taken ?? 0) + (done?.short ?? 0);
    const toReverse = earn.points - alreadyBack - target;
    if (toReverse > 0) {
      const rev = await reverseCredit({
        original: earn,
        points: toReverse,
        reason: "Refund",
        description: target === 0 ? "Cleaning refunded" : "Cleaning partly refunded",
        idempotencyKey: `reverse:${bookingId}:refund:${eligibleCents}`,
      });
      result.reversed = rev ? -rev.points : 0;
      result.shortfall = rev?.shortfallPoints ?? 0;
      if (rev) await afterPointsChanged({ customer: booking.customer, booking, reversal: rev });
    }
    // Campaign bonus is tied to the cleaning: fully refunded → bonus back too
    if (target === 0) {
      const bonuses = await RewardTransaction.find({ booking: bookingId, type: "campaign_bonus" }).lean();
      for (const b of bonuses) {
        await reverseCredit({ original: b, points: b.points, reason: "Refund", description: "Cleaning refunded", idempotencyKey: `reverse:${b._id}:refund` });
      }
    }
  }
  await afterPointsChanged({ customer: booking.customer, booking, refunded: true });
  return result;
};

/**
 * One-time start bonus: points for every paid, completed cleaning from before
 * the programme existed (same rules as normal earning: € actually paid, no
 * demo-mode payments, cash only when proven – else pending). Idempotent
 * (one "earn" entry per booking), so it can be re-run safely.
 * Returns { bookings, customers, points, pendingPoints }.
 */
export const backfillPastCleanings = async ({ dryRun = false, limit = 0, before = new Date() } = {}) => {
  const query = {
    status: "completed",
    "payment.status": { $in: ["paid", "partially_refunded"] },
    customer: { $ne: null },
    "job.completedAt": { $lte: before },
  };
  const cursor = Booking.find(query).sort({ "job.completedAt": 1 }).lean().cursor();
  const out = { bookings: 0, customers: new Set(), points: 0, pendingPoints: 0, skipped: 0 };
  const { default: User } = await import("../models/user.model.js");
  for await (const booking of cursor) {
    if (limit && out.bookings >= limit) break;
    if (await RewardTransaction.exists({ idempotencyKey: `earn:${booking._id}` })) {
      out.skipped++;
      continue;
    }
    const customer = await User.findById(booking.customer).select("role isActive anonymisedAt").lean();
    if (!customer || customer.role !== "consumer" || customer.isActive === false || customer.anonymisedAt) {
      out.skipped++;
      continue;
    }
    if (dryRun) {
      if (!serviceEligible(booking.serviceId) || isDemoPaymentMode(booking.payment?.mode)) {
        out.skipped++;
        continue;
      }
      const pts = pointsFor(await eligibleCentsForBooking(booking));
      if (pts <= 0) {
        out.skipped++;
        continue;
      }
      out.bookings++;
      out.customers.add(String(booking.customer));
      if (cashVerified(booking)) out.points += pts;
      else out.pendingPoints += pts;
      continue;
    }
    const tx = await earnForBooking(booking, { backfill: true });
    if (!tx) {
      out.skipped++;
      continue;
    }
    out.bookings++;
    out.customers.add(String(booking.customer));
    if (tx.status === "pending") out.pendingPoints += tx.points;
    else out.points += tx.points;
  }
  return { ...out, customers: out.customers.size };
};
