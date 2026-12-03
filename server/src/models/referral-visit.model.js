import mongoose from "mongoose";

// A click on a referral link (first-party, no IP/user agent stored). The
// visit id travels with the browser (cookie + localStorage) to the
// registration; the server checks the attribution window from `createdAt`.
const referralVisitSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    referrer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    usedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

referralVisitSchema.index({ referrer: 1, createdAt: -1 });
// Unused visits are deleted after 400 days (data minimisation)
referralVisitSchema.index({ createdAt: 1 }, { expireAfterSeconds: 400 * 24 * 3600, partialFilterExpression: { usedBy: null } });

const ReferralVisit = mongoose.model("ReferralVisit", referralVisitSchema);
export default ReferralVisit;
