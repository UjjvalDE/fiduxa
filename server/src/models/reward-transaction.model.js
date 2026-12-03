import mongoose from "mongoose";
import { testDataPlugin } from "./plugins/test-data.plugin.js";

// Fiduxa Rewards ledger. Entries are never edited in meaning – corrections are
// new entries (reverse / adjust). Signed points: + credit, − debit.
// Earning entries (earn, referral_*, adjust_credit, restore) are "lots": they
// carry remainingPoints + expiresAt; redemptions take from the oldest lots.
export const REWARD_TX_TYPES = [
  "earn", // cleaning completed and paid
  "referral_referrer", // friend's first cleaning done → inviter
  "referral_friend", // friend's own bonus
  "campaign_bonus", // bonus points of a campaign
  "redeem", // points used at checkout (captured)
  "restore", // redeemed points returned (booking cancelled/refunded)
  "reverse", // earned points taken back (refund/cancellation/admin)
  "expire", // validity over
  "adjust_credit", // admin, with reason
  "adjust_debit", // admin, with reason
];
export const REWARD_LOT_TYPES = ["earn", "referral_referrer", "referral_friend", "campaign_bonus", "restore", "adjust_credit"];

const rewardTransactionSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: REWARD_TX_TYPES, required: true },
    points: { type: Number, required: true }, // signed
    // pending (earned, waiting for e.g. cash verification) | available | void (pending entry cancelled)
    // debits are always "posted"
    status: { type: String, enum: ["pending", "available", "posted", "void"], required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    bookingRef: { type: String, default: "" },
    referral: { type: mongoose.Schema.Types.ObjectId, ref: "Referral", default: null },
    campaign: { type: mongoose.Schema.Types.ObjectId, ref: "RewardCampaign", default: null },
    reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: "RewardTransaction", default: null },
    // Why a credit is still pending: "cash" (cash not verified yet), "suspended"
    // (rewards suspended), "review" (referral under review)
    holdReason: { type: String, enum: ["cash", "suspended", "review", null], default: null },
    // Lots only
    remainingPoints: { type: Number, default: null },
    availableAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    // Earning basis (what the points were calculated from – frozen at issue time)
    basis: {
      eligibleCents: Number,
      pointsPerEuro: Number,
      pointValueCents: Number,
      campaignMultiplier: Number,
      validityMonths: Number, // frozen validity (pending points keep it when they become available)
      backfill: Boolean, // start bonus for a cleaning from before the programme
    },
    // Debits: which lots were used [{ lot, points }]
    allocations: { type: [{ lot: { type: mongoose.Schema.Types.ObjectId, ref: "RewardTransaction" }, points: Number, _id: false }], default: undefined },
    // Points that could not be taken back because they were already spent
    shortfallPoints: { type: Number, default: 0 },
    description: { type: String, trim: true, maxlength: 300, default: "" },
    reason: { type: String, trim: true, maxlength: 1000, default: "" }, // admin reason
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, // null = system
    idempotencyKey: { type: String, required: true },
    // Customer e-mail about this entry (claimed atomically → never twice)
    notifiedAt: { type: Date, default: null },
    remindersSent: { type: [Number], default: undefined }, // expiry reminder days already sent
  },
  { timestamps: true }
);

rewardTransactionSchema.index({ idempotencyKey: 1 }, { unique: true });
rewardTransactionSchema.index({ customer: 1, createdAt: -1 });
rewardTransactionSchema.index({ booking: 1, type: 1 });
rewardTransactionSchema.index({ referral: 1 });
// Open lots by expiry (FIFO use + expiry job)
rewardTransactionSchema.index({ customer: 1, status: 1, expiresAt: 1 }, { partialFilterExpression: { remainingPoints: { $gt: 0 } } });
rewardTransactionSchema.index({ status: 1, expiresAt: 1 }, { partialFilterExpression: { remainingPoints: { $gt: 0 } } });
rewardTransactionSchema.index({ type: 1, createdAt: -1 });
rewardTransactionSchema.plugin(testDataPlugin);

const RewardTransaction = mongoose.model("RewardTransaction", rewardTransactionSchema);
export default RewardTransaction;
