import mongoose from "mongoose";
import Stripe from "stripe";

import Payment from "../models/payment.model.js";
import { findService } from "../data/catalogue.js";
import { OPERATIONS, PAYMENT_OPTIONS, POLICIES } from "../config/pricing.js";
import { httpError, slotLabel } from "../utils/helpers.js";
import { withLock } from "../utils/lock.js";
import {
  createPayPalOrder,
  createPayPalOrderForBooking,
  isPayPalConfigured,
  refundPayPalCapture,
} from "./paypal.service.js";
import { createMolliePayment, isMollieConfigured, mollieWebhookUrl, refundMolliePayment } from "./mollie.service.js";
import { paypalMode } from "./paypal-mode.js";

let stripeClient = null;

const CHECKOUT_LIFETIME_MINUTES = 30; // Stripe minimum is 30 minutes
const STRIPE_LOCALES = { de: "de", en: "en", pl: "pl" };

// Stripe is optional until configured.
export const isPaymentConfigured = () => Boolean(process.env.STRIPE_SECRET_KEY);

/** Online methods the customer can choose ("stripe" = card etc. via Stripe Checkout) */
/** Payment-method policy (POLICIES.paymentMethods.enabled – owner decision: Mollie only) */
export const methodAllowedByPolicy = (method) => (POLICIES.paymentMethods?.enabled ?? []).includes(method);
/** Cash can be chosen for NEW bookings (settings switch AND policy) */
export const cashAllowed = () => PAYMENT_OPTIONS.cashEnabled && methodAllowedByPolicy("cash");
/** 422 PAYMENT_METHOD_DISABLED when a customer-selectable method is switched off */
export const assertMethodEnabled = (method) => {
  if (!method || !["mollie", "paypal", "stripe", "cash"].includes(method)) return;
  const enabled = method === "cash" ? cashAllowed() : methodAllowedByPolicy(method) && PAYMENT_OPTIONS[`${method}Enabled`] !== false;
  if (!enabled) {
    throw Object.assign(httpError(422, "This payment method is currently not available."), { code: "PAYMENT_METHOD_DISABLED" });
  }
};

export const availableMethods = () => [
  ...(isMollieConfigured() && PAYMENT_OPTIONS.mollieEnabled !== false && methodAllowedByPolicy("mollie") ? ["mollie"] : []),
  ...(isPaymentConfigured() && PAYMENT_OPTIONS.stripeEnabled && methodAllowedByPolicy("stripe") ? ["stripe"] : []),
  ...(isPayPalConfigured() && PAYMENT_OPTIONS.paypalEnabled && methodAllowedByPolicy("paypal") ? ["paypal"] : []),
];

/** All methods a customer can choose when booking (online + cash) */
export const bookingMethods = () => [...availableMethods(), ...(cashAllowed() ? ["cash"] : [])];

// No online method at all → bookings use "invoice" mode.
export const isOnlinePaymentAvailable = () => availableMethods().length > 0;

/**
 * May a customer booking be CONFIRMED unpaid ("invoice") because no online
 * method is available (keys missing for the current PayPal mode, PayPal
 * switched off)? Never in production – unless the owner explicitly enabled
 * "invoice" in POLICIES.paymentMethods. Dev/test setups without PayPal keys
 * keep the invoice fallback; PAYMENT_REQUIRE_ONLINE=1 forces the production rule.
 */
export const invoiceFallbackAllowed = () =>
  methodAllowedByPolicy("invoice") || (process.env.NODE_ENV !== "production" && process.env.PAYMENT_REQUIRE_ONLINE !== "1");

/** Requested method if available, otherwise the first available one */
export const pickMethod = (requested) => {
  const methods = availableMethods();
  return methods.includes(requested) ? requested : methods[0] ?? null;
};

export const getStripe = () => {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw httpError(
      503,
      "Online payment is not configured yet. Please contact us to pay by invoice."
    );
  }

  if (!stripeClient) {
    // Optional: point the SDK at stripe-mock / a test double (development only)
    const apiBase = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
    stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY, {
      appInfo: { name: "Fiduxa" },
      ...(apiBase && {
        host: apiBase.hostname,
        port: Number(apiBase.port) || (apiBase.protocol === "https:" ? 443 : 80),
        protocol: apiBase.protocol.replace(":", ""),
        maxNetworkRetries: 0,
      }),
    });
  }

  return stripeClient;
};

// Public website origin used for Stripe success/cancel redirects
export { getSiteUrl } from "../utils/site-url.js";
import { getSiteUrl } from "../utils/site-url.js";

/** Amount the customer has to pay for a booking (price snapshot) */
export const payableAmount = (booking) =>
  booking.status === "accepted" && booking.quotation?.amountCents != null
    ? booking.quotation.amountCents // legacy quotation flow
    : booking.pricing?.payableCents ?? booking.estimate?.totalCents;

/**
 * Start an online payment (Stripe Checkout or PayPal order) and return the
 * URL the customer is redirected to. Extends the slot hold.
 * Does NOT save the booking – the caller saves it.
 */
export const createCheckoutForBooking = async (booking, customerId, { method } = {}) => {
  const chosen = pickMethod(method);
  if (!chosen) throw httpError(503, "Online payment is not configured yet. Please contact us to pay by invoice.");

  const amountCents = payableAmount(booking);
  if (!Number.isInteger(amountCents) || amountCents < 50) {
    throw httpError(409, "There is no payable amount for this booking. Please contact us.");
  }

  if (chosen === "mollie") return createMollieCheckoutForBooking(booking, customerId, amountCents);
  if (chosen === "paypal") {
    return createPayPalOrderForBooking(booking, customerId, { amountCents, siteUrl: getSiteUrl() });
  }
  return createStripeCheckout(booking, customerId, amountCents);
};

/**
 * Start a Mollie payment and record it as a Payment (status "created").
 * The customer comes back to /zahlung/mollie?payment=<our Payment id>; the
 * webhook and that page settle it (payment.controller.js → settleMolliePayment).
 * `fields` are stored on the Payment (purpose, booking, giftCard, adjustment, tip …).
 * Returns { url, paymentId, mode, expiresAt }.
 */
export const startMolliePayment = async ({ fields, amountCents, description, locale = "de", metadata = {}, cancelPath, idempotencyKey }) => {
  const siteUrl = getSiteUrl();
  const paymentId = new mongoose.Types.ObjectId();
  const mode = paypalMode();
  // A still-open payment for the same thing is reused (double clicks, reloads); otherwise
  // idempotency per ATTEMPT – a retry after a cancelled / failed / expired one needs a new payment
  const refs = Object.fromEntries(["purpose", "booking", "giftCard", "tip", "adjustment"].filter((k) => fields[k] != null).map((k) => [k, fields[k]]));
  const open = await Payment.findOne({ ...refs, provider: "mollie", status: "created", mode, amountCents, expiresAt: { $gt: new Date(Date.now() + 2 * 60 * 1000) } })
    .sort({ createdAt: -1 })
    .lean();
  if (open?.checkoutUrl) return { url: open.checkoutUrl, paymentId: String(open._id), mode: open.mode, expiresAt: open.expiresAt, reused: true };
  const attempt = await Payment.countDocuments({ ...refs, provider: "mollie" });
  const mollie = await createMolliePayment({
    amountCents,
    description,
    locale,
    redirectUrl: `${siteUrl}/zahlung/mollie?payment=${paymentId}`,
    ...(cancelPath && { cancelUrl: `${siteUrl}${cancelPath}` }),
    webhookUrl: mollieWebhookUrl(siteUrl),
    metadata: { ...metadata, paymentId: String(paymentId), purpose: fields.purpose },
    idempotencyKey: idempotencyKey && `${idempotencyKey}-a${attempt}`,
    mode,
  });
  // Same idempotency key within the minute → Mollie returns the first payment
  // (whose redirect already carries the first Payment id): reuse that record
  const existing = await Payment.findOne({ checkoutSessionId: mollie.id }).select("_id checkoutUrl mode expiresAt status").lean();
  // (an attempt marked "expired" by a newer start of the same minute is open again – it IS the new attempt)
  if (existing?.status === "expired") await Payment.updateOne({ _id: existing._id, status: "expired" }, { $set: { status: "created" } });
  if (existing) return { url: existing.checkoutUrl, paymentId: String(existing._id), mode: existing.mode, expiresAt: existing.expiresAt };
  await Payment.create({
    _id: paymentId,
    ...fields,
    provider: "mollie",
    checkoutSessionId: mollie.id,
    amountCents,
    currency: "EUR",
    status: "created",
    checkoutUrl: mollie.url,
    mode,
    expiresAt: mollie.expiresAt,
  });
  return { url: mollie.url, paymentId: String(paymentId), mode, expiresAt: mollie.expiresAt };
};

const serviceTitle = (booking) => {
  const service = findService(booking.serviceId);
  return (booking.locale === "de" || !booking.locale ? service?.name : service?.nameEn) ?? "Cleaning";
};

const createMollieCheckoutForBooking = async (booking, customerId, amountCents) => {
  // Reuse a still-open payment (double clicks / reloads) – never across modes
  const open = await Payment.findOne({
    booking: booking._id,
    purpose: "booking",
    provider: "mollie",
    status: "created",
    mode: paypalMode(),
    amountCents,
    expiresAt: { $gt: new Date(Date.now() + 2 * 60 * 1000) },
  }).sort({ createdAt: -1 });
  let url = open?.checkoutUrl;
  let sessionId = open?.checkoutSessionId;
  let mode = open?.mode;
  if (!url) {
    const appointment = `${new Date(booking.preferredDate).toLocaleDateString("de-DE", { timeZone: "UTC" })}, ${slotLabel(booking.slot, booking.slotEnd)}`;
    const started = await startMolliePayment({
      fields: { purpose: "booking", booking: booking._id, customer: customerId },
      amountCents,
      description: `${serviceTitle(booking)} – ${booking.reference} – ${appointment}`,
      locale: booking.locale || "de",
      metadata: { bookingId: String(booking._id), reference: booking.reference },
      cancelPath: `/zahlung/${booking._id}?abgebrochen=1`,
      idempotencyKey: `booking-${booking._id}-${amountCents}-${Math.floor(Date.now() / 60000)}`,
    });
    url = started.url;
    mode = started.mode;
    sessionId = (await Payment.findById(started.paymentId).select("checkoutSessionId").lean())?.checkoutSessionId;
  }

  booking.set("payment.method", "mollie");
  booking.set("payment.mode", mode);
  booking.set("payment.amountCents", amountCents);
  booking.set("payment.checkoutSessionId", sessionId);
  if (!booking.payment?.status) booking.set("payment.status", "unpaid");
  if (booking.status === "payment_pending") {
    const minHold = new Date(Date.now() + OPERATIONS.holdMinutes * 60 * 1000);
    if (!booking.holdExpiresAt || booking.holdExpiresAt < minHold) booking.holdExpiresAt = minHold;
  }
  return { url, reused: Boolean(open) };
};

const createStripeCheckout = async (booking, customerId, amountCents) => {
  const stripe = getStripe();

  // Reuse a still-open session (double clicks / reloads)
  const openPayment = await Payment.findOne({
    booking: booking._id,
    purpose: "booking",
    provider: "stripe",
    status: "created",
    amountCents,
    expiresAt: { $gt: new Date(Date.now() + 2 * 60 * 1000) },
  }).sort({ createdAt: -1 });

  if (openPayment?.checkoutUrl) {
    return { url: openPayment.checkoutUrl, reused: true };
  }

  const siteUrl = getSiteUrl();
  const service = findService(booking.serviceId);
  const locale = booking.locale || "de";
  const expiresAt = new Date(Date.now() + CHECKOUT_LIFETIME_MINUTES * 60 * 1000 + 30 * 1000);
  const appointment = `${new Date(booking.preferredDate).toLocaleDateString("de-DE", {
    timeZone: "UTC",
  })}, ${slotLabel(booking.slot, booking.slotEnd)}`;

  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      locale: STRIPE_LOCALES[locale] ?? "auto",
      customer_email: booking.customerDetails.email,
      client_reference_id: String(booking._id),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: amountCents,
            product_data: {
              name: `${(locale === "de" ? service?.name : service?.nameEn) ?? "Cleaning"} – ${booking.reference}`,
              description: `${appointment} · ${booking.customerDetails.postcode} Berlin`,
            },
          },
        },
      ],
      metadata: { bookingId: String(booking._id), reference: booking.reference },
      payment_intent_data: {
        metadata: { bookingId: String(booking._id), reference: booking.reference },
      },
      success_url: `${siteUrl}/zahlung/erfolg?booking=${booking._id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/zahlung/${booking._id}?abgebrochen=1`,
      expires_at: Math.floor(expiresAt.getTime() / 1000),
    },
    { idempotencyKey: `checkout-${booking._id}-${amountCents}-${Math.floor(Date.now() / 60000)}` }
  );

  await Payment.updateOne(
    { checkoutSessionId: session.id },
    {
      $setOnInsert: {
        booking: booking._id,
        customer: customerId,
        checkoutSessionId: session.id,
        amountCents,
        currency: "EUR",
        status: "created",
        checkoutUrl: session.url,
        expiresAt,
      },
    },
    { upsert: true }
  );

  booking.set("payment.method", "stripe");
  booking.set("payment.amountCents", amountCents);
  booking.set("payment.checkoutSessionId", session.id);
  if (!booking.payment?.status) booking.set("payment.status", "unpaid");

  // Keep the slot at least until the checkout can no longer be completed
  if (booking.status === "payment_pending") {
    const minHold = new Date(Date.now() + OPERATIONS.holdMinutes * 60 * 1000);
    if (!booking.holdExpiresAt || booking.holdExpiresAt < minHold) {
      booking.holdExpiresAt = minHold;
    }
  }

  return { url: session.url, reused: false };
};

/**
 * Generic Stripe Checkout session (used for gift card purchases).
 * Returns { sessionId, url, expiresAt }.
 */
export const createStripeSession = async ({ amountCents, name, description, email, locale = "de", metadata, successUrl, cancelUrl, idempotencyKey }) => {
  const stripe = getStripe();
  const expiresAt = new Date(Date.now() + CHECKOUT_LIFETIME_MINUTES * 60 * 1000 + 30 * 1000);
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      locale: STRIPE_LOCALES[locale] ?? "auto",
      customer_email: email,
      line_items: [
        {
          quantity: 1,
          price_data: { currency: "eur", unit_amount: amountCents, product_data: { name, description } },
        },
      ],
      metadata,
      payment_intent_data: { metadata },
      success_url: successUrl,
      cancel_url: cancelUrl,
      expires_at: Math.floor(expiresAt.getTime() / 1000),
    },
    { idempotencyKey }
  );
  return { sessionId: session.id, url: session.url, expiresAt };
};

/** Best-effort: close open checkout sessions of a booking (e.g. on cancel) */
export const expireOpenCheckouts = async (bookingId) => {
  const open = await Payment.find({ booking: bookingId, status: "created" });
  for (const payment of open) {
    // PayPal orders cannot be voided before approval; our capture endpoint
    // refuses expired payments, so marking them is enough.
    if (payment.provider === "stripe" && isPaymentConfigured()) {
      try {
        await getStripe().checkout.sessions.expire(payment.checkoutSessionId);
      } catch {
        /* already completed/expired – ignore */
      }
    }
    payment.status = "expired";
    await payment.save();
  }
};

/** Amount of a payment that can still be refunded */
export const refundableCents = (payment) => Math.max(0, (payment?.amountCents ?? 0) - (payment?.refundedCents ?? 0));

/**
 * Refund one paid Payment at its provider – fully (default) or partially
 * (`amountCents` ≤ remaining) – and record it (cumulative `refundedCents`,
 * one `refunds[]` entry per refund). Throws on provider errors or a bad amount.
 * Returns the provider refund id.
 */
export const refundPaymentRecord = (payment, { amountCents, reason = "", by } = {}) =>
  // One refund per payment at a time (payment audit): two parallel refunds
  // used to both reach the provider while only one was recorded (VersionError).
  withLock(`refund:${payment._id}`, async () => {
    const fresh = (await Payment.findById(payment._id)) ?? payment;
    const remaining = refundableCents(fresh);
    const amount = amountCents ?? remaining;
    if (!["paid", "partially_refunded"].includes(fresh.status) || !Number.isInteger(amount) || amount < 1 || amount > remaining) {
      throw Object.assign(httpError(422, `The refund amount must be between 0.01 € and ${(remaining / 100).toFixed(2)} €.`), { code: "REFUND_TOO_HIGH", remainingCents: remaining });
    }
    const attempt = (fresh.refunds?.length ?? 0) + 1;
    const partial = amount < (fresh.amountCents ?? 0);
    const requestKey = attempt === 1 && !partial ? `refund-${fresh._id}` : `refund-${fresh._id}-${attempt}-${amount}`;

    let refundId;
    if (fresh.provider === "mollie") {
      refundId = await refundMolliePayment(fresh.paymentIntentId || fresh.checkoutSessionId, {
        amountCents: amount,
        description: reason,
        idempotencyKey: requestKey,
        mode: fresh.mode === "live" ? "live" : "sandbox",
      });
    } else if (fresh.provider === "paypal") {
      refundId = await refundPayPalCapture(fresh.paymentIntentId, fresh._id, { ...(partial && { amountCents: amount }), requestKey });
    } else {
      const refund = await getStripe().refunds.create(
        { payment_intent: fresh.paymentIntentId, ...(partial && { amount }) },
        { idempotencyKey: requestKey }
      );
      refundId = refund.id;
    }
    const now = new Date();
    const refundedCents = (fresh.refundedCents ?? 0) + amount;
    const updated = await Payment.findOneAndUpdate(
      { _id: fresh._id },
      {
        $inc: { refundedCents: amount },
        $push: { refunds: { amountCents: amount, reason, refundId, at: now, by } },
        $set: { status: refundedCents >= fresh.amountCents ? "refunded" : "partially_refunded", refundedAt: now, refundId },
      },
      { returnDocument: "after" }
    );
    // Fiduxa Rewards: points of the cleaning follow the refund (never blocks the refund)
    if (updated?.purpose === "booking" && updated.booking) {
      try {
        const { syncPointsAfterRefund } = await import("./rewards.service.js");
        await syncPointsAfterRefund(updated.booking);
      } catch (error) {
        console.error(`Rewards refund sync failed for payment ${updated._id}:`, error.message);
      }
    }
    // Keep the caller's document in step (it reads status / refundedCents next)
    if (updated) {
      const values = updated.toObject({ depopulate: true });
      if (typeof payment.init === "function") payment.init(values);
      else Object.assign(payment, values);
    }
    return refundId;
  });

/** Booking payment status after a refund on its payment record */
export const bookingRefundStatus = (payment) => (payment.status === "refunded" ? "refunded" : "partially_refunded");

/**
 * Refund the paid payment of a booking (Stripe or PayPal) – fully, or
 * `amountCents` of it (e.g. paid − cancellation fee).
 * Returns true on success, false if nothing to refund or the provider failed.
 */
export const refundBookingPayment = async (booking, { amountCents, reason, by } = {}) => {
  const payment = await Payment.findOne({ booking: booking._id, purpose: { $nin: ["adjustment", "tip"] }, status: { $in: ["paid", "partially_refunded"] } }).sort({ paidAt: -1 });
  if (!payment?.paymentIntentId) return false;
  const configured =
    payment.provider === "mollie"
      ? isMollieConfigured(payment.mode === "live" ? "live" : "sandbox")
      : payment.provider === "paypal"
        ? isPayPalConfigured()
        : isPaymentConfigured();
  if (!configured) return false;

  try {
    await refundPaymentRecord(payment, { amountCents, reason, by });

    booking.set("payment.status", bookingRefundStatus(payment));
    booking.set("payment.refundedAt", payment.refundedAt);
    return true;
  } catch (error) {
    console.error(`Automatic refund failed for ${booking.reference}:`, error.message);
    return false;
  }
};

/**
 * Pay link for a price adjustment (difference after an edit / duration review
 * of an already paid booking): Stripe Checkout or PayPal order over exactly
 * `deltaCents`, recorded as a Payment with purpose "adjustment".
 * Returns { url, paymentId, provider }. Does NOT save the booking.
 */
export const createAdjustmentCheckout = async (booking, adjustment, { method } = {}) => {
  const chosen = pickMethod(method ?? booking.payment?.method);
  if (!chosen) throw httpError(503, "Online payment is not configured yet. Please contact us to pay by invoice.");
  const amountCents = adjustment.deltaCents;
  if (!Number.isInteger(amountCents) || amountCents < 50) {
    throw httpError(409, "There is no payable amount for this adjustment. Please contact us.");
  }

  // Reuse a still-open pay link
  const open = await Payment.findOne({
    purpose: "adjustment",
    adjustment: adjustment._id,
    status: "created",
    expiresAt: { $gt: new Date(Date.now() + 2 * 60 * 1000) },
  }).sort({ createdAt: -1 });
  if (open?.checkoutUrl) return { url: open.checkoutUrl, paymentId: open._id, provider: open.provider, reused: true };

  const siteUrl = getSiteUrl();
  const locale = booking.locale || "de";
  const service = findService(booking.serviceId);
  const name = `${(locale === "de" ? service?.name : service?.nameEn) ?? "Cleaning"} – ${booking.reference} – ${locale === "de" ? "Nachzahlung" : locale === "pl" ? "Dopłata" : "Additional payment"}`;
  const description = String(adjustment.reason || "").slice(0, 120);
  const successUrl = `${siteUrl}/konto/buchungen/${booking._id}?adjustment=paid`;
  const cancelUrl = `${siteUrl}/konto/buchungen/${booking._id}?adjustment=open`;
  const metadata = { bookingId: String(booking._id), reference: booking.reference, adjustmentId: String(adjustment._id), purpose: "adjustment" };

  if (chosen === "mollie") {
    const started = await startMolliePayment({
      fields: { purpose: "adjustment", adjustment: adjustment._id, booking: booking._id, customer: booking.customer },
      amountCents,
      description: `${name}${description ? ` – ${description}` : ""}`,
      locale,
      metadata: { bookingId: String(booking._id), reference: booking.reference, adjustmentId: String(adjustment._id) },
      cancelPath: `/konto/buchungen/${booking._id}?adjustment=open`,
      idempotencyKey: `adjustment-${adjustment._id}-${Math.floor(Date.now() / 60000)}`,
    });
    return { url: started.url, paymentId: started.paymentId, provider: "mollie", reused: false };
  }

  let sessionId;
  let url;
  let expiresAt;
  let mode = null;
  if (chosen === "paypal") {
    const order = await createPayPalOrder({
      referenceId: String(booking._id),
      invoiceId: `${booking.reference}-ADJ-${Date.now().toString(36)}`,
      description: `${name} – ${description}`.slice(0, 127),
      amountCents,
      locale,
      returnUrl: `${siteUrl}/zahlung/paypal?booking=${booking._id}&adjustment=${adjustment._id}`,
      cancelUrl,
      requestKey: `adjustment-${adjustment._id}-${Math.floor(Date.now() / 60000)}`,
    });
    sessionId = order.orderId;
    url = order.url;
    mode = order.mode;
    expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  } else {
    const session = await createStripeSession({
      amountCents,
      name,
      description: description || name,
      email: booking.customerDetails.email,
      locale,
      metadata,
      successUrl,
      cancelUrl,
      idempotencyKey: `adjustment-${adjustment._id}-${Math.floor(Date.now() / 60000)}`,
    });
    sessionId = session.sessionId;
    url = session.url;
    expiresAt = session.expiresAt;
  }

  const payment = await Payment.findOneAndUpdate(
    { checkoutSessionId: sessionId },
    {
      $setOnInsert: {
        purpose: "adjustment",
        adjustment: adjustment._id,
        booking: booking._id,
        customer: booking.customer,
        provider: chosen,
        checkoutSessionId: sessionId,
        amountCents,
        currency: "EUR",
        status: "created",
        checkoutUrl: url,
        mode,
        expiresAt,
      },
    },
    { upsert: true, returnDocument: "after" }
  );
  return { url, paymentId: payment._id, provider: chosen, reused: false };
};
