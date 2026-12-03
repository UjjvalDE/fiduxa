// Fiduxa Rewards – referrals ("Freunde werben").
//   link /ref/CODE → visit (first-party id, no IP) → registration with the code
//   → email verified → first booking → first paid + completed cleaning
//   → inviter +referrerPoints, friend +friendPoints (exactly once each)
// Suspicious cases are put on review (admin decides) – never auto-banned.
import { randomInt } from "node:crypto";
import mongoose from "mongoose";
import Booking from "../models/booking.model.js";
import Referral from "../models/referral.model.js";
import ReferralVisit from "../models/referral-visit.model.js";
import RewardAccount from "../models/reward-account.model.js";
import RewardCampaign from "../models/reward-campaign.model.js";
import RewardTransaction from "../models/reward-transaction.model.js";
import User from "../models/user.model.js";
import { REWARDS } from "../config/pricing.js";
import { DAY_MS } from "../utils/helpers.js";
import { fingerprintOf } from "../utils/identity.js";
import { creditPoints, getAccount, reverseCredit } from "./rewards-ledger.service.js";
import { raiseFlag } from "./rewards-flags.service.js";
import { notifyReferralStep } from "./rewards-notify.service.js";

// No 0/O/1/I – easy to read out and type
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
export const normalizeReferralCode = (raw) => {
  const code = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return CODE_RE.test(code) ? code : null;
};
const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

const siteUrl = () => (process.env.PUBLIC_SITE_URL || process.env.CLIENT_URL || "https://fiduxa-cleaning.com").replace(/\/$/, "");
export const referralLink = (code) => `${siteUrl()}/ref/${code}`;

/** The customer's permanent referral code (created on first use) */
export const ensureReferralCode = async (customerId) => {
  const account = await getAccount(customerId);
  if (account.referralCode) return account.referralCode;
  for (let i = 0; i < 8; i++) {
    try {
      const updated = await RewardAccount.findOneAndUpdate(
        { customer: customerId, referralCode: null },
        { $set: { referralCode: newCode() } },
        { returnDocument: "after" }
      );
      if (updated) return updated.referralCode;
      return (await RewardAccount.findOne({ customer: customerId }).lean()).referralCode; // set in parallel
    } catch (error) {
      if (error?.code !== 11000) throw error; // collision → next code
    }
  }
  throw new Error("Could not create a referral code");
};

const history = (status, note = "", by = null) => ({ status, at: new Date(), note, by });

/** Referrer behind a code, only if referrals may be earned now */
const referrerForCode = async (code) => {
  const account = await RewardAccount.findOne({ referralCode: code }).lean();
  if (!account || account.status !== "active") return null;
  const user = await User.findById(account.customer).select("role isActive anonymisedAt email phone").lean();
  if (!user || user.role !== "consumer" || user.isActive === false || user.anonymisedAt) return null;
  return { account, user };
};

/** Public: a referral link was opened. Returns { valid, visitId } – never who invited. */
export const recordVisit = async (rawCode) => {
  const code = normalizeReferralCode(rawCode);
  if (!REWARDS.enabled || !REWARDS.referralsEnabled || !code) return { valid: false };
  const ref = await referrerForCode(code);
  if (!ref) return { valid: false };
  const visit = await ReferralVisit.create({ code, referrer: ref.account.customer });
  return { valid: true, visitId: String(visit._id), code };
};

/** A real (confirmed / running / done) booking exists for this customer? */
const hasRealBooking = (userId) => Booking.exists({ customer: userId, status: { $in: ["confirmed", "in_progress", "completed"] } });

/**
 * Attach a new customer to their inviter. Never throws (registration must not
 * fail because of a referral) – returns { ok, reason }.
 *   source: link | code_at_signup | code_in_account
 */
export const attachReferral = async ({ user, code: rawCode, visitId = null, source = "link" }) => {
  try {
    if (!REWARDS.enabled || !REWARDS.referralsEnabled) return { ok: false, reason: "disabled" };
    const code = normalizeReferralCode(rawCode);
    if (!code) return { ok: false, reason: "invalid_code" };
    if (!user || user.role !== "consumer") return { ok: false, reason: "not_customer" };
    if (await Referral.exists({ referred: user._id })) return { ok: false, reason: "already_referred" };
    const ref = await referrerForCode(code);
    if (!ref) return { ok: false, reason: "invalid_code" };
    if (String(ref.account.customer) === String(user._id)) return { ok: false, reason: "self_referral" };

    // New customers only: entered later in the account → young account without a booking
    const now = Date.now();
    if (source === "code_in_account") {
      const age = now - new Date(user.createdAt ?? now).getTime();
      if (age > REWARDS.attributionDays * DAY_MS) return { ok: false, reason: "too_late" };
    }
    if (await hasRealBooking(user._id)) return { ok: false, reason: "existing_customer" };

    let visit = null;
    if (visitId && mongoose.isValidObjectId(visitId)) {
      visit = await ReferralVisit.findOne({ _id: visitId, code, usedBy: null }).lean();
      if (visit && now - visit.createdAt.getTime() > REWARDS.attributionDays * DAY_MS) {
        return { ok: false, reason: "attribution_expired" };
      }
    }

    const referral = await Referral.create({
      referrer: ref.account.customer,
      referred: user._id,
      code,
      source,
      visit: visit?._id ?? null,
      attributedAt: visit?.createdAt ?? new Date(),
      registeredAt: new Date(),
      status: user.emailVerified ? "verified" : "registered",
      verifiedAt: user.emailVerified ? new Date() : null,
      history: [history("registered", source), ...(user.emailVerified ? [history("verified")] : [])],
    });
    if (visit) await ReferralVisit.updateOne({ _id: visit._id, usedBy: null }, { $set: { usedBy: user._id, usedAt: new Date() } });
    await reviewChecks(referral, { user, referrer: ref.user });
    await notifyReferralStep(referral._id, "registered");
    return { ok: true, referral };
  } catch (error) {
    if (error?.code === 11000) return { ok: false, reason: "already_referred" };
    return { ok: false, reason: "error" };
  }
};

/** Put a referral on manual review (rewards wait until an admin decides) */
export const openReview = async (referral, reason, details = "", flag = null) => {
  await Referral.updateOne(
    { _id: referral._id, "review.status": { $in: ["none", "open"] } },
    { $set: { "review.status": "open" }, $addToSet: { "review.reasons": reason } }
  );
  if (flag) await raiseFlag({ ...flag, referral: referral._id, details, dedupeKey: `${flag.kind}:${referral._id}` });
};

/** Checks at registration: same identity as the inviter, unusual volume */
const reviewChecks = async (referral, { user, referrer }) => {
  const a = fingerprintOf({ email: user.email, phone: user.phone });
  const b = fingerprintOf({ email: referrer.email, phone: referrer.phone });
  if ((a.email && a.email === b.email) || (a.phone && a.phone === b.phone)) {
    await openReview(referral, "same_identity", "E-mail or phone of the invited customer matches the inviter.", { kind: "self_referral", customer: user._id });
  }
  const since = new Date(Date.now() - DAY_MS);
  const today = await Referral.countDocuments({ referrer: referral.referrer, createdAt: { $gte: since } });
  if (today > REWARDS.referralsPerDayReview) {
    await openReview(referral, "volume", `${today} registrations in 24 hours for this inviter.`, { kind: "referral_volume", customer: referral.referrer });
  }
};

/** Email verified → step "verified" */
export const onEmailVerified = async (user) => {
  await Referral.updateOne(
    { referred: user._id, status: "registered" },
    { $set: { status: "verified", verifiedAt: new Date() }, $push: { history: history("verified") } }
  );
};

/**
 * Booking confirmed → step "booked". Same address/phone as the inviter's own
 * bookings → review (e.g. same household).
 */
export const onBookingConfirmed = async (booking) => {
  const referral = await Referral.findOne({ referred: booking.customer, status: { $in: ["registered", "verified"] } }).lean();
  if (!referral) return;
  await Referral.updateOne(
    { _id: referral._id, status: { $in: ["registered", "verified"] } },
    { $set: { status: "booked", bookedAt: new Date() }, $push: { history: history("booked", booking.reference) } }
  );
  await notifyReferralStep(referral._id, "booked");
  const fp = fingerprintOf({ phone: booking.customerDetails?.phone, address: booking.customerDetails?.address, postcode: booking.customerDetails?.postcode });
  const inviterBookings = await Booking.find({ customer: referral.referrer }).select("customerDetails").limit(50).lean();
  const same = inviterBookings.some((b) => {
    const o = fingerprintOf({ phone: b.customerDetails?.phone, address: b.customerDetails?.address, postcode: b.customerDetails?.postcode });
    return (fp.address && fp.address === o.address) || (fp.phone && fp.phone === o.phone);
  });
  if (same) {
    await openReview(referral, "same_address", "The friend's booking uses the same address or phone as the inviter's bookings.", {
      kind: "self_referral",
      customer: booking.customer,
      booking: booking._id,
    });
  }
};

/** Referral points right now: a running referral campaign overrides the standard values */
const referralPoints = async (now = new Date()) => {
  const campaign = await RewardCampaign.findOne({ status: "active", type: "referral", startAt: { $lte: now }, endAt: { $gt: now } })
    .sort({ startAt: -1 })
    .lean();
  const usable = campaign && (!campaign.maxUses || campaign.uses < campaign.maxUses) ? campaign : null;
  return {
    referrer: usable?.referrerPoints ?? REWARDS.referrerPoints,
    friend: usable?.friendPoints ?? REWARDS.friendPoints,
    campaign: usable,
  };
};

/**
 * The friend's cleaning earned AVAILABLE points (paid + completed, cash
 * verified) → qualify the referral and credit both sides exactly once.
 * Safe to call repeatedly. Returns the referral or null.
 */
export const qualifyReferral = async ({ customer, booking }) => {
  if (!REWARDS.enabled || !REWARDS.referralsEnabled) return null;
  const referral = await Referral.findOne({ referred: customer, status: { $in: ["registered", "verified", "booked", "completed"] } }).lean();
  if (!referral) return null;
  const friend = await User.findById(customer).select("emailVerified role isActive").lean();
  if (!friend?.emailVerified || friend.role !== "consumer" || friend.isActive === false) return null;

  // Step "completed" (also while on review)
  await Referral.updateOne(
    { _id: referral._id, status: { $in: ["registered", "verified", "booked"] } },
    { $set: { status: "completed", completedAt: new Date(), qualifyingBooking: booking._id }, $push: { history: history("completed", booking.reference) } }
  );
  if (["open", "rejected"].includes(referral.review?.status)) return null; // admin decides first
  const referrerAccount = await RewardAccount.findOne({ customer: referral.referrer }).lean();
  if (referrerAccount?.status === "suspended") return null; // waits for the account to be restored

  const pts = await referralPoints();
  const rewardedCount = await Referral.countDocuments({ referrer: referral.referrer, status: "rewarded" });
  const limitReached = REWARDS.maxReferralsPerCustomer > 0 && rewardedCount >= REWARDS.maxReferralsPerCustomer;

  // Claim once (status → rewarded), then credit with idempotency keys
  const claimed = await Referral.findOneAndUpdate(
    { _id: referral._id, status: "completed", "review.status": { $nin: ["open", "rejected"] } },
    {
      $set: {
        status: "rewarded",
        rewardedAt: new Date(),
        qualifyingBooking: referral.qualifyingBooking ?? booking._id,
        referrerRewardPoints: limitReached ? 0 : pts.referrer,
        friendRewardPoints: pts.friend,
        campaign: pts.campaign?._id ?? null,
      },
      $push: { history: history("rewarded", limitReached ? "Inviter limit reached – friend bonus only" : "") },
    },
    { returnDocument: "after" }
  );
  if (!claimed) return null;
  const common = { status: "available", referral: claimed._id, booking: booking._id, bookingRef: booking.reference ?? "", campaign: pts.campaign?._id ?? null };
  const out = {};
  if (!limitReached && pts.referrer > 0) {
    out.referrer = (await creditPoints({ ...common, customer: claimed.referrer, type: "referral_referrer", points: pts.referrer, description: "Friend's first cleaning", idempotencyKey: `referral:${claimed._id}:referrer` })).tx;
  }
  if (pts.friend > 0) {
    out.friend = (await creditPoints({ ...common, customer: claimed.referred, type: "referral_friend", points: pts.friend, description: "Welcome bonus from your invitation", idempotencyKey: `referral:${claimed._id}:friend` })).tx;
  }
  if (pts.campaign) await RewardCampaign.updateOne({ _id: pts.campaign._id }, { $inc: { uses: 1, issuedPoints: (out.referrer?.points ?? 0) + (out.friend?.points ?? 0) } });
  await Referral.updateOne({ _id: claimed._id }, { $set: { referrerTx: out.referrer?._id ?? null, friendTx: out.friend?._id ?? null } });
  return { referral: await Referral.findById(claimed._id).lean(), ...out };
};

/** Take referral rewards back (qualifying cleaning fully refunded, or admin rejection). Idempotent. */
export const reverseReferralRewards = async (referral, { reason, actor = null } = {}) => {
  const txs = await RewardTransaction.find({ referral: referral._id, type: { $in: ["referral_referrer", "referral_friend"] } }).lean();
  const reversed = [];
  for (const tx of txs) {
    const rev = await reverseCredit({ original: tx, points: tx.points, reason, actor, description: "Referral reward taken back", idempotencyKey: `reverse:${tx._id}:referral` });
    if (rev) {
      reversed.push(rev);
      if (rev.shortfallPoints > 0) {
        await raiseFlag({ kind: "refund_after_reward", customer: tx.customer, referral: referral._id, transaction: rev._id, details: `${rev.shortfallPoints} referral points were already used.`, dedupeKey: `refund_after_reward:${rev._id}` });
      }
    }
  }
  return reversed;
};

/** Qualifying booking fully refunded → referral no longer valid */
export const onQualifyingBookingRefunded = async (booking, eligibleCents) => {
  if (eligibleCents > 0) return; // partial refund keeps the referral
  const referral = await Referral.findOne({ qualifyingBooking: booking._id, status: { $in: ["completed", "rewarded"] } }).lean();
  if (!referral) return;
  await reverseReferralRewards(referral, { reason: "Qualifying cleaning refunded" });
  await Referral.updateOne(
    { _id: referral._id },
    { $set: { status: "rejected", rejectionReason: "qualifying_booking_refunded" }, $push: { history: history("rejected", "Qualifying cleaning refunded") } }
  );
};
