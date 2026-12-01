import mongoose from "mongoose";
import { z } from "zod";

import Booking from "../models/booking.model.js";
import Payment from "../models/payment.model.js";
import {
  assertMethodEnabled,
  availableMethods,
  cashAllowed,
  bookingMethods,
  createCheckoutForBooking,
  getStripe,
  isOnlinePaymentAvailable,
  isPaymentConfigured,
  bookingRefundStatus,
  payableAmount,
  refundableCents,
  refundBookingPayment,
  refundPaymentRecord,
} from "../services/payment.service.js";
import {
  capturePayPalOrder,
  getPayPalOrderCapture,
  isPayPalConfigured,
  isPayPalSimulationAllowed,
  isPayPalWebhookConfigured,
  verifyPayPalWebhookSignature,
} from "../services/paypal.service.js";
import { getMolliePayment } from "../services/mollie.service.js";
import Tip from "../models/tip.model.js";
import { withLock } from "../utils/lock.js";
import { logger } from "../utils/logger.js";

import { reclaimSlot, releaseSlot } from "../services/availability.service.js";
import { reacquireBookingDiscounts } from "../services/booking-discounts.service.js";
import { activatePaidGiftCard } from "../services/gift-card-purchase.service.js";
import { applyPaidAdjustment, captureAdjustmentPayPal } from "../services/money-policies.service.js";
import { assertTipRefundable, creditTip, markTipRefunded } from "../services/tip.service.js";
import GiftCard from "../models/gift-card.model.js";
import { adjustGiftCardBalance } from "../services/gift-card.service.js";

// Late payment for an expired hold: slot, promotion and gift card amounts
// must ALL be available again – otherwise the payment is refunded.
const reclaimAll = async (booking) => {
  if (!(await reclaimSlot(booking))) return false;
  if (await reacquireBookingDiscounts(booking)) return true;
  await releaseSlot(booking);
  return false;
};
import { confirmBooking } from "../services/booking-lifecycle.service.js";
import {
  sendAdminNotificationEmail,
  sendBookingStatusEmail,
  trySend,
} from "../services/email.service.js";
import { recordAudit } from "../services/audit.service.js";
import { getPagination, paginationMeta } from "../utils/helpers.js";

const PAYABLE_STATUSES = ["payment_pending", "accepted"]; // accepted = legacy quotation flow

const paymentSummary = (booking) => ({
  bookingId: booking._id,
  reference: booking.reference,
  bookingStatus: booking.status,
  amountCents: payableAmount(booking) ?? null,
  currency: "EUR",
  payment: booking.payment ?? { status: "unpaid" },
  holdExpiresAt: booking.holdExpiresAt ?? null,
  onlinePaymentAvailable: isOnlinePaymentAvailable(),
  methods: availableMethods(),
  bookingMethods: bookingMethods(),
});

// GET /api/v1/payments/config
export const getPaymentConfig = (req, res) => {
  res.json({
    success: true,
    onlinePaymentAvailable: isOnlinePaymentAvailable(),
    // Online methods (redirect) – "stripe" | "paypal"
    methods: availableMethods(),
    // Everything the customer can choose at checkout, incl. "cash"
    bookingMethods: bookingMethods(),
    cashEnabled: cashAllowed(),
    // Dev/test only: the return page offers "Simulate PayPal approval (dev)"
    paypalSimulation: isPayPalSimulationAllowed(),
  });
};

// POST /api/v1/payments/paypal/simulate-approval  { orderId }
// DEV/TEST ONLY (NODE_ENV development|test + PAYPAL_SIMULATE=true). Marks the
// customer's own open PayPal order (booking, pay link or gift card) as approved;
// the normal capture endpoint then completes it without contacting PayPal.
export const simulatePayPalApproval = async (req, res, next) => {
  try {
    if (!isPayPalSimulationAllowed()) {
      return res.status(403).json({ success: false, code: "PAYPAL_SIMULATION_DISABLED", message: "PayPal simulation is not available in this environment." });
    }
    const { orderId } = z.object({ orderId: z.string().trim().min(5).max(64).regex(/^[A-Z0-9-]+$/i) }).parse(req.body);
    const payment = await Payment.findOne({ provider: "paypal", checkoutSessionId: orderId, customer: req.user._id });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
    if (payment.status === "paid") return res.json({ success: true, simulated: true, alreadyPaid: true });
    if (!["created", "processing"].includes(payment.status)) {
      return res.status(409).json({ success: false, message: "This payment can no longer be approved." });
    }
    payment.simulatedApprovalAt = new Date();
    await payment.save();
    logger.warn({ orderId, paymentId: String(payment._id) }, "PayPal approval SIMULATED (dev/test only)");
    return res.json({ success: true, simulated: true, orderId, bookingId: payment.booking ? String(payment.booking) : null, giftCardId: payment.giftCard ? String(payment.giftCard) : null });
  } catch (error) {
    next(error);
  }
};

const providerError = (error, res) => {
  if (error?.type?.startsWith?.("Stripe") || error?.paypal || error?.mollie) {
    console.error("Payment provider error:", error.message);
    res.status(502).json({
      success: false,
      message: "The payment provider is currently unavailable. Please try again later.",
    });
    return true;
  }
  return false;
};

// GET /api/v1/payments/booking/:bookingId (customer: own booking)
export const getBookingPayment = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.bookingId)) {
      return res.status(400).json({ success: false, message: "Invalid booking ID." });
    }

    const booking = await Booking.findOne({
      _id: req.params.bookingId,
      customer: req.user._id,
    }).select("reference status estimate.totalCents quotation.amountCents payment holdExpiresAt");

    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    return res.json({ success: true, ...paymentSummary(booking) });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/payments/checkout  { bookingId }
// Retry/continue payment for a reserved (payment_pending) booking.
export const createCheckoutSession = async (req, res, next) => {
  try {
    const { bookingId, method } = z
      .object({
        bookingId: z.string().refine((id) => mongoose.isValidObjectId(id), "Invalid booking ID."),
        earlyStartConsent: z.boolean().optional(),
        method: z.enum(["mollie", "stripe", "paypal"]).optional(),
      })
      .parse(req.body);
    // Payment-method policy (POLICIES.paymentMethods – currently PayPal only)
    assertMethodEnabled(method);

    const booking = await Booking.findOne({ _id: bookingId, customer: req.user._id });

    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    if (booking.payment?.status === "paid") {
      return res.status(409).json({ success: false, message: "This booking has already been paid." });
    }

    if (booking.payment?.status === "pending") {
      return res.status(409).json({
        success: false,
        message: "A payment for this booking is already being processed.",
      });
    }

    if (booking.status === "expired") {
      return res.status(409).json({
        success: false,
        message: "Your reservation has expired. Please book a new slot.",
      });
    }

    if (!PAYABLE_STATUSES.includes(booking.status)) {
      return res.status(409).json({
        success: false,
        message: "This booking cannot be paid online.",
      });
    }

    if (booking.holdExpiresAt && booking.holdExpiresAt <= new Date()) {
      return res.status(409).json({
        success: false,
        message: "Your reservation has expired. Please book a new slot.",
      });
    }

    const { url, reused } = await createCheckoutForBooking(booking, req.user._id, { method });
    if (!booking.consents?.earlyStartRequestedAt) {
      booking.set("consents.earlyStartRequestedAt", new Date());
    }
    await booking.save();

    return res.status(reused ? 200 : 201).json({ success: true, url });
  } catch (error) {
    if (providerError(error, res)) return;
    next(error);
  }
};

// ---------- Webhook helpers ----------

const markPaid = async (session) => {
  const payment = await Payment.findOne({ checkoutSessionId: session.id });
  if (!payment) {
    console.warn(`Webhook: unknown checkout session ${session.id}`);
    return;
  }
  if (payment.status === "paid" || payment.status === "refunded") return; // idempotent

  // Never trust amounts from anywhere but our own record
  if (session.amount_total !== payment.amountCents || session.currency !== "eur") {
    payment.status = "failed";
    payment.failureReason = `Amount mismatch: got ${session.amount_total} ${session.currency}`;
    await payment.save();
    await trySend("Admin notification", () =>
      sendAdminNotificationEmail({
        subject: "Zahlung mit abweichendem Betrag",
        lines: [`Session: ${session.id}`, payment.failureReason],
      })
    );
    return;
  }

  payment.status = "paid";
  payment.paidAt = new Date();
  payment.paymentIntentId =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
  await payment.save();
  await applyPaidPayment(payment);
};

/**
 * A Payment record has just become "paid": update and confirm its booking.
 * Late payments for expired/cancelled bookings take the slot back or are refunded.
 */
const applyPaidPayment = async (payment) => {
  if (payment.purpose === "gift_card") {
    await activatePaidGiftCard(payment);
    return null;
  }
  // Tip whose capture was pending at PayPal (resolved by webhook)
  if (payment.purpose === "tip") {
    await creditTip(payment);
    return null;
  }
  // Pay link for a price adjustment: the booking itself stays as it is
  if (payment.purpose === "adjustment") return applyPaidAdjustment(payment);
  const booking = await Booking.findById(payment.booking);
  if (!booking) return null;

  booking.set("payment.status", "paid");
  booking.set("payment.method", payment.provider);
  booking.set("payment.amountCents", payment.amountCents);
  booking.set("payment.paidAt", payment.paidAt);
  booking.set("payment.checkoutSessionId", payment.checkoutSessionId);

  // Late payment after the hold expired or the booking was cancelled:
  // try to take the slot back, otherwise refund automatically.
  if (["expired", "cancelled"].includes(booking.status)) {
    const slotBack = booking.status === "expired" && (await reclaimAll(booking));

    if (!slotBack) {
      const refunded = await refundBookingPayment(booking);
      if (!refunded) booking.set("payment.status", "refund_pending");
      await booking.save();
      await trySend("Booking status", () =>
        sendBookingStatusEmail({ booking, status: booking.status, refund: true })
      );
      await trySend("Admin notification", () =>
        sendAdminNotificationEmail({
          subject: `Zahlung nach Ablauf: ${booking.reference}`,
          lines: [
            `Referenz: ${booking.reference}`,
            refunded ? "Automatisch erstattet." : "ERSTATTUNG OFFEN – bitte manuell erstatten.",
          ],
        })
      );
      return booking;
    }
  }

  if (["payment_pending", "accepted", "expired"].includes(booking.status)) {
    await confirmBooking(booking, { note: `Payment received (${payment.provider})`, paid: true });
  } else {
    await booking.save();
  }
  return booking;
};

const markProcessing = async (session) => {
  const payment = await Payment.findOne({ checkoutSessionId: session.id });
  if (!payment || payment.status === "paid") return;
  payment.status = "processing";
  await payment.save();
  // Asynchronous payment (e.g. SEPA): keep the slot until the result arrives
  await Booking.updateOne(
    { _id: payment.booking, "payment.status": { $ne: "paid" } },
    {
      $set: {
        "payment.status": "pending",
        "payment.checkoutSessionId": session.id,
        holdExpiresAt: null,
      },
    }
  );
};

const markFailed = async (session, reason) => {
  const payment = await Payment.findOne({ checkoutSessionId: session.id });
  if (!payment || payment.status === "paid") return;
  payment.status = reason === "expired" ? "expired" : "failed";
  payment.failureReason = reason;
  await payment.save();

  const booking = await Booking.findOne({
    _id: payment.booking,
    "payment.checkoutSessionId": session.id,
    "payment.status": { $in: ["unpaid", "pending"] },
  });
  if (!booking) return;

  booking.set("payment.status", reason === "expired" ? "unpaid" : "failed");
  // Async payment failed: give the customer a fresh hold window to retry
  if (reason !== "expired" && booking.status === "payment_pending") {
    booking.holdExpiresAt = new Date(Date.now() + 35 * 60 * 1000);
  }
  await booking.save();
};

// POST /api/v1/payments/webhook  (raw body, Stripe signature required)
export const handleStripeWebhook = async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!secret || !isPaymentConfigured()) {
    return res.status(503).json({ success: false, message: "Webhook not configured." });
  }

  let event;
  try {
    event = getStripe().webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);
  } catch (error) {
    console.warn("Stripe webhook signature check failed:", error.message);
    return res.status(400).json({ success: false, message: "Invalid signature." });
  }

  try {
    const session = event.data.object;

    switch (event.type) {
      case "checkout.session.completed":
        if (session.payment_status === "paid") await markPaid(session);
        else await markProcessing(session);
        break;
      case "checkout.session.async_payment_succeeded":
        await markPaid(session);
        break;
      case "checkout.session.async_payment_failed":
        await markFailed(session, "async_payment_failed");
        break;
      case "checkout.session.expired":
        await markFailed(session, "expired");
        break;
      default:
        break;
    }

    return res.json({ received: true });
  } catch (error) {
    console.error(`Stripe webhook ${event.type} failed:`, error);
    return res.status(500).json({ success: false }); // Stripe retries
  }
};

/**
 * A booking payment just became "paid" although ANOTHER payment of the same
 * booking is already paid (double order): refund this one in full and tell
 * the office. Returns true when it was such a duplicate.
 */
const refundIfDuplicate = async (payment) => {
  if (payment.purpose !== "booking" || !payment.booking) return false;
  const other = await Payment.exists({ _id: { $ne: payment._id }, booking: payment.booking, purpose: "booking", status: { $in: ["paid", "partially_refunded"] } });
  if (!other) return false;
  let refunded = false;
  try {
    await refundPaymentRecord(payment, { reason: "Duplicate payment – booking already paid" });
    refunded = true;
  } catch (error) {
    logger.error({ err: error, paymentId: String(payment._id) }, "Refund of a duplicate booking payment failed");
  }
  await trySend("Admin notification", () =>
    sendAdminNotificationEmail({
      subject: "Doppelte Zahlung für eine Buchung",
      lines: [`Order: ${payment.checkoutSessionId}`, `Betrag: ${(payment.amountCents / 100).toFixed(2)} €`, refunded ? "Automatisch erstattet." : "ERSTATTUNG OFFEN – bitte manuell erstatten."],
    })
  );
  return true;
};

/**
 * Webhook PAYMENT.CAPTURE.COMPLETED / DENIED for a capture that was PENDING
 * at PayPal (eCheck, payment review): re-read the order from PayPal (never
 * trust the event body for money) and settle the payment. Idempotent – only
 * a payment in "processing" is touched. Returns { outcome }.
 */
const resolvePendingPayPalPayment = (payment) =>
  withLock(payment.purpose === "booking" && payment.booking ? `paypal-booking:${payment.booking}` : `paypal:${payment.checkoutSessionId}`, async () => {
    const fresh = await Payment.findById(payment._id);
    if (!fresh || fresh.status !== "processing") return { outcome: fresh?.status === "paid" ? "already_paid" : "ignored" };
    const state = await getPayPalOrderCapture(fresh.checkoutSessionId);

    if (state.status === "COMPLETED") {
      if (state.amountCents !== fresh.amountCents || state.currency !== "EUR") {
        fresh.status = "failed";
        fresh.failureReason = `Amount mismatch: got ${state.amountCents} ${state.currency}`;
        await fresh.save();
        await trySend("Admin notification", () =>
          sendAdminNotificationEmail({ subject: "PayPal-Zahlung mit abweichendem Betrag", lines: [`Order: ${fresh.checkoutSessionId}`, fresh.failureReason] })
        );
        return { outcome: "mismatch" };
      }
      fresh.status = "paid";
      fresh.paidAt = new Date();
      if (state.captureId) fresh.paymentIntentId = state.captureId;
      await fresh.save();
      if (await refundIfDuplicate(fresh)) return { outcome: "duplicate_refunded" };
      await applyPaidPayment(fresh);
      return { outcome: "paid" };
    }

    if (["DECLINED", "DENIED", "FAILED", "VOIDED"].includes(state.status)) {
      fresh.status = "failed";
      fresh.failureReason = `PayPal status ${state.status}`;
      await fresh.save();
      let reference = "";
      if (fresh.purpose === "booking") {
        const booking = await Booking.findOne({ _id: fresh.booking, "payment.status": "pending" });
        if (booking) {
          reference = booking.reference;
          booking.set("payment.status", "failed");
          // Give the customer a fresh window to pay another way; the hold expires otherwise
          if (booking.status === "payment_pending") booking.holdExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
          await booking.save();
        }
      }
      await trySend("Admin notification", () =>
        sendAdminNotificationEmail({
          subject: `PayPal-Zahlung abgelehnt${reference ? `: ${reference}` : ""}`,
          lines: [`Order: ${fresh.checkoutSessionId}`, `Zweck: ${fresh.purpose}`, "Die zunächst ausstehende Zahlung wurde von PayPal abgelehnt. Bitte ggf. Kontakt mit dem Kunden aufnehmen."],
        })
      );
      return { outcome: "declined" };
    }
    return { outcome: "pending" };
  });

// Shared PayPal settlement (return page + webhook). Captures an approved order,
// verifies the amount and confirms the booking. Idempotent: an already paid
// payment is never captured again. Returns { outcome, booking } with outcome
// "already_paid" | "invalid" | "expired" | "paid" | "mismatch" | "pending" | "declined".
// Throws PayPal errors (error.paypal) for the caller to translate.
// Lock per BOOKING (not per order): two approved orders of the same booking
// (second tab / order renewed shortly before expiry) must never both be
// captured – that charged the customer twice (payment audit).
const settlePayPalOrder = ({ booking, payment, orderId, actorId = null }) =>
  withLock(`paypal-booking:${booking._id}`, async () => {
    const freshPayment = await Payment.findById(payment._id);
    booking = (await Booking.findById(booking._id)) ?? booking;
    if (freshPayment.status === "paid" || booking.payment?.status === "paid") {
      return { outcome: "already_paid", booking };
    }
    payment = freshPayment;
    // Another order of this booking is pending at PayPal: never take a second payment
    if (booking.payment?.status === "pending" && booking.payment?.checkoutSessionId && booking.payment.checkoutSessionId !== orderId) {
      return { outcome: "pending", booking };
    }

    if (booking.status === "cancelled" || payment.status === "expired") return { outcome: "invalid", booking };

    // Still reserved (even if the hold time just passed and the expiry job has
    // not run yet): extend the hold atomically while we talk to PayPal.
    const extended = await Booking.findOneAndUpdate(
      { _id: booking._id, status: { $in: ["payment_pending", "accepted"] } },
      { $set: { holdExpiresAt: new Date(Date.now() + 5 * 60 * 1000) } },
      { returnDocument: "after" }
    );

    if (!extended) {
      // Hold expired: take the slot back first – never charge without a slot
      const slotBack = booking.status === "expired" && (await reclaimAll(booking));
      if (!slotBack) {
        payment.status = "expired";
        await payment.save();
        return { outcome: "expired", booking };
      }
      booking.setStatus("payment_pending", actorId, "Slot re-reserved for PayPal payment");
      booking.holdExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
      await booking.save();
    }

    const capture = await capturePayPalOrder(orderId);
    const current = await Booking.findById(booking._id);

    if (capture.status === "COMPLETED") {
      if (capture.amountCents !== payment.amountCents || capture.currency !== "EUR") {
        payment.status = "failed";
        payment.paymentIntentId = capture.captureId;
        payment.failureReason = `Amount mismatch: got ${capture.amountCents} ${capture.currency}`;
        await payment.save();
        await trySend("Admin notification", () =>
          sendAdminNotificationEmail({
            subject: "PayPal-Zahlung mit abweichendem Betrag",
            lines: [`Buchung: ${booking.reference}`, `Order: ${orderId}`, payment.failureReason],
          })
        );
        return { outcome: "mismatch", booking: current };
      }

      payment.status = "paid";
      payment.paidAt = new Date();
      payment.paymentIntentId = capture.captureId;
      await payment.save();
      // Safety net (lock expired during a very slow PayPal call …): the booking
      // was paid by another order meanwhile → give this money back at once
      if (await refundIfDuplicate(payment)) return { outcome: "already_paid", booking: await Booking.findById(booking._id) };
      const updated = await applyPaidPayment(payment);
      return { outcome: "paid", booking: updated ?? current };
    }

    if (capture.status === "PENDING") {
      payment.status = "processing";
      payment.paymentIntentId = capture.captureId;
      await payment.save();
      current.set("payment.status", "pending");
      current.holdExpiresAt = null;
      await current.save();
      await trySend("Admin notification", () =>
        sendAdminNotificationEmail({
          subject: `PayPal-Zahlung in Prüfung: ${booking.reference}`,
          lines: [`Order: ${orderId}`, "Bitte im PayPal-Konto prüfen und die Buchung manuell bestätigen."],
        })
      );
      return { outcome: "pending", booking: current };
    }

    // Declined / not approved yet
    payment.status = "failed";
    payment.failureReason = `PayPal status ${capture.status}`;
    await payment.save();
    current.set("payment.status", "failed");
    if (current.status === "payment_pending") current.holdExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await current.save();
    return { outcome: "declined", booking: current };
  });

const respondToSettlement = (res, outcome, booking) => {
  switch (outcome) {
    case "already_paid":
    case "paid":
    case "pending":
      return res.json({ success: true, ...paymentSummary(booking) });
    case "invalid":
      return res.status(409).json({ success: false, message: "This reservation is no longer valid. You have not been charged." });
    case "expired":
      return res.status(409).json({
        success: false,
        message: "Your reservation has expired. Please book a new slot. You have not been charged.",
      });
    case "mismatch":
      return res.status(409).json({ success: false, message: "The payment could not be verified. Please contact us." });
    default:
      return res.status(402).json({
        success: false,
        message: "PayPal did not complete the payment. Please try again or choose another payment method.",
      });
  }
};

const PAYPAL_DECLINED_ISSUES = ["INSTRUMENT_DECLINED", "PAYER_ACTION_REQUIRED", "ORDER_NOT_APPROVED"];

// POST /api/v1/payments/paypal/webhook  (raw body, PayPal signature verified)
// CHECKOUT.ORDER.APPROVED → capture through the same path as the return page,
// so a customer who closes the browser after approving still gets confirmed.
export const handlePayPalWebhook = async (req, res) => {
  const skipVerify = process.env.NODE_ENV === "test" && process.env.PAYPAL_WEBHOOK_SKIP_VERIFY === "1";
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  // Live and/or demo webhook id (a demo-only setup has just PAYPAL_WEBHOOK_ID_SANDBOX)
  if ((!isPayPalConfigured("live") && !isPayPalConfigured("sandbox")) || (!isPayPalWebhookConfigured() && !skipVerify)) {
    return res.status(503).json({ success: false, message: "Webhook not configured." });
  }

  let event;
  try {
    event = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body);
    if (!event || typeof event !== "object" || typeof event.event_type !== "string") throw new Error("not an event");
  } catch {
    return res.status(400).json({ success: false, message: "Invalid webhook payload." });
  }

  // Mode of the PayPal system that signed the event (null = test skip)
  let verifiedMode = null;
  if (!skipVerify) {
    try {
      verifiedMode = await verifyPayPalWebhookSignature(req.headers, event, webhookId);
    } catch (error) {
      logger.error({ err: error }, "PayPal webhook verification request failed");
      return res.status(500).json({ success: false }); // PayPal retries
    }
    if (!verifiedMode) {
      logger.warn({ transmissionId: req.headers["paypal-transmission-id"] }, "PayPal webhook signature check failed");
      return res.status(400).json({ success: false, message: "Invalid signature." });
    }
  }
  // A demo (sandbox) event never touches a live payment and vice versa
  const sameMode = (payment) => !verifiedMode || !payment.mode || payment.mode === verifiedMode;

  // Pending capture (eCheck / review) finished at PayPal
  if (["PAYMENT.CAPTURE.COMPLETED", "PAYMENT.CAPTURE.DENIED", "PAYMENT.CAPTURE.DECLINED"].includes(event.event_type)) {
    const captureId = String(event.resource?.id || "");
    const relatedOrder = String(event.resource?.supplementary_data?.related_ids?.order_id || "");
    try {
      const payment =
        (captureId && (await Payment.findOne({ provider: "paypal", paymentIntentId: captureId }))) ||
        (relatedOrder && (await Payment.findOne({ provider: "paypal", checkoutSessionId: relatedOrder })));
      if (!payment) return res.json({ received: true, ignored: "unknown_capture" });
      if (!sameMode(payment)) return res.json({ received: true, ignored: "mode_mismatch" });
      if (payment.status !== "processing") return res.json({ received: true, duplicate: payment.status === "paid" });
      const { outcome } = await resolvePendingPayPalPayment(payment);
      logger.info({ captureId, orderId: payment.checkoutSessionId, outcome }, "PayPal capture webhook processed");
      return res.json({ received: true, outcome });
    } catch (error) {
      logger.error({ err: error, captureId }, "PayPal capture webhook failed");
      return res.status(500).json({ success: false }); // PayPal retries
    }
  }

  // Chargeback / refund made in the PayPal account: the office must look at it
  if (event.event_type === "PAYMENT.CAPTURE.REVERSED" || event.event_type === "PAYMENT.CAPTURE.REFUNDED") {
    const captureId = String(event.resource?.id || "");
    const payment = captureId ? await Payment.findOne({ provider: "paypal", paymentIntentId: captureId }).catch(() => null) : null;
    // Our own refunds also trigger PAYMENT.CAPTURE.REFUNDED – only unknown ones are reported
    const ours = event.event_type === "PAYMENT.CAPTURE.REFUNDED" && payment?.refunds?.length;
    if (payment && sameMode(payment) && !ours) {
      await trySend("Admin notification", () =>
        sendAdminNotificationEmail({
          subject: event.event_type === "PAYMENT.CAPTURE.REVERSED" ? "PayPal: Rückbuchung (Chargeback)" : "PayPal: Erstattung außerhalb von Fiduxa",
          lines: [`Capture: ${captureId}`, `Order: ${payment.checkoutSessionId}`, `Zweck: ${payment.purpose}`, "Bitte im PayPal-Konto prüfen und die Buchung / Auszahlung entsprechend anpassen."],
        })
      );
    }
    return res.json({ received: true });
  }

  if (event.event_type !== "CHECKOUT.ORDER.APPROVED") return res.json({ received: true });

  const orderId = String(event.resource?.id || "");
  try {
    const payment = orderId && (await Payment.findOne({ provider: "paypal", checkoutSessionId: orderId }));
    if (!payment) return res.json({ received: true, ignored: "unknown_order" });
    if (!sameMode(payment)) return res.json({ received: true, ignored: "mode_mismatch" });
    if (payment.status === "paid") return res.json({ received: true, duplicate: true });
    // Gift card purchases and tips are captured by their own return pages
    if (payment.purpose !== "booking") return res.json({ received: true, ignored: "not_a_booking" });

    const booking = await Booking.findById(payment.booking);
    if (!booking) return res.json({ received: true, ignored: "booking_missing" });

    const { outcome } = await settlePayPalOrder({ booking, payment, orderId });
    logger.info({ orderId, bookingRef: booking.reference, outcome }, "PayPal webhook processed");
    return res.json({ received: true, outcome });
  } catch (error) {
    // Declined / not approved: nothing to retry
    if (error?.paypal && PAYPAL_DECLINED_ISSUES.includes(error.issue)) return res.json({ received: true, outcome: "declined" });
    logger.error({ err: error, orderId }, "PayPal webhook failed");
    return res.status(500).json({ success: false }); // PayPal retries
  }
};

// POST /api/v1/payments/paypal/capture  { bookingId, orderId }
// Called by the return page after the customer approved the order at PayPal.
// The amount is verified with PayPal – nothing from the browser is trusted.
export const capturePayPalPayment = async (req, res, next) => {
  try {
    const { bookingId, orderId } = z
      .object({
        bookingId: z.string().refine((id) => mongoose.isValidObjectId(id), "Invalid booking ID."),
        orderId: z.string().trim().min(5).max(64).regex(/^[A-Z0-9-]+$/i),
      })
      .parse(req.body);

    const booking = await Booking.findOne({ _id: bookingId, customer: req.user._id });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });

    const payment = await Payment.findOne({ booking: booking._id, provider: "paypal", checkoutSessionId: orderId });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });

    // Tips have their own capture endpoint (customer/bookings/:id/tip/capture)
    if (payment.purpose === "tip") return res.status(404).json({ success: false, message: "Payment not found." });

    // Price-adjustment pay link (no slot hold involved)
    if (payment.purpose === "adjustment") {
      const paid = await captureAdjustmentPayPal({ booking, payment, orderId });
      return paid
        ? res.json({ success: true, ...paymentSummary(await Booking.findById(booking._id)), adjustmentPaid: true })
        : res.status(402).json({ success: false, message: "PayPal did not complete the payment. Please try again or choose another payment method." });
    }

    const { outcome, booking: result } = await settlePayPalOrder({ booking, payment, orderId, actorId: req.user._id });
    return respondToSettlement(res, outcome, result);
  } catch (error) {
    if (error?.paypal && PAYPAL_DECLINED_ISSUES.includes(error.issue)) {
      return res.status(402).json({
        success: false,
        message: "PayPal did not complete the payment. Please try again or choose another payment method.",
      });
    }
    if (providerError(error, res)) return;
    next(error);
  }
};

// ---------- Mollie ----------

const MOLLIE_FAILED = ["failed", "canceled", "expired"];
const modeOf = (payment) => (payment.mode === "live" ? "live" : "sandbox");

/** Path the customer sees after a settled Mollie payment */
const mollieNextPath = (payment) => {
  const booking = payment.booking ? String(payment.booking) : null;
  switch (payment.purpose) {
    case "gift_card":
      return `/gutscheine/bezahlt?card=${payment.giftCard}&provider=mollie`;
    case "tip":
      return `/konto/buchungen/${booking}/trinkgeld?provider=mollie`;
    case "adjustment":
      return `/konto/buchungen/${booking}?adjustment=paid`;
    default:
      return `/zahlung/erfolg?booking=${booking}`;
  }
};

/**
 * Credit a paid tip; when the tip was already paid by ANOTHER payment (two
 * tabs) give this money back at once. Returns true for such a duplicate.
 */
const creditOrRefundTip = async (payment) => {
  const credited = await creditTip(payment);
  if (credited) return false;
  const tip = await Tip.findById(payment.tip).select("payment status").lean();
  if (!tip || String(tip.payment) === String(payment._id)) return false;
  try {
    await refundPaymentRecord(payment, { reason: "Duplicate tip payment" });
  } catch (error) {
    logger.error({ err: error, paymentId: String(payment._id) }, "Refund of a duplicate tip payment failed");
    await trySend("Admin notification", () =>
      sendAdminNotificationEmail({ subject: "Doppeltes Trinkgeld – Erstattung offen", lines: [`Mollie: ${payment.checkoutSessionId}`, "Bitte manuell erstatten."] })
    );
  }
  return true;
};

const settleMollieLocked = async (paymentId) => {
  const payment = await Payment.findById(paymentId);
  if (!payment || payment.provider !== "mollie") return { outcome: "ignored", payment };
  if (["paid", "partially_refunded", "refunded"].includes(payment.status)) return { outcome: "already_paid", payment };

  const state = await getMolliePayment(payment.checkoutSessionId, modeOf(payment));

  if (state.status === "paid") {
    if (state.amountCents !== payment.amountCents || state.currency !== "EUR") {
      payment.status = "failed";
      payment.paymentIntentId = state.id;
      payment.failureReason = `Amount mismatch: got ${state.amountCents} ${state.currency}`;
      await payment.save();
      await trySend("Admin notification", () =>
        sendAdminNotificationEmail({ subject: "Mollie-Zahlung mit abweichendem Betrag", lines: [`Mollie: ${payment.checkoutSessionId}`, payment.failureReason] })
      );
      return { outcome: "mismatch", payment };
    }
    payment.status = "paid";
    payment.paidAt = new Date();
    payment.paymentIntentId = state.id; // refunds go to this Mollie payment
    payment.failureReason = undefined;
    await payment.save();
    if (await refundIfDuplicate(payment)) return { outcome: "duplicate_refunded", payment };
    if (payment.purpose === "tip") return { outcome: (await creditOrRefundTip(payment)) ? "duplicate_refunded" : "paid", payment };
    const booking = await applyPaidPayment(payment);
    return { outcome: "paid", payment, booking };
  }

  if (["pending", "authorized"].includes(state.status)) {
    if (payment.status !== "processing") {
      payment.status = "processing";
      await payment.save();
      if (payment.purpose === "booking") {
        const booking = await Booking.findById(payment.booking);
        if (booking && booking.payment?.status !== "paid") {
          booking.set("payment.status", "pending");
          await booking.save();
        }
      }
      await trySend("Admin notification", () =>
        sendAdminNotificationEmail({
          subject: "Mollie-Zahlung in Bearbeitung",
          lines: [`Mollie: ${payment.checkoutSessionId}`, `Zweck: ${payment.purpose}`, `Status bei Mollie: ${state.status}`, "Wird automatisch bestätigt, sobald Mollie die Zahlung meldet."],
        })
      );
    }
    return { outcome: "pending", payment };
  }

  if (MOLLIE_FAILED.includes(state.status)) {
    if (["created", "processing", "expired"].includes(payment.status)) {
      payment.status = "failed";
      payment.failureReason = `Mollie status ${state.status}`;
      await payment.save();
      if (payment.purpose === "booking") {
        const booking = await Booking.findOne({ _id: payment.booking, "payment.checkoutSessionId": payment.checkoutSessionId });
        if (booking && booking.payment?.status !== "paid") {
          booking.set("payment.status", "failed");
          // A fresh window to try again; the hold expires otherwise
          if (booking.status === "payment_pending") booking.holdExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
          await booking.save();
        }
      }
    }
    return { outcome: state.status, payment };
  }

  return { outcome: "open", payment };
};

/**
 * Settle a Mollie payment from Mollie's own state (webhook + return page –
 * never from request data). Idempotent: a paid payment is never applied twice.
 * Lock per BOOKING for booking payments (two tabs → the second paid one is refunded).
 * Returns { outcome: "paid"|"already_paid"|"pending"|"open"|"failed"|"canceled"|"expired"|"mismatch"|"duplicate_refunded"|"ignored", payment }.
 */
export const settleMolliePayment = async (paymentId) => {
  const head = await Payment.findById(paymentId).select("purpose booking checkoutSessionId").lean();
  if (!head) return { outcome: "ignored", payment: null };
  const key = head.purpose === "booking" && head.booking ? `mollie-booking:${head.booking}` : `mollie:${head.checkoutSessionId}`;
  return withLock(key, () => settleMollieLocked(paymentId));
};

/**
 * Safety net for lost webhooks (job "mollieReconcile", every 5 min): re-read
 * Mollie payments that are still open (3 min – 2 h old) or in processing
 * (≤ 7 days). Returns { checked, paid, failed }.
 */
export const reconcileMolliePayments = async () => {
  const now = Date.now();
  const due = await Payment.find({
    provider: "mollie",
    $or: [
      { status: "created", createdAt: { $lte: new Date(now - 3 * 60 * 1000), $gte: new Date(now - 2 * 3600 * 1000) } },
      { status: "processing", createdAt: { $gte: new Date(now - 7 * 24 * 3600 * 1000) } },
    ],
  })
    .select("_id")
    .limit(50)
    .lean();
  const result = { checked: 0, paid: 0, failed: 0 };
  for (const { _id } of due) {
    try {
      const { outcome } = await settleMolliePayment(_id);
      result.checked += 1;
      if (outcome === "paid") result.paid += 1;
      if (MOLLIE_FAILED.includes(outcome)) result.failed += 1;
    } catch (error) {
      logger.warn({ err: error, paymentId: String(_id) }, "Mollie reconcile failed for a payment");
    }
  }
  return result;
};

// POST /api/v1/payments/mollie/webhook  (form body id=tr_…, no auth)
// Mollie only tells us WHICH payment changed; the state is read from Mollie.
// Unknown ids get 200 (nothing to retry); errors 500 so Mollie retries.
export const handleMollieWebhook = async (req, res) => {
  const id = String(req.body?.id ?? "");
  if (!/^tr_[A-Za-z0-9]{4,64}$/.test(id)) return res.status(400).send("bad id");
  try {
    const payment = await Payment.findOne({ provider: "mollie", checkoutSessionId: id }).select("_id").lean();
    if (!payment) return res.status(200).send("ok");
    const { outcome } = await settleMolliePayment(payment._id);
    logger.info({ mollieId: id, outcome }, "Mollie webhook");
    return res.status(200).send("ok");
  } catch (error) {
    logger.error({ err: error, mollieId: id }, "Mollie webhook failed");
    return res.status(500).send("error");
  }
};

const CUSTOMER_STATUS = { paid: "paid", already_paid: "paid", duplicate_refunded: "paid", pending: "pending", open: "open", failed: "failed", canceled: "canceled", expired: "expired", mismatch: "failed" };

// POST /api/v1/payments/mollie/return  { paymentId }  (customer back from Mollie)
// → { status, purpose, bookingId?, giftCardId?, next }
export const mollieReturn = async (req, res, next) => {
  try {
    const { paymentId } = z.object({ paymentId: z.string().refine((id) => mongoose.isValidObjectId(id), "Invalid payment ID.") }).parse(req.body);
    const own = await Payment.findOne({ _id: paymentId, provider: "mollie", customer: req.user._id }).select("_id").lean();
    if (!own) return res.status(404).json({ success: false, message: "Payment not found." });

    const { outcome, payment } = await settleMolliePayment(own._id);
    const base = {
      purpose: payment.purpose,
      ...(payment.booking && { bookingId: String(payment.booking) }),
      ...(payment.giftCard && { giftCardId: String(payment.giftCard) }),
    };
    const status = CUSTOMER_STATUS[outcome] ?? (payment.status === "paid" ? "paid" : "open");

    // Booking paid after its reservation was lost: applyPaidPayment refunded it
    if (status === "paid" && payment.purpose === "booking") {
      const booking = await Booking.findById(payment.booking).select("status").lean();
      if (booking && ["expired", "cancelled"].includes(booking.status)) {
        return res.status(409).json({ success: false, code: "RESERVATION_EXPIRED", message: "Your reservation has expired. The payment is being refunded.", ...base });
      }
    }
    return res.json({ success: true, status, ...base, next: mollieNextPath(payment) });
  } catch (error) {
    if (providerError(error, res)) return;
    next(error);
  }
};

// ---------- Admin ----------

// GET /api/v1/admin/payments?status=&bookingId=&page=&limit=
export const listPayments = async (req, res, next) => {
  try {
    const pagination = getPagination(req.query, { defaultLimit: 20 });
    const filter = {};

    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.bookingId && mongoose.isValidObjectId(req.query.bookingId)) {
      filter.booking = req.query.bookingId;
    }

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .select("-checkoutUrl")
        .populate("booking", "reference status preferredDate payment.status")
        .populate("customer", "name email")
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      Payment.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      onlinePaymentAvailable: isOnlinePaymentAvailable(),
      methods: availableMethods(),
      pagination: paginationMeta(pagination, total),
      payments,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/admin/payments/:id/refund  { amountCents?, reason? }
// Full refund (no amount) or partial refund of a paid payment. Repeated partial
// refunds are allowed up to the remaining amount (422 beyond it).
export const refundPayment = async (req, res, next) => {
  try {
    const { amountCents, reason } = z
      .object({
        amountCents: z.number().int().min(1).max(1_000_000).optional(),
        reason: z.string().trim().max(500).optional().default(""),
      })
      .parse(req.body ?? {});

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid payment ID." });
    }

    const payment = await Payment.findById(req.params.id);

    if (!payment) {
      return res.status(404).json({ success: false, message: "Payment not found." });
    }

    if (!["paid", "partially_refunded"].includes(payment.status) || !payment.paymentIntentId) {
      return res.status(409).json({ success: false, message: "Only paid payments can be refunded." });
    }
    const remaining = refundableCents(payment);
    // Tip: refunded in full only, never while it is part of a payout in progress
    if (payment.purpose === "tip") await assertTipRefundable(payment, amountCents);
    if (amountCents !== undefined && amountCents > remaining) {
      return res.status(422).json({
        success: false,
        code: "REFUND_TOO_HIGH",
        message: `The refund amount must be between 0.01 € and ${(remaining / 100).toFixed(2)} €.`,
        remainingCents: remaining,
      });
    }

    // Gift card purchase: only the UNUSED balance can be refunded, and it is
    // taken off the card first (atomically) so it can never be spent AND refunded
    let giftCardTaken = 0;
    if (payment.purpose === "gift_card") {
      const card = await GiftCard.findById(payment.giftCard).select("balanceCents status");
      const wanted = amountCents ?? remaining;
      const unused = Math.min(remaining, card?.balanceCents ?? 0);
      if (!card || wanted > unused) {
        return res.status(409).json({
          success: false,
          code: "GIFT_CARD_SPENT",
          unusedCents: unused,
          message: `Only the unused gift card balance (${(unused / 100).toFixed(2)} €) can be refunded.`,
        });
      }
      await adjustGiftCardBalance({ cardId: card._id, amountCents: -wanted, actor: req.user._id, note: `Purchase refunded${reason ? `: ${reason}` : ""}` });
      giftCardTaken = wanted;
    }

    let refund;
    try {
      refund = { id: await refundPaymentRecord(payment, { amountCents, reason, by: req.user._id }) };
    } catch (error) {
      if (giftCardTaken) await adjustGiftCardBalance({ cardId: payment.giftCard, amountCents: giftCardTaken, actor: req.user._id, note: "Refund failed – balance restored" });
      throw error;
    }
    if (giftCardTaken) {
      await GiftCard.updateOne({ _id: payment.giftCard, balanceCents: 0, status: { $in: ["active", "redeemed"] } }, { $set: { status: "disabled", disabledReason: "Purchase refunded" } });
    }
    const refundedNow = amountCents ?? remaining;

    if (payment.purpose === "tip") {
      // The booking itself is untouched; the tip leaves the cleaner's pending payout
      await markTipRefunded(payment);
    } else if (payment.purpose === "booking") {
      await Booking.updateOne(
        { _id: payment.booking },
        { $set: { "payment.status": bookingRefundStatus(payment), "payment.refundedAt": payment.refundedAt } }
      );
    } else if (payment.purpose === "adjustment") {
      await Booking.updateOne(
        { _id: payment.booking, "priceAdjustments._id": payment.adjustment },
        { $set: { "priceAdjustments.$.status": "refunded", "priceAdjustments.$.refundId": refund.id, "priceAdjustments.$.resolvedAt": new Date(), "priceAdjustments.$.resolvedBy": req.user._id } }
      );
    }

    // Refund of a completed job: hold the cleaner's unpaid earnings until the
    // office has decided how to handle the dispute (admin releases or keeps it).
    // A tip refund only concerns the tip.
    if (payment.booking && ["booking", "adjustment"].includes(payment.purpose)) {
      await Booking.updateOne(
        { _id: payment.booking, "workerPayout.status": "pending" },
        { $set: { "workerPayout.status": "on_hold" } }
      );
    }

    await recordAudit({
      actor: req.user._id,
      action: "payment.refunded",
      entityType: "Payment",
      entityId: payment._id,
      after: { refundId: refund.id, amountCents: refundedNow, reason, refundedCents: payment.refundedCents, status: payment.status },
    });

    return res.json({
      success: true,
      message: payment.status === "refunded" ? "Refund issued." : "Partial refund issued.",
      refundId: refund.id,
      amountCents: refundedNow,
      refundedCents: payment.refundedCents,
      remainingCents: refundableCents(payment),
      status: payment.status,
    });
  } catch (error) {
    if (error?.type?.startsWith?.("Stripe") || error?.paypal || error?.mollie) {
      console.error("Refund error:", error.message);
      return res.status(502).json({ success: false, message: `Refund failed: ${error.message}` });
    }
    next(error);
  }
};
