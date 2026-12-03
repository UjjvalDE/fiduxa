import mongoose from "mongoose";
import { testDataPlugin } from "./plugins/test-data.plugin.js";

// Points held for ONE booking until it is paid/confirmed.
//   reserved → captured (booking confirmed) | released (expired/cancelled/failed)
//   released → reserved again (late payment, attempt + 1)
// allocations: which earning lots the points came from (restored on release).
const rewardReservationSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    points: { type: Number, required: true, min: 1 },
    discountCents: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ["reserved", "captured", "released"], default: "reserved" },
    attempt: { type: Number, default: 0 },
    allocations: { type: [{ lot: { type: mongoose.Schema.Types.ObjectId, ref: "RewardTransaction" }, points: Number, _id: false }], default: [] },
    capturedAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    releaseReason: { type: String, default: "" },
    // Points given back after capture (booking cancelled/refunded)
    restoredPoints: { type: Number, default: 0 },
  },
  { timestamps: true }
);

rewardReservationSchema.index({ booking: 1 }, { unique: true });
rewardReservationSchema.index({ status: 1, updatedAt: 1 });
rewardReservationSchema.index({ customer: 1, status: 1 });
rewardReservationSchema.plugin(testDataPlugin);

const RewardReservation = mongoose.model("RewardReservation", rewardReservationSchema);
export default RewardReservation;
