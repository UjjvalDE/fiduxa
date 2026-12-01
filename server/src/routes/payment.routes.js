import { Router } from "express";

import { protect, requireCompleteProfile } from "../middleware/auth.middleware.js";
import {
  capturePayPalPayment,
  createCheckoutSession,
  getBookingPayment,
  getPaymentConfig,
  handleMollieWebhook,
  mollieReturn,
  simulatePayPalApproval,
} from "../controllers/payment.controller.js";

// Mounted at /api/v1/payments (the webhook is mounted separately in app.js
// because it needs the raw request body for signature verification).
export const paymentRouter = Router();

paymentRouter.get("/config", getPaymentConfig);
paymentRouter.get("/booking/:bookingId", protect, getBookingPayment);
paymentRouter.post("/checkout", protect, requireCompleteProfile, createCheckoutSession);
// Mollie: the customer comes back (settles from Mollie's state) / Mollie's webhook (no auth, id only)
paymentRouter.post("/mollie/return", protect, mollieReturn);
paymentRouter.post("/mollie/webhook", handleMollieWebhook);
paymentRouter.post("/paypal/capture", protect, requireCompleteProfile, capturePayPalPayment);
// Dev/test only (refused unless NODE_ENV=development|test and PAYPAL_SIMULATE=true)
paymentRouter.post("/paypal/simulate-approval", protect, simulatePayPalApproval);
