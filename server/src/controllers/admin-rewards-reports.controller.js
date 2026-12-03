// Fiduxa Rewards – admin overview, charts and reports. Every number is a live
// database query; nominal point value (points × current value) is reported
// separately from the discounts customers actually received.
import Booking from "../models/booking.model.js";
import Payment from "../models/payment.model.js";
import Referral from "../models/referral.model.js";
import RewardAccount from "../models/reward-account.model.js";
import RewardCampaign from "../models/reward-campaign.model.js";
import RewardReservation from "../models/reward-reservation.model.js";
import RewardTransaction from "../models/reward-transaction.model.js";
import { REWARDS } from "../config/pricing.js";
import { recordAudit } from "../services/audit.service.js";
import { sendCsv } from "./admin-rewards.controller.js";

const TZ = "Europe/Berlin";
const CREDIT_TYPES = ["earn", "referral_referrer", "referral_friend", "campaign_bonus", "adjust_credit"];

/** from/to (YYYY-MM-DD, inclusive); default: last 30 days */
const range = (q) => {
  const to = q.to && !Number.isNaN(Date.parse(q.to)) ? new Date(new Date(q.to).getTime() + 86399999) : new Date();
  const from = q.from && !Number.isNaN(Date.parse(q.from)) ? new Date(q.from) : new Date(to.getTime() - 30 * 86400000);
  return { from, to };
};

const sumBy = async (Model, match, field) => {
  const [row] = await Model.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: field } } }]);
  return row?.n ?? 0;
};

/** Payments for cleanings of referred customers made AFTER they were referred (net of refunds) */
const referredRevenue = async (from, to, unit = null) => {
  const referrals = await Referral.find({ status: { $ne: "rejected" } }).select("referred registeredAt").lean();
  if (!referrals.length) return unit ? [] : 0;
  const since = new Map(referrals.map((r) => [String(r.referred), r.registeredAt]));
  const payments = await Payment.find({
    purpose: "booking",
    customer: { $in: referrals.map((r) => r.referred) },
    status: { $in: ["paid", "partially_refunded", "refunded"] },
    paidAt: { $gte: from, $lte: to },
  })
    .select("customer paidAt amountCents refundedCents")
    .lean();
  const counted = payments.filter((p) => p.paidAt >= since.get(String(p.customer)));
  const net = (p) => Math.max(0, (p.amountCents ?? 0) - (p.refundedCents ?? 0));
  if (!unit) return counted.reduce((n, p) => n + net(p), 0);
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  const buckets = new Map();
  for (const p of counted) {
    const day = fmt.format(p.paidAt); // YYYY-MM-DD
    const key = unit === "%Y-%m" ? day.slice(0, 7) : day;
    buckets.set(key, (buckets.get(key) ?? 0) + net(p));
  }
  return [...buckets].map(([_id, n]) => ({ _id, n }));
};

const series = async (from, to, unit) => {
  const fmt = (field) => ({ $dateToString: { format: unit, date: field, timezone: TZ } });
  const [tx, regs, wins, discounts, revenue] = await Promise.all([
    RewardTransaction.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      {
        $group: {
          _id: fmt("$createdAt"),
          issued: { $sum: { $cond: [{ $in: ["$type", CREDIT_TYPES] }, "$points", 0] } },
          redeemed: { $sum: { $cond: [{ $in: ["$type", ["redeem", "restore"]] }, { $multiply: ["$points", -1] }, 0] } },
          expired: { $sum: { $cond: [{ $eq: ["$type", "expire"] }, { $multiply: ["$points", -1] }, 0] } },
          referralPoints: { $sum: { $cond: [{ $in: ["$type", ["referral_referrer", "referral_friend"]] }, "$points", 0] } },
          eligibleCents: { $sum: { $cond: [{ $eq: ["$type", "earn"] }, { $ifNull: ["$basis.eligibleCents", 0] }, 0] } },
        },
      },
    ]),
    Referral.aggregate([{ $match: { createdAt: { $gte: from, $lte: to } } }, { $group: { _id: fmt("$createdAt"), n: { $sum: 1 } } }]),
    Referral.aggregate([{ $match: { status: "rewarded", rewardedAt: { $gte: from, $lte: to } } }, { $group: { _id: fmt("$rewardedAt"), n: { $sum: 1 } } }]),
    RewardReservation.aggregate([
      { $match: { status: "captured", capturedAt: { $gte: from, $lte: to } } },
      { $group: { _id: fmt("$capturedAt"), cents: { $sum: { $cond: [{ $gt: ["$restoredPoints", 0] }, 0, "$discountCents"] } } } },
    ]),
    referredRevenue(from, to, unit),
  ]);
  const keys = new Set([...tx, ...regs, ...wins, ...discounts, ...revenue].map((r) => r._id));
  const by = (rows) => new Map(rows.map((r) => [r._id, r]));
  const T = by(tx), R = by(regs), W = by(wins), D = by(discounts), V = by(revenue);
  return [...keys].sort().map((k) => {
    const registrations = R.get(k)?.n ?? 0;
    const successful = W.get(k)?.n ?? 0;
    return {
      period: k,
      pointsIssued: T.get(k)?.issued ?? 0,
      pointsRedeemed: T.get(k)?.redeemed ?? 0,
      pointsExpired: T.get(k)?.expired ?? 0,
      referralPoints: T.get(k)?.referralPoints ?? 0,
      eligibleRevenueCents: T.get(k)?.eligibleCents ?? 0,
      referralRegistrations: registrations,
      successfulReferrals: successful,
      discountsGivenCents: D.get(k)?.cents ?? 0,
      referralRevenueCents: V.get(k)?.n ?? 0,
    };
  });
};

// GET /admin/rewards/overview?from=&to=
export const getRewardsOverview = async (req, res, next) => {
  try {
    const { from, to } = range(req.query);
    const inRange = { createdAt: { $gte: from, $lte: to } };
    const [balances] = await RewardAccount.aggregate([
      { $group: { _id: null, members: { $sum: 1 }, available: { $sum: "$availablePoints" }, pending: { $sum: "$pendingPoints" }, reserved: { $sum: "$reservedPoints" } } },
    ]);
    const [earners, issued, redeemed, expired, reversed, refTotal, refSuccess, refPending, refRejected, refReview, discountsCents, revenueCents] = await Promise.all([
      RewardTransaction.distinct("customer", { type: "earn" }).then((x) => x.length),
      sumBy(RewardTransaction, { ...inRange, type: { $in: CREDIT_TYPES } }, "$points"),
      sumBy(RewardTransaction, { ...inRange, type: { $in: ["redeem", "restore"] } }, { $multiply: ["$points", -1] }),
      sumBy(RewardTransaction, { ...inRange, type: "expire" }, { $multiply: ["$points", -1] }),
      sumBy(RewardTransaction, { ...inRange, type: "reverse" }, { $multiply: ["$points", -1] }),
      Referral.countDocuments(inRange),
      Referral.countDocuments({ status: "rewarded", rewardedAt: { $gte: from, $lte: to } }),
      Referral.countDocuments({ ...inRange, status: { $nin: ["rewarded", "rejected"] } }),
      Referral.countDocuments({ ...inRange, status: "rejected" }),
      Referral.countDocuments({ "review.status": "open" }),
      sumBy(RewardReservation, { status: "captured", restoredPoints: 0, capturedAt: { $gte: from, $lte: to } }, "$discountCents"),
      referredRevenue(from, to),
    ]);
    const b = balances ?? { members: 0, available: 0, pending: 0, reserved: 0 };
    const value = REWARDS.pointValueCents;
    const unit = to.getTime() - from.getTime() > 120 * 86400000 ? "%Y-%m" : "%Y-%m-%d";
    return res.json({
      success: true,
      range: { from, to },
      program: { enabled: REWARDS.enabled, referralsEnabled: REWARDS.referralsEnabled, redemptionEnabled: REWARDS.redemptionEnabled, pointValueCents: value },
      cards: {
        members: b.members,
        customersEarned: earners,
        pointsIssued: issued,
        pointsAvailable: b.available,
        pointsPending: b.pending,
        pointsReserved: b.reserved,
        pointsRedeemed: redeemed,
        pointsExpired: expired,
        pointsReversed: reversed,
        // What the points still out there would be worth if all were used (current value)
        outstandingLiabilityCents: (b.available + b.pending + b.reserved) * value,
        discountsGivenCents: discountsCents,
        referralsTotal: refTotal,
        referralsSuccessful: refSuccess,
        referralsPending: refPending,
        referralsRejected: refRejected,
        referralsOnReview: refReview,
        referralConversionPct: refTotal ? Math.round((refSuccess / refTotal) * 1000) / 10 : null,
        referralRevenueCents: revenueCents,
      },
      series: await series(from, to, unit),
      unit: unit === "%Y-%m" ? "month" : "day",
    });
  } catch (error) {
    next(error);
  }
};

/** Monthly report rows + campaign performance + repeat booking rate */
const buildReport = async (from, to) => {
  const months = await series(from, to, "%Y-%m");
  const value = REWARDS.pointValueCents;
  const rows = months.map((m) => ({
    ...m,
    nominalIssuedCents: m.pointsIssued * value,
    nominalRedeemedCents: m.pointsRedeemed * value,
    costToEligibleRevenuePct: m.eligibleRevenueCents ? Math.round((m.discountsGivenCents / m.eligibleRevenueCents) * 1000) / 10 : null,
  }));
  const [balances] = await RewardAccount.aggregate([{ $group: { _id: null, available: { $sum: "$availablePoints" }, pending: { $sum: "$pendingPoints" }, reserved: { $sum: "$reservedPoints" } } }]);
  const outstanding = (balances?.available ?? 0) + (balances?.pending ?? 0) + (balances?.reserved ?? 0);

  // Repeat booking rate: customers with ≥ 2 completed cleanings among those with ≥ 1 (in range)
  const repeat = async (customers) => {
    const rows2 = await Booking.aggregate([
      { $match: { status: "completed", "job.completedAt": { $gte: from, $lte: to }, ...(customers && { customer: { $in: customers } }) } },
      { $group: { _id: "$customer", n: { $sum: 1 } } },
      { $group: { _id: null, customers: { $sum: 1 }, repeaters: { $sum: { $cond: [{ $gte: ["$n", 2] }, 1, 0] } } } },
    ]);
    const r = rows2[0];
    return r ? { customers: r.customers, repeatCustomers: r.repeaters, ratePct: Math.round((r.repeaters / r.customers) * 1000) / 10 } : { customers: 0, repeatCustomers: 0, ratePct: null };
  };
  const members = await RewardAccount.distinct("customer", { lifetimeEarnedPoints: { $gt: 0 } });
  const campaigns = await RewardCampaign.find({ startAt: { $lte: to }, endAt: { $gte: from } }).lean();
  const campaignRows = [];
  for (const c of campaigns) {
    const [r] = await RewardTransaction.aggregate([
      { $match: { campaign: c._id, points: { $gt: 0 }, createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, points: { $sum: "$points" }, customers: { $addToSet: "$customer" } } },
    ]);
    campaignRows.push({ id: c._id, name: c.name, type: c.type, status: c.status, pointsIssued: r?.points ?? 0, nominalCents: (r?.points ?? 0) * value, customers: r?.customers?.length ?? 0, budgetPoints: c.budgetPoints, uses: c.uses });
  }
  return {
    months: rows,
    outstanding: { points: outstanding, liabilityCents: outstanding * value },
    repeatBooking: { all: await repeat(null), rewardsMembers: await repeat(members) },
    campaigns: campaignRows,
  };
};

// GET /admin/rewards/reports?from=&to=
export const getRewardsReport = async (req, res, next) => {
  try {
    const { from, to } = range({ from: req.query.from ?? new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10), to: req.query.to });
    return res.json({ success: true, range: { from, to }, pointValueCents: REWARDS.pointValueCents, ...(await buildReport(from, to)) });
  } catch (error) {
    next(error);
  }
};

// GET /admin/rewards/reports/export.csv?from=&to=
export const exportRewardsReport = async (req, res, next) => {
  try {
    const { from, to } = range({ from: req.query.from ?? new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10), to: req.query.to });
    const report = await buildReport(from, to);
    await recordAudit({ actor: req.user._id, action: "rewards.report_exported", entityType: "User", entityId: req.user._id, after: { from, to } });
    const euros = (c) => (c / 100).toFixed(2);
    return sendCsv(
      res,
      `fiduxa-rewards-report-${from.toISOString().slice(0, 10)}-${to.toISOString().slice(0, 10)}.csv`,
      ["Month", "Points issued", "Nominal value issued €", "Points redeemed", "Discounts given €", "Points expired", "Referral points", "Referral registrations", "Successful referrals", "Referral revenue €", "Eligible booking revenue €", "Discounts / eligible revenue %"],
      [
        ...report.months.map((m) => [m.period, m.pointsIssued, euros(m.nominalIssuedCents), m.pointsRedeemed, euros(m.discountsGivenCents), m.pointsExpired, m.referralPoints, m.referralRegistrations, m.successfulReferrals, euros(m.referralRevenueCents), euros(m.eligibleRevenueCents), m.costToEligibleRevenuePct ?? ""]),
        [],
        ["Outstanding points (now)", report.outstanding.points, "Liability € (nominal)", euros(report.outstanding.liabilityCents)],
        ["Repeat booking rate % (all)", report.repeatBooking.all.ratePct ?? "", "Repeat booking rate % (rewards members)", report.repeatBooking.rewardsMembers.ratePct ?? ""],
      ]
    );
  } catch (error) {
    next(error);
  }
};
