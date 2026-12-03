import mongoose from "mongoose";

// Fiduxa Rewards – suspicious activity for manual review. Flags never block or
// ban anyone by themselves; an admin decides (rewards suspension is separate).
export const FLAG_KINDS = [
  "self_referral", // same identity as the inviter
  "duplicate_identity", // matches another account (email/phone/address)
  "referral_volume", // unusually many registrations for one inviter
  "refund_after_reward", // reward already spent when the booking was refunded
  "payment_failures", // repeated failed payments with points
  "redemption_pattern", // unusual redemptions
  "adjustment", // large admin adjustment
];

const rewardFlagSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: FLAG_KINDS, required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    referral: { type: mongoose.Schema.Types.ObjectId, ref: "Referral", default: null },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    transaction: { type: mongoose.Schema.Types.ObjectId, ref: "RewardTransaction", default: null },
    details: { type: String, trim: true, maxlength: 1000, default: "" },
    status: { type: String, enum: ["open", "investigating", "legitimate", "rejected", "escalated"], default: "open" },
    notes: {
      type: [new mongoose.Schema({ text: String, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, at: { type: Date, default: Date.now } }, { _id: false })],
      default: [],
    },
    dedupeKey: { type: String, required: true }, // same finding is flagged once
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

rewardFlagSchema.index({ dedupeKey: 1 }, { unique: true });
rewardFlagSchema.index({ status: 1, createdAt: -1 });
rewardFlagSchema.index({ customer: 1 });

const RewardFlag = mongoose.model("RewardFlag", rewardFlagSchema);
export default RewardFlag;
