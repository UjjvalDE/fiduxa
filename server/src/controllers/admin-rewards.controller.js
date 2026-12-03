// Fiduxa Rewards – admin API (mounted under /api/v1/admin/rewards; the admin
// router already requires an admin session). Every balance-changing action
// needs a reason, goes through the ledger (never edits history) and is
// written to the audit log (actions "rewards.*").
import mongoose from "mongoose";
import { z } from "zod";
import AuditLog from "../models/audit-log.model.js";
import Booking from "../models/booking.model.js";
import Referral, { REFERRAL_STATUSES } from "../models/referral.model.js";
import RewardAccount from "../models/reward-account.model.js";
import RewardCampaign, { CAMPAIGN_TYPES } from "../models/reward-campaign.model.js";
import RewardFlag from "../models/reward-flag.model.js";
import RewardReservation from "../models/reward-reservation.model.js";
import RewardTransaction, { REWARD_LOT_TYPES, REWARD_TX_TYPES } from "../models/reward-transaction.model.js";
import User from "../models/user.model.js";
import { REWARDS } from "../config/pricing.js";
import { escapeRegex, getPagination, httpError } from "../utils/helpers.js";
import { recordAudit } from "../services/audit.service.js";
import { creditPoints, debitPoints, getAccount, makeAvailable, recalculateAccount, reverseCredit } from "../services/rewards-ledger.service.js";
import { afterPointsChanged, pointsToCents } from "../services/rewards.service.js";
import { openReview, qualifyReferral, reverseReferralRewards } from "../services/referral.service.js";
import { raiseFlag } from "../services/rewards-flags.service.js";

const oid = (id, what = "ID") => {
  if (!mongoose.isValidObjectId(id)) throw httpError(400, `Invalid ${what}.`);
  return new mongoose.Types.ObjectId(String(id));
};
const reasonSchema = z.string().trim().min(5, "Please give a reason (at least 5 characters).").max(1000);
const audit = (req, action, entityType, entityId, before, after) => recordAudit({ actor: req.user._id, action: `rewards.${action}`, entityType, entityId, before, after });
const LARGE_ADJUSTMENT = 1000; // points – flagged for a second look

export const csvCell = (v) => {
  if (v == null) return "";
  const s = Array.isArray(v) ? v.join("|") : v instanceof Date ? v.toISOString() : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
export const sendCsv = (res, filename, header, rows) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(`﻿${[header, ...rows].map((r) => r.map(csvCell).join(";")).join("\n")}`);
};

const dateRange = (q) => {
  const from = q.from && !Number.isNaN(Date.parse(q.from)) ? new Date(q.from) : null;
  const to = q.to && !Number.isNaN(Date.parse(q.to)) ? new Date(new Date(q.to).getTime() + 86399999) : null;
  return from || to ? { createdAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {};
};

/** Customers matching a free-text search (name / e-mail / id) */
const customerIdsFor = async (search) => {
  const s = String(search ?? "").trim();
  if (!s) return null;
  if (mongoose.isValidObjectId(s)) return [new mongoose.Types.ObjectId(s)];
  const rx = new RegExp(escapeRegex(s), "i");
  return (await User.find({ role: "consumer", $or: [{ name: rx }, { email: rx }] }).select("_id").limit(500).lean()).map((u) => u._id);
};

const personView = (u) => (u ? { id: u._id, name: u.name, email: u.email, isActive: u.isActive !== false, emailVerified: Boolean(u.emailVerified), createdAt: u.createdAt } : null);

const accountView = (a) => ({
  status: a.status,
  suspendedReason: a.suspendedReason,
  availablePoints: a.availablePoints,
  availableValueCents: pointsToCents(a.availablePoints),
  pendingPoints: a.pendingPoints,
  reservedPoints: a.reservedPoints,
  lifetimeEarnedPoints: a.lifetimeEarnedPoints,
  lifetimeRedeemedPoints: a.lifetimeRedeemedPoints,
  lifetimeExpiredPoints: a.lifetimeExpiredPoints,
  lifetimeReversedPoints: a.lifetimeReversedPoints,
  referralCode: a.referralCode,
  lastTransactionAt: a.lastTransactionAt,
});

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

// GET /admin/rewards/customers?search=&filter=active|suspended|with_points|expiring|high|with_referrals&page=
export const listRewardCustomers = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query, { defaultLimit: 25, maxLimit: 100 });
    const where = {};
    const ids = await customerIdsFor(req.query.search);
    if (ids) where.customer = { $in: ids };
    switch (req.query.filter) {
      case "active": where.status = "active"; break;
      case "suspended": where.status = "suspended"; break;
      case "with_points": where.availablePoints = { $gt: 0 }; break;
      case "high": where.availablePoints = { $gte: Number(req.query.min) || 2000 }; break;
      case "expiring": {
        const soon = await RewardTransaction.distinct("customer", { status: "available", remainingPoints: { $gt: 0 }, expiresAt: { $lte: new Date(Date.now() + 30 * 86400000) } });
        where.customer = ids ? { $in: soon.filter((c) => ids.some((i) => String(i) === String(c))) } : { $in: soon };
        break;
      }
      case "with_referrals": {
        const inviters = await Referral.distinct("referrer", { status: "rewarded" });
        where.customer = ids ? { $in: inviters.filter((c) => ids.some((i) => String(i) === String(c))) } : { $in: inviters };
        break;
      }
      default:
    }
    const sort = req.query.sort === "points" ? { availablePoints: -1 } : { lastTransactionAt: -1, createdAt: -1 };
    const [accounts, total] = await Promise.all([RewardAccount.find(where).sort(sort).skip(skip).limit(limit).lean(), RewardAccount.countDocuments(where)]);
    const users = await User.find({ _id: { $in: accounts.map((a) => a.customer) } }).select("name email isActive emailVerified createdAt").lean();
    const userOf = new Map(users.map((u) => [String(u._id), u]));
    const refCounts = await Referral.aggregate([{ $match: { referrer: { $in: accounts.map((a) => a.customer) }, status: "rewarded" } }, { $group: { _id: "$referrer", n: { $sum: 1 } } }]);
    const refOf = new Map(refCounts.map((r) => [String(r._id), r.n]));
    return res.json({
      success: true,
      customers: accounts.map((a) => ({ customer: personView(userOf.get(String(a.customer))) ?? { id: a.customer }, ...accountView(a), successfulReferrals: refOf.get(String(a.customer)) ?? 0 })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

// GET /admin/rewards/customers/:id
export const getRewardCustomer = async (req, res, next) => {
  try {
    const customer = oid(req.params.id, "customer ID");
    const user = await User.findById(customer).select("name email phone role isActive emailVerified createdAt").lean();
    if (!user || user.role !== "consumer") throw httpError(404, "Customer not found.");
    const account = await getAccount(customer);
    const [lots, reservations, asReferrer, asReferred, flags, auditEntries] = await Promise.all([
      RewardTransaction.find({ customer, type: { $in: REWARD_LOT_TYPES }, status: { $in: ["available", "pending"] }, remainingPoints: { $gt: 0 } }).sort({ expiresAt: 1 }).lean(),
      RewardReservation.find({ customer, status: "reserved" }).populate("booking", "reference status").lean(),
      Referral.find({ referrer: customer }).sort({ createdAt: -1 }).limit(100).populate("referred", "name email").lean(),
      Referral.findOne({ referred: customer }).populate("referrer", "name email").lean(),
      RewardFlag.find({ customer }).sort({ createdAt: -1 }).limit(50).lean(),
      AuditLog.find({ entityId: customer, action: /^rewards\./ }).sort({ createdAt: -1 }).limit(50).populate("actor", "name email").lean(),
    ]);
    return res.json({
      success: true,
      customer: personView(user),
      pointValueCents: REWARDS.pointValueCents,
      account: { ...accountView(account), notes: account.notes ?? [] },
      expirySchedule: lots.map((l) => ({ id: l._id, type: l.type, status: l.status, holdReason: l.holdReason, points: l.remainingPoints, expiresAt: l.expiresAt, bookingRef: l.bookingRef })),
      reservations: reservations.map((r) => ({ id: r._id, points: r.points, discountCents: r.discountCents, booking: r.booking, createdAt: r.createdAt })),
      referrals: asReferrer.map((r) => ({ id: r._id, referred: personView(r.referred), status: r.status, review: r.review, rewardedAt: r.rewardedAt, referrerRewardPoints: r.referrerRewardPoints })),
      referredBy: asReferred ? { id: asReferred._id, referrer: personView(asReferred.referrer), status: asReferred.status } : null,
      flags,
      adminHistory: auditEntries.map((a) => ({ id: a._id, action: a.action, actor: a.actor ? { name: a.actor.name, email: a.actor.email } : null, before: a.before, after: a.after, at: a.createdAt })),
    });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/customers/:id/adjust { points (±), reason, requestId }
export const adjustCustomerPoints = async (req, res, next) => {
  try {
    const customer = oid(req.params.id, "customer ID");
    const data = z.object({ points: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, "Points must not be 0."), reason: reasonSchema, requestId: z.string().trim().min(8).max(80) }).parse(req.body);
    const user = await User.findById(customer).select("role").lean();
    if (user?.role !== "consumer") throw httpError(404, "Customer not found.");
    const key = `admin:${req.user._id}:${data.requestId}`;
    // Same request sent twice (double click / retry) → answer with the first result, no second audit entry
    const existing = await RewardTransaction.findOne({ idempotencyKey: key }).lean();
    if (existing) return res.json({ success: true, transaction: existing, account: accountView(await getAccount(customer)), repeated: true });
    const before = accountView(await getAccount(customer));
    let tx;
    if (data.points > 0) {
      tx = (await creditPoints({ customer, type: "adjust_credit", points: data.points, reason: data.reason, actor: req.user._id, description: "Admin credit", idempotencyKey: key })).tx;
    } else {
      tx = await debitPoints({ customer, points: -data.points, reason: data.reason, actor: req.user._id, idempotencyKey: key });
    }
    const after = accountView(await getAccount(customer));
    await audit(req, data.points > 0 ? "points_credited" : "points_debited", "User", customer, { availablePoints: before.availablePoints }, { availablePoints: after.availablePoints, points: data.points, reason: data.reason, transaction: tx?._id });
    if (Math.abs(data.points) >= LARGE_ADJUSTMENT) {
      await raiseFlag({ kind: "adjustment", customer, transaction: tx?._id, details: `${data.points} points by an admin: ${data.reason}`, dedupeKey: `adjustment:${tx?._id}` });
    }
    return res.json({ success: true, transaction: tx, account: after });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/customers/:id/suspend { reason } · /restore { reason }
export const setCustomerRewardsStatus = (status) => async (req, res, next) => {
  try {
    const customer = oid(req.params.id, "customer ID");
    const { reason } = z.object({ reason: reasonSchema }).parse(req.body);
    const account = await getAccount(customer);
    if (account.status === status) throw httpError(409, status === "suspended" ? "Rewards are already suspended." : "Rewards are already active.");
    await RewardAccount.updateOne(
      { customer },
      status === "suspended" ? { $set: { status, suspendedReason: reason, suspendedAt: new Date() } } : { $set: { status, suspendedReason: "", suspendedAt: null } }
    );
    let released = 0;
    if (status === "active") {
      // Points earned while suspended become usable now
      const held = await RewardTransaction.find({ customer, status: "pending", holdReason: "suspended" }).lean();
      for (const tx of held) if (await makeAvailable(tx._id)) released++;
    }
    await audit(req, status === "suspended" ? "account_suspended" : "account_restored", "User", customer, { status: account.status }, { status, reason, releasedPendingLots: released });
    return res.json({ success: true, account: accountView(await getAccount(customer)) });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/customers/:id/notes { text }
export const addCustomerNote = async (req, res, next) => {
  try {
    const customer = oid(req.params.id, "customer ID");
    const { text } = z.object({ text: z.string().trim().min(2).max(1000) }).parse(req.body);
    await getAccount(customer);
    await RewardAccount.updateOne({ customer }, { $push: { notes: { text, by: req.user._id, at: new Date() } } });
    await audit(req, "note_added", "User", customer, null, { text });
    return res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/customers/:id/recalculate – rebuild cached balances from the ledger
export const recalculateCustomer = async (req, res, next) => {
  try {
    const customer = oid(req.params.id, "customer ID");
    const diff = await recalculateAccount(customer, { fix: true });
    if (Object.keys(diff).length) await audit(req, "balances_recalculated", "User", customer, null, { diff });
    return res.json({ success: true, diff, account: accountView(await getAccount(customer)) });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/transactions/:id/release { reason } – pending points → available
// (e.g. the office confirms the cash of a cash cleaning). Marks the cash as verified.
export const releasePendingTransaction = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "transaction ID");
    const { reason } = z.object({ reason: reasonSchema }).parse(req.body);
    const tx = await RewardTransaction.findById(id).lean();
    if (!tx || tx.status !== "pending") throw httpError(409, "Only pending points can be released.");
    if (tx.holdReason === "suspended") throw httpError(409, "Restore the customer's rewards account instead.");
    if (tx.holdReason === "cash" && tx.booking) {
      await Booking.updateOne({ _id: tx.booking, "payment.cashVerifiedAt": null }, { $set: { "payment.cashVerifiedAt": new Date(), "payment.cashVerifiedBy": req.user._id } });
    }
    await makeAvailable(id);
    const booking = tx.booking ? await Booking.findById(tx.booking).lean() : null;
    await afterPointsChanged({ customer: tx.customer, booking, earnTx: { ...tx, status: "available" }, madeAvailable: true });
    await audit(req, "pending_released", "RewardTransaction", id, { status: "pending", holdReason: tx.holdReason }, { status: "available", reason });
    return res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/transactions/:id/reverse { points?, reason, requestId }
// Correction = reversal (+ optionally a new credit via /adjust) – history stays intact.
export const reverseTransaction = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "transaction ID");
    const data = z.object({ points: z.number().int().min(1).max(1_000_000).optional(), reason: reasonSchema, requestId: z.string().trim().min(8).max(80) }).parse(req.body);
    const tx = await RewardTransaction.findById(id).lean();
    if (!tx || !REWARD_LOT_TYPES.includes(tx.type) || tx.type === "restore") throw httpError(409, "Only credited points can be reversed.");
    const key = `admin-reverse:${id}:${data.requestId}`;
    // Same request again (double click / retry) → the first result, no second audit entry
    const existing = await RewardTransaction.findOne({ idempotencyKey: key }).lean();
    if (existing) return res.json({ success: true, reversal: existing, repeated: true });
    const rev = await reverseCredit({ original: tx, points: data.points ?? tx.points, reason: data.reason, actor: req.user._id, description: "Admin correction", idempotencyKey: key });
    if (!rev) return res.json({ success: true, reversal: await RewardTransaction.findOne({ idempotencyKey: key }).lean(), repeated: true });
    await afterPointsChanged({ customer: tx.customer, reversal: rev });
    await audit(req, "transaction_reversed", "RewardTransaction", id, { points: tx.points }, { reversed: -rev.points, shortfall: rev.shortfallPoints, reason: data.reason, reversal: rev._id });
    return res.json({ success: true, reversal: rev });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Transactions (ledger)
// ---------------------------------------------------------------------------

const txWhere = async (q) => {
  const where = { ...dateRange(q) };
  if (REWARD_TX_TYPES.includes(q.type)) where.type = q.type;
  if (q.group === "earned") where.type = { $in: ["earn", "referral_referrer", "referral_friend", "campaign_bonus"] };
  if (q.group === "redeemed") where.type = { $in: ["redeem", "restore"] };
  if (q.group === "admin") where.type = { $in: ["adjust_credit", "adjust_debit"] };
  if (q.group === "reversed") where.type = "reverse";
  if (q.group === "expired") where.type = "expire";
  if (["pending", "available", "posted"].includes(q.status)) where.status = q.status;
  const s = String(q.search ?? "").trim();
  if (s) {
    if (mongoose.isValidObjectId(s)) {
      const id = new mongoose.Types.ObjectId(s);
      where.$or = [{ _id: id }, { customer: id }, { booking: id }, { referral: id }];
    } else if (/^[A-Z]{2,4}-/i.test(s)) {
      where.bookingRef = new RegExp(`^${escapeRegex(s)}`, "i");
    } else {
      const ids = await customerIdsFor(s);
      where.customer = { $in: ids ?? [] };
    }
  }
  return where;
};

const txAdminView = (t, userOf) => ({
  id: t._id,
  customer: personView(userOf?.get(String(t.customer))) ?? { id: t.customer },
  type: t.type,
  points: t.points,
  status: t.status,
  holdReason: t.holdReason,
  booking: t.booking,
  bookingRef: t.bookingRef,
  referral: t.referral,
  campaign: t.campaign,
  reversalOf: t.reversalOf,
  remainingPoints: t.remainingPoints,
  shortfallPoints: t.shortfallPoints,
  expiresAt: t.expiresAt,
  description: t.description,
  reason: t.reason,
  idempotencyKey: t.idempotencyKey,
  createdAt: t.createdAt,
});

// GET /admin/rewards/transactions
export const listRewardTransactions = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query, { defaultLimit: 50, maxLimit: 200 });
    const where = await txWhere(req.query);
    const [items, total] = await Promise.all([RewardTransaction.find(where).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), RewardTransaction.countDocuments(where)]);
    const users = await User.find({ _id: { $in: items.map((t) => t.customer) } }).select("name email").lean();
    const userOf = new Map(users.map((u) => [String(u._id), u]));
    return res.json({ success: true, transactions: items.map((t) => txAdminView(t, userOf)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    next(error);
  }
};

// GET /admin/rewards/transactions/export.csv (customer id + name only – no e-mail/phone)
export const exportRewardTransactions = async (req, res, next) => {
  try {
    const where = await txWhere(req.query);
    const items = await RewardTransaction.find(where).sort({ createdAt: -1 }).limit(50000).lean();
    const users = await User.find({ _id: { $in: [...new Set(items.map((t) => String(t.customer)))] } }).select("name").lean();
    const nameOf = new Map(users.map((u) => [String(u._id), u.name]));
    await audit(req, "transactions_exported", "User", req.user._id, null, { rows: items.length, filters: req.query });
    return sendCsv(
      res,
      `fiduxa-rewards-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Transaction", "Date", "Customer ID", "Customer", "Type", "Points", "Status", "Booking", "Referral", "Expires", "Reversal of", "Shortfall", "Description"],
      items.map((t) => [t._id, t.createdAt, t.customer, nameOf.get(String(t.customer)) ?? "", t.type, t.points, t.status, t.bookingRef, t.referral, t.expiresAt, t.reversalOf, t.shortfallPoints, t.description])
    );
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Referrals
// ---------------------------------------------------------------------------

const referralWhere = async (q) => {
  const where = { ...dateRange(q) };
  if (REFERRAL_STATUSES.includes(q.status)) where.status = q.status;
  if (q.status === "suspicious") where["review.status"] = "open";
  const s = String(q.search ?? "").trim();
  if (s) {
    if (/^[A-HJ-NP-Z2-9]{8}$/i.test(s)) where.code = s.toUpperCase();
    else if (mongoose.isValidObjectId(s)) where.$or = [{ _id: new mongoose.Types.ObjectId(s) }, { referrer: new mongoose.Types.ObjectId(s) }, { referred: new mongoose.Types.ObjectId(s) }];
    else {
      const ids = (await customerIdsFor(s)) ?? [];
      where.$or = [{ referrer: { $in: ids } }, { referred: { $in: ids } }];
    }
  }
  return where;
};

const referralView = (r) => ({
  id: r._id,
  code: r.code,
  source: r.source,
  referrer: personView(r.referrer),
  referred: personView(r.referred),
  status: r.status,
  review: r.review,
  rejectionReason: r.rejectionReason,
  registeredAt: r.registeredAt,
  verifiedAt: r.verifiedAt,
  bookedAt: r.bookedAt,
  completedAt: r.completedAt,
  rewardedAt: r.rewardedAt,
  qualifyingBooking: r.qualifyingBooking ? { id: r.qualifyingBooking._id ?? r.qualifyingBooking, reference: r.qualifyingBooking.reference, status: r.qualifyingBooking.status, paymentStatus: r.qualifyingBooking.payment?.status } : null,
  referrerRewardPoints: r.referrerRewardPoints,
  friendRewardPoints: r.friendRewardPoints,
});

// GET /admin/rewards/referrals
export const listReferrals = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query, { defaultLimit: 25, maxLimit: 100 });
    const where = await referralWhere(req.query);
    const [items, total] = await Promise.all([
      Referral.find(where).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("referrer referred", "name email emailVerified createdAt isActive").populate("qualifyingBooking", "reference status payment.status").lean(),
      Referral.countDocuments(where),
    ]);
    return res.json({ success: true, referrals: items.map(referralView), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    next(error);
  }
};

// GET /admin/rewards/referrals/:id
export const getReferral = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "referral ID");
    const r = await Referral.findById(id).populate("referrer referred", "name email emailVerified createdAt isActive").populate("qualifyingBooking", "reference status payment.status").populate("history.by", "name").lean();
    if (!r) throw httpError(404, "Referral not found.");
    const [txs, flags, firstBooking] = await Promise.all([
      RewardTransaction.find({ referral: id }).sort({ createdAt: 1 }).lean(),
      RewardFlag.find({ referral: id }).lean(),
      Booking.findOne({ customer: r.referred._id ?? r.referred }).sort({ createdAt: 1 }).select("reference status payment.status createdAt").lean(),
    ]);
    // Why it is (not yet) rewarded – the exact blocking condition
    const blockers = [];
    if (!r.referred?.emailVerified) blockers.push("email_not_verified");
    if (r.review?.status === "open") blockers.push("on_review");
    if (r.review?.status === "rejected") blockers.push("review_rejected");
    if (!firstBooking) blockers.push("no_booking");
    else if (!["completed"].includes(firstBooking.status) && r.status !== "rewarded") blockers.push("cleaning_not_completed");
    if (r.status === "rejected") blockers.push(r.rejectionReason || "rejected");
    return res.json({ success: true, referral: { ...referralView(r), history: r.history, notified: r.notified }, transactions: txs.map((t) => txAdminView(t)), flags, firstBooking, blockers });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/referrals/:id/review { reason } – mark for review (rewards wait)
export const markReferralForReview = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "referral ID");
    const { reason } = z.object({ reason: reasonSchema }).parse(req.body);
    const r = await Referral.findById(id).lean();
    if (!r) throw httpError(404, "Referral not found.");
    await openReview(r, "admin", reason);
    await Referral.updateOne({ _id: id }, { $set: { "review.note": reason, "review.by": req.user._id, "review.at": new Date() } });
    await audit(req, "referral_review_opened", "Referral", id, { review: r.review?.status }, { review: "open", reason });
    return res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/referrals/:id/approve { reason } – review cleared; normal checks still apply
export const approveReferral = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "referral ID");
    const { reason } = z.object({ reason: reasonSchema }).parse(req.body);
    const r = await Referral.findById(id).lean();
    if (!r) throw httpError(404, "Referral not found.");
    if (r.status === "rejected") throw httpError(409, "Rejected referrals cannot be approved.");
    await Referral.updateOne({ _id: id }, { $set: { "review.status": "cleared", "review.note": reason, "review.by": req.user._id, "review.at": new Date() }, $push: { history: { status: "review_cleared", at: new Date(), note: reason, by: req.user._id } } });
    const result = await recheck(r);
    await audit(req, "referral_approved", "Referral", id, { review: r.review?.status, status: r.status }, { review: "cleared", reason, rewarded: Boolean(result) });
    return res.json({ success: true, rewarded: Boolean(result), referral: await Referral.findById(id).lean() });
  } catch (error) {
    next(error);
  }
};

/** Re-run the qualification with the authoritative booking state (mandatory checks are NOT bypassed) */
const recheck = async (r) => {
  const booking = await Booking.findOne({ customer: r.referred, status: "completed", "payment.status": { $in: ["paid", "partially_refunded"] } }).sort({ "job.completedAt": 1 }).lean();
  if (!booking) return null;
  const earn = await RewardTransaction.findOne({ idempotencyKey: `earn:${booking._id}`, status: "available" }).lean();
  if (!earn) return null; // e.g. cash not verified yet
  const result = await qualifyReferral({ customer: r.referred, booking });
  if (result) await afterPointsChanged({ customer: r.referred, booking, referralResult: result });
  return result;
};

// POST /admin/rewards/referrals/:id/recheck
export const recheckReferral = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "referral ID");
    const r = await Referral.findById(id).lean();
    if (!r) throw httpError(404, "Referral not found.");
    const result = await recheck(r);
    await audit(req, "referral_rechecked", "Referral", id, { status: r.status }, { rewarded: Boolean(result) });
    return res.json({ success: true, rewarded: Boolean(result), referral: await Referral.findById(id).lean() });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/referrals/:id/reject { reason } – rewards already issued are reversed
export const rejectReferral = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "referral ID");
    const { reason } = z.object({ reason: reasonSchema }).parse(req.body);
    const r = await Referral.findById(id).lean();
    if (!r) throw httpError(404, "Referral not found.");
    if (r.status === "rejected") throw httpError(409, "Referral already rejected.");
    const reversed = r.status === "rewarded" ? await reverseReferralRewards(r, { reason, actor: req.user._id }) : [];
    for (const rev of reversed) await afterPointsChanged({ customer: rev.customer, reversal: rev });
    await Referral.updateOne({ _id: id }, { $set: { status: "rejected", rejectionReason: "rejected_by_admin", "review.status": "rejected", "review.note": reason, "review.by": req.user._id, "review.at": new Date() }, $push: { history: { status: "rejected", at: new Date(), note: reason, by: req.user._id } } });
    await audit(req, "referral_rejected", "Referral", id, { status: r.status }, { status: "rejected", reason, reversedPoints: reversed.reduce((n, x) => n - x.points, 0) });
    return res.json({ success: true, reversed: reversed.length });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/referrals/:id/notes { text }
export const addReferralNote = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "referral ID");
    const { text } = z.object({ text: z.string().trim().min(2).max(1000) }).parse(req.body);
    const updated = await Referral.updateOne({ _id: id }, { $push: { history: { status: "note", at: new Date(), note: text, by: req.user._id } } });
    if (!updated.matchedCount) throw httpError(404, "Referral not found.");
    await audit(req, "referral_note_added", "Referral", id, null, { text });
    return res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

const localized = z.object({ de: z.string().trim().max(300).default(""), en: z.string().trim().max(300).default(""), pl: z.string().trim().max(300).default("") });
const campaignSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    internalDescription: z.string().trim().max(1000).default(""),
    publicDescription: localized.default({}),
    type: z.enum(CAMPAIGN_TYPES),
    pointsMultiplier: z.number().min(1).max(10).default(1),
    bonusPoints: z.number().int().min(0).max(100000).default(0),
    referrerPoints: z.number().int().min(0).max(100000).nullable().default(null),
    friendPoints: z.number().int().min(0).max(100000).nullable().default(null),
    eligibleServices: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    minBookingCents: z.number().int().min(0).max(1_000_000).default(0),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    budgetPoints: z.number().int().min(0).max(100_000_000).default(0),
    maxPerCustomerPoints: z.number().int().min(0).max(1_000_000).default(0),
    maxUses: z.number().int().min(0).max(10_000_000).default(0),
    stackable: z.boolean().default(false),
  })
  .refine((c) => c.endAt > c.startAt, { message: "The end must be after the start.", path: ["endAt"] })
  .refine((c) => c.type !== "multiplier" || c.pointsMultiplier > 1, { message: "A multiplier campaign needs a multiplier above 1.", path: ["pointsMultiplier"] })
  .refine((c) => c.type !== "bonus" || c.bonusPoints > 0, { message: "A bonus campaign needs bonus points.", path: ["bonusPoints"] })
  .refine((c) => c.type !== "referral" || c.referrerPoints != null || c.friendPoints != null, { message: "A referral campaign needs referrer or friend points.", path: ["referrerPoints"] });

/** Another running/planned campaign of the same type overlapping in time (no stacking unless both allow it) */
const conflicting = async (c, excludeId = null) =>
  RewardCampaign.findOne({
    _id: { $ne: excludeId },
    type: c.type,
    status: { $in: ["active", "paused", "draft"] },
    startAt: { $lt: c.endAt },
    endAt: { $gt: c.startAt },
    ...(c.stackable ? { stackable: false } : {}),
  }).lean();

// GET /admin/rewards/campaigns
export const listCampaigns = async (req, res, next) => {
  try {
    const campaigns = await RewardCampaign.find({}).sort({ startAt: -1 }).limit(200).lean();
    return res.json({ success: true, campaigns });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/campaigns
export const createCampaign = async (req, res, next) => {
  try {
    const data = campaignSchema.parse(req.body);
    const clash = await conflicting(data);
    const campaign = await RewardCampaign.create({ ...data, status: "draft", createdBy: req.user._id, updatedBy: req.user._id });
    await audit(req, "campaign_created", "RewardCampaign", campaign._id, null, data);
    return res.status(201).json({ success: true, campaign, warning: clash ? { code: "OVERLAP", campaign: clash.name } : null });
  } catch (error) {
    next(error);
  }
};

// PATCH /admin/rewards/campaigns/:id – prospective only (issued points never change)
export const updateCampaign = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "campaign ID");
    const before = await RewardCampaign.findById(id).lean();
    if (!before) throw httpError(404, "Campaign not found.");
    if (before.status === "ended") throw httpError(409, "Ended campaigns cannot be changed.");
    const data = campaignSchema.parse({ ...before, ...req.body, publicDescription: { ...before.publicDescription, ...(req.body?.publicDescription ?? {}) } });
    if (before.issuedPoints > 0 && data.type !== before.type) throw httpError(409, "The type of a campaign that already issued points cannot change.");
    const clash = await conflicting(data, id);
    const updated = await RewardCampaign.findByIdAndUpdate(id, { $set: { ...data, updatedBy: req.user._id } }, { returnDocument: "after" });
    await audit(req, "campaign_updated", "RewardCampaign", id, before, data);
    return res.json({ success: true, campaign: updated, warning: clash ? { code: "OVERLAP", campaign: clash.name } : null });
  } catch (error) {
    next(error);
  }
};

// POST /admin/rewards/campaigns/:id/status { status: active|paused|ended }
export const setCampaignStatus = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "campaign ID");
    const { status } = z.object({ status: z.enum(["active", "paused", "ended"]) }).parse(req.body);
    const c = await RewardCampaign.findById(id).lean();
    if (!c) throw httpError(404, "Campaign not found.");
    if (c.status === "ended") throw httpError(409, "Ended campaigns cannot be restarted.");
    if (status === "active") {
      const clash = await conflicting(c, id);
      if (clash && clash.status === "active") throw Object.assign(httpError(409, `"${clash.name}" is already running for the same period – pause it first or make both stackable.`), { code: "CAMPAIGN_CONFLICT" });
    }
    await RewardCampaign.updateOne({ _id: id }, { $set: { status, updatedBy: req.user._id } });
    await audit(req, `campaign_${status}`, "RewardCampaign", id, { status: c.status }, { status });
    return res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

// GET /admin/rewards/campaigns/:id/results
export const campaignResults = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "campaign ID");
    const c = await RewardCampaign.findById(id).lean();
    if (!c) throw httpError(404, "Campaign not found.");
    const [rows] = await RewardTransaction.aggregate([
      { $match: { campaign: id, points: { $gt: 0 } } },
      { $group: { _id: null, points: { $sum: "$points" }, entries: { $sum: 1 }, customers: { $addToSet: "$customer" }, bookings: { $addToSet: "$booking" } } },
    ]);
    const referrals = c.type === "referral" ? await Referral.countDocuments({ campaign: id, status: "rewarded" }) : null;
    return res.json({
      success: true,
      campaign: c,
      results: {
        pointsIssued: rows?.points ?? 0,
        nominalValueCents: pointsToCents(rows?.points ?? 0),
        entries: rows?.entries ?? 0,
        customers: rows?.customers?.length ?? 0,
        bookings: (rows?.bookings ?? []).filter(Boolean).length,
        referrals,
        budgetUsedPct: c.budgetPoints ? Math.round((c.issuedPoints / c.budgetPoints) * 100) : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Fraud & review
// ---------------------------------------------------------------------------

// GET /admin/rewards/flags?status=&kind=&page=
export const listFlags = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query, { defaultLimit: 25, maxLimit: 100 });
    const where = {};
    if (req.query.status) where.status = String(req.query.status);
    else where.status = { $in: ["open", "investigating", "escalated"] };
    if (req.query.kind) where.kind = String(req.query.kind);
    const [items, total] = await Promise.all([
      RewardFlag.find(where).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("customer", "name email").populate("booking", "reference").populate("referral", "code status").populate("notes.by", "name").lean(),
      RewardFlag.countDocuments(where),
    ]);
    return res.json({ success: true, flags: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    next(error);
  }
};

// PATCH /admin/rewards/flags/:id { status, note }
export const updateFlag = async (req, res, next) => {
  try {
    const id = oid(req.params.id, "flag ID");
    const { status, note } = z.object({ status: z.enum(["open", "investigating", "legitimate", "rejected", "escalated"]), note: reasonSchema }).parse(req.body);
    const flag = await RewardFlag.findById(id).lean();
    if (!flag) throw httpError(404, "Flag not found.");
    const closed = ["legitimate", "rejected"].includes(status);
    await RewardFlag.updateOne({ _id: id }, { $set: { status, ...(closed && { resolvedBy: req.user._id, resolvedAt: new Date() }) }, $push: { notes: { text: note, by: req.user._id, at: new Date() } } });
    await audit(req, "flag_updated", "RewardFlag", id, { status: flag.status }, { status, note });
    return res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// Audit log (rewards actions only)
// ---------------------------------------------------------------------------

// GET /admin/rewards/audit?action=&page=
export const listRewardsAudit = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query, { defaultLimit: 50, maxLimit: 200 });
    const where = { action: req.query.action ? `rewards.${String(req.query.action).replace(/^rewards\./, "")}` : /^rewards\./, ...dateRange(req.query) };
    if (req.query.entityId && mongoose.isValidObjectId(req.query.entityId)) where.entityId = new mongoose.Types.ObjectId(String(req.query.entityId));
    const [items, total] = await Promise.all([AuditLog.find(where).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("actor", "name email").lean(), AuditLog.countDocuments(where)]);
    return res.json({
      success: true,
      entries: items.map((a) => ({ id: a._id, action: a.action, actor: a.actor ? { id: a.actor._id, name: a.actor.name, email: a.actor.email } : null, entityType: a.entityType, entityId: a.entityId, before: a.before, after: a.after, at: a.createdAt })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

export const rewardSettingsSnapshot = () => ({ ...REWARDS });
