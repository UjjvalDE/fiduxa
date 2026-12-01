import mongoose from "mongoose";
import { z } from "zod";

import Booking from "../models/booking.model.js";
import { captureTip, customerTipView, startTip, workerTipStats } from "../services/tip.service.js";

const PAYPAL_DECLINED_ISSUES = ["INSTRUMENT_DECLINED", "PAYER_ACTION_REQUIRED", "ORDER_NOT_APPROVED"];

const providerFailure = (error, res) => {
  if (error?.paypal && PAYPAL_DECLINED_ISSUES.includes(error.issue)) {
    res.status(402).json({ success: false, message: "PayPal did not complete the payment. Please try again or choose another payment method." });
    return true;
  }
  if (error?.paypal || error?.mollie) {
    console.error("Tip payment provider error:", error.message);
    res.status(502).json({ success: false, message: "The payment provider is currently unavailable. Please try again later." });
    return true;
  }
  return false;
};

const findOwnBooking = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ success: false, message: "Invalid booking ID." });
    return null;
  }
  // Only the customer's own booking – someone else's is "not found"
  const booking = await Booking.findOne({ _id: req.params.id, customer: req.user._id }).select("reference status assignedWorker job locale updatedAt");
  if (!booking) res.status(404).json({ success: false, message: "Booking not found." });
  return booking;
};

// POST /api/v1/customer/bookings/:id/tip  { amountCents }
// Starts the online payment (Mollie) of a tip for the cleaner. Returns { checkoutUrl }.
export const startMyTip = async (req, res, next) => {
  try {
    const { amountCents } = z.object({ amountCents: z.number().int() }).parse(req.body ?? {});
    const booking = await findOwnBooking(req, res);
    if (!booking) return;
    const { url, tip } = await startTip({ booking, customer: req.user, amountCents });
    return res.status(201).json({ success: true, checkoutUrl: url, tip: customerTipView(tip) });
  } catch (error) {
    if (providerFailure(error, res)) return;
    next(error);
  }
};

// POST /api/v1/customer/bookings/:id/tip/capture  { orderId }
// Legacy: return page after PayPal approval (old PayPal tips only). Idempotent: a tip is credited once.
export const captureMyTip = async (req, res, next) => {
  try {
    const { orderId } = z.object({ orderId: z.string().trim().min(5).max(64).regex(/^[A-Z0-9-]+$/i) }).parse(req.body ?? {});
    const booking = await findOwnBooking(req, res);
    if (!booking) return;
    const { outcome, tip } = await captureTip({ booking, customerId: req.user._id, orderId });
    return res.status(outcome === "pending" ? 202 : 200).json({ success: true, outcome, tip: customerTipView(tip) });
  } catch (error) {
    if (providerFailure(error, res)) return;
    next(error);
  }
};

// GET /api/v1/worker/tips – tip statistics (this month, last 12 months, latest tips)
export const getMyTipStats = async (req, res, next) => {
  try {
    return res.json({ success: true, ...(await workerTipStats(req.user._id)) });
  } catch (error) {
    next(error);
  }
};
