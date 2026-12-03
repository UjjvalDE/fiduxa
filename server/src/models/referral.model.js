import mongoose from "mongoose";
import { testDataPlugin } from "./plugins/test-data.plugin.js";

// One referral = one invited customer (unique) and their inviter.
//   registered → verified → booked → completed → rewarded
//   any → rejected (not eligible, with reason) · review flag on the side
export const REFERRAL_STATUSES = ["registered", "verified", "booked", "completed", "rewarded", "rejected"];

const referralSchema = new mongoose.Schema(
  {
    referrer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    referred: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    code: { type: String, required: true },
    source: { type: String, enum: ["link", "code_at_signup", "code_in_account"], default: "link" },
    visit: { type: mongoose.Schema.Types.ObjectId, ref: "ReferralVisit", default: null },
    status: { type: String, enum: REFERRAL_STATUSES, default: "registered" },
    // Manual review (suspicious) – rewards wait while "open"
    review: {
      status: { type: String, enum: ["none", "open", "cleared", "rejected"], default: "none" },
      reasons: { type: [String], default: [] },
      note: { type: String, trim: true, maxlength: 1000, default: "" },
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      at: { type: Date, default: null },
    },
    rejectionReason: { type: String, default: "" },
    attributedAt: { type: Date, default: null }, // link click (or registration for codes)
    registeredAt: { type: Date, default: Date.now },
    verifiedAt: { type: Date, default: null },
    bookedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    rewardedAt: { type: Date, default: null },
    qualifyingBooking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    referrerRewardPoints: { type: Number, default: 0 },
    friendRewardPoints: { type: Number, default: 0 },
    referrerTx: { type: mongoose.Schema.Types.ObjectId, ref: "RewardTransaction", default: null },
    friendTx: { type: mongoose.Schema.Types.ObjectId, ref: "RewardTransaction", default: null },
    campaign: { type: mongoose.Schema.Types.ObjectId, ref: "RewardCampaign", default: null },
    // Inviter e-mails already sent for these steps (claimed atomically → never twice)
    notified: { type: [String], default: [] },
    history: {
      type: [new mongoose.Schema({ status: String, at: { type: Date, default: Date.now }, note: String, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" } }, { _id: false })],
      default: [],
    },
  },
  { timestamps: true }
);

referralSchema.index({ referred: 1 }, { unique: true }); // one owner per customer
referralSchema.index({ referrer: 1, createdAt: -1 });
referralSchema.index({ status: 1, createdAt: -1 });
referralSchema.index({ "review.status": 1 });
referralSchema.plugin(testDataPlugin);

const Referral = mongoose.model("Referral", referralSchema);
export default Referral;
