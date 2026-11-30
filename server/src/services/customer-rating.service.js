// Cleaner → customer ratings (INTERNAL – never shown to the customer).
// One rating per completed booking, only by the assigned cleaner. The average
// is cached on the customer (User.customerRating) as a signal for the office.
import mongoose from "mongoose";

import CustomerRating from "../models/customer-rating.model.js";
import User from "../models/user.model.js";
import { httpError } from "../utils/helpers.js";

const round1 = (n) => Math.round(n * 10) / 10;

/** Recompute the cached average on the customer record */
export const refreshCustomerRatingSignal = async (customerId) => {
  const [agg] = await CustomerRating.aggregate([
    { $match: { customer: new mongoose.Types.ObjectId(String(customerId)) } },
    { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  const signal = agg ? { average: round1(agg.average), count: agg.count, updatedAt: new Date() } : undefined;
  await User.updateOne({ _id: customerId }, signal ? { $set: { customerRating: signal } } : { $unset: { customerRating: 1 } });
  return signal ?? null;
};

/** The cleaner's own rating of a job (or null) */
export const findCustomerRating = (bookingId) =>
  CustomerRating.findOne({ booking: bookingId }).select("rating comment createdAt").lean();

/**
 * Rate the customer of a completed job. `booking` must already be the
 * worker's own assigned job (404 otherwise, handled by the caller).
 * 409 NOT_COMPLETED before completion, 409 ALREADY_RATED the second time.
 */
export const rateCustomer = async (booking, workerId, { rating, comment = "" }) => {
  if (String(booking.assignedWorker?._id ?? booking.assignedWorker) !== String(workerId)) {
    throw Object.assign(httpError(404, "Job not found."), { code: "NOT_ASSIGNED" });
  }
  if (booking.status !== "completed") {
    throw Object.assign(httpError(409, "Customers can be rated once the job is completed."), { code: "NOT_COMPLETED" });
  }
  const created = await CustomerRating.create({
    booking: booking._id,
    customer: booking.customer?._id ?? booking.customer,
    worker: workerId,
    rating,
    comment,
  }).catch((error) => {
    if (error.code === 11000) {
      throw Object.assign(httpError(409, "You have already rated this customer for this job."), { code: "ALREADY_RATED" });
    }
    throw error;
  });
  const signal = await refreshCustomerRatingSignal(created.customer);
  return { rating: { rating: created.rating, comment: created.comment, createdAt: created.createdAt }, signal };
};

/** Admin customer page: average + list (newest first) */
export const customerRatingsForAdmin = async (customerId, { limit = 100 } = {}) => {
  const [items, signal] = await Promise.all([
    CustomerRating.find({ customer: customerId })
      .select("booking worker rating comment createdAt")
      .populate("worker", "name")
      .populate("booking", "reference preferredDate")
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean(),
    User.findById(customerId).select("+customerRating").lean(),
  ]);
  return {
    average: signal?.customerRating?.average ?? null,
    count: signal?.customerRating?.count ?? 0,
    items: items.map((r) => ({
      id: r._id,
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt,
      worker: r.worker ? { id: r.worker._id, name: r.worker.name } : null,
      booking: r.booking ? { id: r.booking._id, reference: r.booking.reference, preferredDate: r.booking.preferredDate } : null,
    })),
  };
};
