import mongoose from "mongoose";
import { testDataPlugin } from "./plugins/test-data.plugin.js";

// Cleaner → customer rating of a completed job (one per booking).
// INTERNAL ONLY: never returned by a customer-facing endpoint. Admins see it on
// the customer page; the average is cached on the customer (User.customerRating)
// as a signal for the office.
const customerRatingSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    worker: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true }
);

customerRatingSchema.index({ customer: 1, createdAt: -1 });

customerRatingSchema.plugin(testDataPlugin);

const CustomerRating = mongoose.model("CustomerRating", customerRatingSchema);

export default CustomerRating;
