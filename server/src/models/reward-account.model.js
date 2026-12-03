import mongoose from "mongoose";
import { testDataPlugin } from "./plugins/test-data.plugin.js";

// Fiduxa Rewards – one account per customer. The balances are a CACHE of the
// ledger (RewardTransaction / RewardReservation), changed only with atomic
// $inc next to a ledger entry; rewards-ledger.service.js recalculate() rebuilds
// them from the ledger if they ever drift.
//   available = sum of remaining points of open earning lots (not reserved)
//   pending   = earned, not usable yet (cash not verified)
//   reserved  = held for a booking that is not paid yet
const rewardAccountSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    availablePoints: { type: Number, default: 0, min: 0 },
    pendingPoints: { type: Number, default: 0, min: 0 },
    reservedPoints: { type: Number, default: 0, min: 0 },
    lifetimeEarnedPoints: { type: Number, default: 0, min: 0 },
    lifetimeRedeemedPoints: { type: Number, default: 0, min: 0 },
    lifetimeExpiredPoints: { type: Number, default: 0, min: 0 },
    lifetimeReversedPoints: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    suspendedReason: { type: String, trim: true, maxlength: 500, default: "" },
    suspendedAt: { type: Date, default: null },
    // Referral code: random, no personal data, never changes
    referralCode: { type: String, default: null },
    lastTransactionAt: { type: Date, default: null },
    notes: {
      type: [
        new mongoose.Schema(
          { text: { type: String, trim: true, maxlength: 1000 }, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, at: { type: Date, default: Date.now } },
          { _id: true }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

rewardAccountSchema.index({ customer: 1 }, { unique: true });
rewardAccountSchema.index({ referralCode: 1 }, { unique: true, partialFilterExpression: { referralCode: { $type: "string" } } });
rewardAccountSchema.index({ availablePoints: -1 });
rewardAccountSchema.plugin(testDataPlugin);

const RewardAccount = mongoose.model("RewardAccount", rewardAccountSchema);
export default RewardAccount;
