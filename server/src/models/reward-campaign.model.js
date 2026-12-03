import mongoose from "mongoose";
import { testDataPlugin } from "./plugins/test-data.plugin.js";

// Temporary reward campaigns on top of the standard rules (settings "rewards").
//   multiplier  – e.g. double points (pointsMultiplier 2)
//   bonus       – fixed bonus points per qualifying cleaning
//   referral    – different referrer/friend points while running
// Only the best earning campaign applies to a booking unless `stackable`.
export const CAMPAIGN_TYPES = ["multiplier", "bonus", "referral"];

const rewardCampaignSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, required: true, maxlength: 120 },
    internalDescription: { type: String, trim: true, maxlength: 1000, default: "" },
    publicDescription: {
      de: { type: String, trim: true, maxlength: 300, default: "" },
      en: { type: String, trim: true, maxlength: 300, default: "" },
      pl: { type: String, trim: true, maxlength: 300, default: "" },
    },
    type: { type: String, enum: CAMPAIGN_TYPES, required: true },
    pointsMultiplier: { type: Number, min: 1, max: 10, default: 1 },
    bonusPoints: { type: Number, min: 0, max: 100000, default: 0 },
    referrerPoints: { type: Number, min: 0, max: 100000, default: null },
    friendPoints: { type: Number, min: 0, max: 100000, default: null },
    eligibleServices: { type: [String], default: [] }, // empty = all
    minBookingCents: { type: Number, min: 0, default: 0 },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    budgetPoints: { type: Number, min: 0, default: 0 }, // 0 = no budget limit
    issuedPoints: { type: Number, min: 0, default: 0 },
    maxPerCustomerPoints: { type: Number, min: 0, default: 0 }, // 0 = no limit
    maxUses: { type: Number, min: 0, default: 0 }, // qualifying cleanings/referrals, 0 = no limit
    uses: { type: Number, min: 0, default: 0 },
    stackable: { type: Boolean, default: false },
    status: { type: String, enum: ["draft", "active", "paused", "ended"], default: "draft" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

rewardCampaignSchema.index({ status: 1, startAt: 1, endAt: 1 });
rewardCampaignSchema.plugin(testDataPlugin);

const RewardCampaign = mongoose.model("RewardCampaign", rewardCampaignSchema);
export default RewardCampaign;
