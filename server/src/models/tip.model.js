import mongoose from "mongoose";
import { testDataPlugin } from "./plugins/test-data.plugin.js";

// A tip from a customer for the cleaner of a completed booking. One tip per
// booking (owner decision). Paid with its own PayPal payment (Payment.purpose
// "tip"). 100 % goes to the cleaner with the next regular monthly payout –
// no commission, no fee deducted. Tips are NOT Fiduxa revenue.
//
//   status:        pending_payment → paid → refunded
//   payout.status: none (not paid yet / demo money) → pending → processing → paid
//                  cancelled = refunded before it was paid out
const tipSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    worker: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    amountCents: { type: Number, required: true, min: 1 },
    currency: { type: String, default: "EUR" },
    status: { type: String, enum: ["pending_payment", "paid", "refunded"], default: "pending_payment" },
    // Latest Payment (PayPal order) for this tip
    payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", default: null },
    // PayPal system of the paid order; demo (sandbox) money never pays a cleaner
    mode: { type: String, enum: ["live", "sandbox", null], default: null },
    demo: { type: Boolean, default: false },
    paidAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    payout: {
      status: { type: String, enum: ["none", "pending", "processing", "paid", "cancelled"], default: "none" },
      // Paid out with the regular payout for the month the tip was received
      dueAt: { type: Date, default: null },
      payout: { type: mongoose.Schema.Types.ObjectId, ref: "Payout", default: null },
      paidAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

// One tip per booking – also the guard that a booking can never be tipped twice
tipSchema.index({ booking: 1 }, { unique: true });
// Cleaner statistics (monthly) and payouts
tipSchema.index({ worker: 1, status: 1, paidAt: -1 });
tipSchema.index({ worker: 1, "payout.status": 1, "payout.dueAt": 1 });

tipSchema.plugin(testDataPlugin);

const Tip = mongoose.model("Tip", tipSchema);

export default Tip;
