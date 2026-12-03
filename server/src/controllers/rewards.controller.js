// Fiduxa Rewards – customer API (own data only) + public referral-link endpoints.
import { z } from "zod";
import Referral from "../models/referral.model.js";
import RewardTransaction from "../models/reward-transaction.model.js";
import User from "../models/user.model.js";
import { REWARDS } from "../config/pricing.js";
import { DAY_MS, getPagination, httpError } from "../utils/helpers.js";
import { getAccount } from "../services/rewards-ledger.service.js";
import { pointsToCents } from "../services/rewards.service.js";
import { attachReferral, ensureReferralCode, recordVisit, referralLink } from "../services/referral.service.js";

const requireOn = () => {
  if (!REWARDS.enabled) throw Object.assign(httpError(404, "Fiduxa Rewards is not available yet."), { code: "REWARDS_DISABLED" });
};

/** Programme rules shown to customers (current values – issued points keep theirs) */
export const programRules = () => ({
  enabled: REWARDS.enabled,
  referralsEnabled: Boolean(REWARDS.enabled && REWARDS.referralsEnabled),
  redemptionEnabled: Boolean(REWARDS.enabled && REWARDS.redemptionEnabled),
  pointsPerEuro: REWARDS.pointsPerEuro,
  pointValueCents: REWARDS.pointValueCents,
  minRedeemPoints: REWARDS.minRedeemPoints,
  maxRedeemPct: REWARDS.maxRedeemPct,
  validityMonths: REWARDS.validityMonths,
  referrerPoints: REWARDS.referrerPoints,
  friendPoints: REWARDS.friendPoints,
  attributionDays: REWARDS.attributionDays,
  termsUrl: REWARDS.termsUrl || null,
});

// Customer-facing view of a ledger entry (no internal keys, admin names or notes)
const txView = (t) => ({
  id: t._id,
  type: t.type,
  points: t.points,
  status: t.status,
  holdReason: t.holdReason ?? null,
  bookingRef: t.bookingRef || null,
  booking: t.booking ?? null,
  description: t.description,
  remainingPoints: t.remainingPoints ?? null,
  expiresAt: t.expiresAt ?? null,
  createdAt: t.createdAt,
});

const FILTERS = {
  all: {},
  earned: { points: { $gt: 0 }, type: { $nin: ["restore"] }, status: { $ne: "pending" } },
  redeemed: { type: { $in: ["redeem", "restore"] } },
  pending: { status: "pending" },
  expired: { type: "expire" },
};

// GET /api/v1/rewards/program (public)
export const getProgram = async (req, res) => res.json({ success: true, program: programRules() });

// GET /api/v1/rewards/me
export const getMyRewards = async (req, res, next) => {
  try {
    requireOn();
    const customer = req.user._id;
    const account = await getAccount(customer);
    const now = new Date();
    const in30 = new Date(now.getTime() + 30 * DAY_MS);
    const [expiring, recent] = await Promise.all([
      RewardTransaction.find({ customer, status: "available", remainingPoints: { $gt: 0 }, expiresAt: { $lte: in30 } })
        .sort({ expiresAt: 1 })
        .select("remainingPoints expiresAt type")
        .lean(),
      RewardTransaction.find({ customer }).sort({ createdAt: -1 }).limit(5).lean(),
    ]);
    const referral = REWARDS.referralsEnabled ? await ensureReferralCode(customer) : null;
    return res.json({
      success: true,
      program: programRules(),
      account: {
        status: account.status,
        availablePoints: account.availablePoints,
        availableValueCents: pointsToCents(account.availablePoints),
        pendingPoints: account.pendingPoints,
        reservedPoints: account.reservedPoints,
        lifetimeEarnedPoints: account.lifetimeEarnedPoints,
        lifetimeRedeemedPoints: account.lifetimeRedeemedPoints,
        lifetimeExpiredPoints: account.lifetimeExpiredPoints,
      },
      expiringSoon: {
        points: expiring.reduce((n, l) => n + l.remainingPoints, 0),
        lots: expiring.map((l) => ({ points: l.remainingPoints, expiresAt: l.expiresAt })),
      },
      recent: recent.map(txView),
      referral: referral ? { code: referral, link: referralLink(referral) } : null,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/rewards/me/transactions?filter=&page=
export const getMyTransactions = async (req, res, next) => {
  try {
    requireOn();
    const filter = FILTERS[req.query.filter] ? req.query.filter : "all";
    const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20, maxLimit: 50 });
    const where = { customer: req.user._id, ...FILTERS[filter] };
    const [items, total] = await Promise.all([
      RewardTransaction.find(where).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      RewardTransaction.countDocuments(where),
    ]);
    return res.json({ success: true, transactions: items.map(txView), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    next(error);
  }
};

/** "Maria K." – enough to recognise a friend, nothing more */
const privacyName = (name) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "–";
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
};

// GET /api/v1/rewards/me/referrals
export const getMyReferrals = async (req, res, next) => {
  try {
    requireOn();
    const referrals = await Referral.find({ referrer: req.user._id }).sort({ createdAt: -1 }).limit(200).lean();
    const users = await User.find({ _id: { $in: referrals.map((r) => r.referred) } }).select("name").lean();
    const nameOf = new Map(users.map((u) => [String(u._id), u.name]));
    const steps = ["registered", "verified", "booked", "completed", "rewarded"];
    const list = referrals.map((r) => ({
      id: r._id,
      friend: privacyName(nameOf.get(String(r.referred))),
      registeredAt: r.registeredAt,
      // On review → shown as "in progress" (no accusation in the customer view)
      status: r.status,
      step: r.status === "rejected" ? -1 : steps.indexOf(r.status),
      rewardedAt: r.rewardedAt,
      pointsEarned: r.status === "rewarded" ? r.referrerRewardPoints : 0,
      notEligibleReason: r.status === "rejected" ? r.rejectionReason || "not_eligible" : null,
    }));
    const pointsFromReferrals = list.reduce((n, r) => n + r.pointsEarned, 0);
    return res.json({
      success: true,
      totals: {
        invited: list.length,
        registered: list.filter((r) => r.step >= 0).length,
        successful: list.filter((r) => r.status === "rewarded").length,
        pending: list.filter((r) => r.step >= 0 && r.status !== "rewarded").length,
        points: pointsFromReferrals,
      },
      referrals: list,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/rewards/me/referral-code { code } – "A friend invited me" after sign-up
export const enterReferralCode = async (req, res, next) => {
  try {
    requireOn();
    const { code } = z.object({ code: z.string().trim().min(4).max(20) }).parse(req.body);
    const result = await attachReferral({ user: req.user, code, source: "code_in_account" });
    if (!result.ok) {
      const messages = {
        invalid_code: "This invitation code is not valid.",
        self_referral: "You cannot use your own invitation code.",
        already_referred: "An invitation is already linked to your account.",
        existing_customer: "Invitation codes are for new customers before their first booking.",
        too_late: "Invitation codes can only be added in the first days after registering.",
        disabled: "Invitations are not available at the moment.",
      };
      throw Object.assign(httpError(409, messages[result.reason] ?? "This invitation code cannot be used."), { code: `REFERRAL_${String(result.reason).toUpperCase()}` });
    }
    return res.status(201).json({ success: true, message: "Invitation linked." });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/rewards/ref/visit { code } (public) – referral link opened
export const postReferralVisit = async (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().trim().max(20) }).parse(req.body);
    const visit = await recordVisit(code);
    return res.json({
      success: true,
      valid: visit.valid,
      ...(visit.valid && { visitId: visit.visitId, code: visit.code, friendPoints: REWARDS.friendPoints, attributionDays: REWARDS.attributionDays }),
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/rewards/me/summary – small balance for the header (every page)
export const getMyRewardsSummary = async (req, res, next) => {
  try {
    if (!REWARDS.enabled) return res.json({ success: true, enabled: false });
    const account = await getAccount(req.user._id);
    return res.json({
      success: true,
      enabled: true,
      availablePoints: account.availablePoints,
      availableValueCents: pointsToCents(account.availablePoints),
      pendingPoints: account.pendingPoints,
      minRedeemPoints: REWARDS.minRedeemPoints,
      pointValueCents: REWARDS.pointValueCents,
    });
  } catch (error) {
    next(error);
  }
};
