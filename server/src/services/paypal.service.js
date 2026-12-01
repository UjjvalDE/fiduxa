// PayPal Orders v2 (REST, no SDK).
//   mode "live"    → live API with PAYPAL_CLIENT_ID + PAYPAL_SECRET_KEY (real money)
//   mode "sandbox" → sandbox API with PAYPALAPIKEY + PAYPALSECRET_KEY (demo money)
// The current mode comes from paypal-mode.js (admin switch, else PAYPAL_MODE).
// Capture/refund use the mode stored on the Payment, never the current switch.
import Payment from "../models/payment.model.js";
import { findService } from "../data/catalogue.js";
import { OPERATIONS } from "../config/pricing.js";
import { httpError, slotLabel } from "../utils/helpers.js";
import { paypalKeysConfigured as keysConfigured, paypalMode } from "./paypal-mode.js";

const LOCALES = { de: "de-DE", en: "en-GB", pl: "pl-PL" };
export const ORDER_LIFETIME_MINUTES = 30;

export const isPayPalLive = (mode = paypalMode()) => mode === "live";

/**
 * Dev/test PayPal approval simulator. Allowed ONLY when NODE_ENV is
 * "development" or "test" AND PAYPAL_SIMULATE=true, never with live keys and
 * never when DEPLOY_ENV/APP_ENV says production or staging.
 */
export const isPayPalSimulationAllowed = () => {
  if (!["development", "test"].includes(process.env.NODE_ENV)) return false;
  if (process.env.PAYPAL_SIMULATE !== "true") return false;
  if (isPayPalLive()) return false;
  const deploy = `${process.env.DEPLOY_ENV ?? ""} ${process.env.APP_ENV ?? ""}`.toLowerCase();
  if (/prod|staging/.test(deploy)) return false;
  return true;
};
export const SIMULATED_CAPTURE_PREFIX = "SIMCAP-";

const credentials = (mode = paypalMode()) =>
  isPayPalLive(mode)
    ? { id: process.env.PAYPAL_CLIENT_ID, secret: process.env.PAYPAL_SECRET_KEY }
    : { id: process.env.PAYPALAPIKEY, secret: process.env.PAYPALSECRET_KEY };

export const isPayPalConfigured = (mode = paypalMode()) => keysConfigured(mode);

const apiBase = (mode = paypalMode()) =>
  (process.env.PAYPAL_API_BASE ||
    (isPayPalLive(mode) ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com")
  ).replace(/\/$/, "");

const tokens = new Map(); // mode → { value, expiresAt }

const accessToken = async (mode = paypalMode()) => {
  if (!isPayPalConfigured(mode)) throw httpError(503, "PayPal is not configured.");
  const cachedToken = tokens.get(mode);
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;

  const res = await fetch(`${apiBase(mode)}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${credentials(mode).id}:${credentials(mode).secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw Object.assign(new Error(`PayPal auth failed (${res.status})`), { paypal: true });
  const body = await res.json();
  tokens.set(mode, { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 });
  return body.access_token;
};

/** Call the PayPal API (in `mode`, default: the current switch). Returns { status, body }. */
const REQUEST_TIMEOUT_MS = 30_000;

export const paypalRequest = async (method, path, body, requestId, mode = paypalMode()) => {
  let res;
  try {
    res = await fetch(`${apiBase(mode)}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await accessToken(mode)}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(requestId && { "PayPal-Request-Id": requestId }),
      },
      body: body ? JSON.stringify(body) : undefined,
      // A hanging PayPal call must not hold the request (and its lock) forever;
      // retries are safe – every money call carries a PayPal-Request-Id.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.paypal || error?.status) throw error;
    throw Object.assign(new Error(`PayPal request failed: ${error?.name ?? "Error"} ${error?.message ?? ""}`.trim()), { paypal: true });
  }
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
};

const paypalError = (label, response) =>
  Object.assign(new Error(`${label}: ${response.status} ${response.body?.name ?? ""} ${response.body?.details?.[0]?.issue ?? ""}`.trim()), {
    paypal: true,
    issue: response.body?.details?.[0]?.issue,
  });

export const centsToValue = (cents) => (cents / 100).toFixed(2);

/**
 * Create a PayPal order in the current mode. Returns { orderId, url, mode }.
 * Generic: used for bookings and gift card purchases.
 */
export const createPayPalOrder = async ({ referenceId, invoiceId, description, amountCents, locale = "de", returnUrl, cancelUrl, requestKey }) => {
  const mode = paypalMode();
  const response = await paypalRequest(
    "POST",
    "/v2/checkout/orders",
    {
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: referenceId,
          custom_id: referenceId,
          ...(invoiceId && { invoice_id: invoiceId }),
          description: String(description).slice(0, 127),
          amount: { currency_code: "EUR", value: centsToValue(amountCents) },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: "Fiduxa",
            locale: LOCALES[locale] ?? "de-DE",
            shipping_preference: "NO_SHIPPING",
            user_action: "PAY_NOW",
            return_url: returnUrl,
            cancel_url: cancelUrl,
          },
        },
      },
    },
    requestKey && `${requestKey}-${mode}`,
    mode
  );
  if (response.status >= 300) throw paypalError("PayPal order failed", response);
  const order = response.body;
  const url = order.links?.find((l) => l.rel === "payer-action" || l.rel === "approve")?.href;
  if (!url) throw paypalError("PayPal order without approval link", response);
  return { orderId: order.id, url, mode };
};

/**
 * Create (or reuse) a PayPal order for a booking. Returns { url, reused }.
 * Does NOT save the booking.
 */
export const createPayPalOrderForBooking = async (booking, customerId, { amountCents, siteUrl }) => {
  const open = await Payment.findOne({
    booking: booking._id,
    purpose: "booking",
    provider: "paypal",
    status: "created",
    mode: paypalMode(), // never reuse a demo order in live mode (or vice versa)
    amountCents,
    expiresAt: { $gt: new Date(Date.now() + 2 * 60 * 1000) },
  }).sort({ createdAt: -1 });
  if (open?.checkoutUrl) return { url: open.checkoutUrl, reused: true };

  const locale = booking.locale || "de";
  const service = findService(booking.serviceId);
  const appointment = `${new Date(booking.preferredDate).toLocaleDateString("de-DE", { timeZone: "UTC" })}, ${slotLabel(booking.slot, booking.slotEnd)}`;

  const { orderId, url, mode } = await createPayPalOrder({
    referenceId: String(booking._id),
    // Unique per attempt: PayPal refuses a second capture with the same invoice id
    invoiceId: `${booking.reference}-${Date.now().toString(36)}`,
    description: `${(locale === "de" ? service?.name : service?.nameEn) ?? "Cleaning"} – ${booking.reference} – ${appointment}`,
    amountCents,
    locale,
    returnUrl: `${siteUrl}/zahlung/paypal?booking=${booking._id}`,
    cancelUrl: `${siteUrl}/zahlung/${booking._id}?abgebrochen=1`,
    requestKey: `order-${booking._id}-${amountCents}-${Math.floor(Date.now() / 60000)}`,
  });

  await Payment.updateOne(
    { checkoutSessionId: orderId },
    {
      $setOnInsert: {
        purpose: "booking",
        booking: booking._id,
        customer: customerId,
        provider: "paypal",
        checkoutSessionId: orderId,
        amountCents,
        currency: "EUR",
        status: "created",
        checkoutUrl: url,
        mode,
        expiresAt: new Date(Date.now() + ORDER_LIFETIME_MINUTES * 60 * 1000),
      },
    },
    { upsert: true }
  );

  booking.set("payment.method", "paypal");
  booking.set("payment.mode", mode);
  booking.set("payment.amountCents", amountCents);
  booking.set("payment.checkoutSessionId", orderId);
  if (booking.status === "payment_pending") {
    const minHold = new Date(Date.now() + OPERATIONS.holdMinutes * 60 * 1000);
    if (!booking.holdExpiresAt || booking.holdExpiresAt < minHold) booking.holdExpiresAt = minHold;
  }

  return { url, reused: false };
};

/**
 * Capture an approved order. Returns { status: "COMPLETED"|"PENDING"|..., captureId, amountCents, currency }.
 */
export const capturePayPalOrder = async (orderId) => {
  if (isPayPalSimulationAllowed()) {
    const simulated = await Payment.findOne({ checkoutSessionId: orderId, provider: "paypal", simulatedApprovalAt: { $ne: null } }).lean();
    if (simulated) {
      return { status: "COMPLETED", captureId: `${SIMULATED_CAPTURE_PREFIX}${orderId}`, amountCents: simulated.amountCents, currency: simulated.currency || "EUR" };
    }
  }
  // The order lives in the PayPal system it was created in
  const mode = (await Payment.findOne({ checkoutSessionId: orderId }).select("mode").lean())?.mode ?? paypalMode();
  let response = await paypalRequest("POST", `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {}, `capture-${orderId}`, mode);

  if (response.status === 422 && response.body?.details?.[0]?.issue === "ORDER_ALREADY_CAPTURED") {
    response = await paypalRequest("GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`, undefined, undefined, mode);
  }
  if (response.status >= 300) throw paypalError("PayPal capture failed", response);

  const capture = response.body.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture) {
    return { status: response.body.status ?? "UNKNOWN", captureId: null, amountCents: null, currency: null };
  }
  return {
    status: capture.status,
    captureId: capture.id,
    amountCents: Math.round(Number(capture.amount?.value) * 100),
    currency: capture.amount?.currency_code,
  };
};

/**
 * Refund a capture – fully (no amount) or partially (`amountCents`).
 * `requestKey` makes repeated partial refunds distinct (default: one full refund per payment).
 * Returns the refund id.
 */
export const refundPayPalCapture = async (captureId, paymentId, { amountCents, requestKey } = {}) => {
  // Simulated capture (dev/test only): nothing exists at PayPal to refund
  if (String(captureId).startsWith(SIMULATED_CAPTURE_PREFIX)) {
    if (!isPayPalSimulationAllowed()) throw httpError(409, "Simulated PayPal payments cannot be refunded here.");
    return `SIMREF-${paymentId}-${Date.now().toString(36)}`;
  }
  const mode = (await Payment.findById(paymentId).select("mode").lean())?.mode ?? paypalMode();
  const response = await paypalRequest(
    "POST",
    `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
    amountCents != null ? { amount: { currency_code: "EUR", value: centsToValue(amountCents) } } : {},
    requestKey ?? `refund-${paymentId}`,
    mode
  );
  if (response.status >= 300) throw paypalError("PayPal refund failed", response);
  return response.body.id;
};

// ---------------------------------------------------------------------------
// Payouts API (cleaner settlements). Sandbox-tested; live needs PayPal's
// approval for Payouts on the business account.
// ---------------------------------------------------------------------------

/**
 * Send one payout to one receiver. `senderBatchId` doubles as the idempotency
 * key: PayPal rejects a second batch with the same sender_batch_id.
 * Returns { batchId, status } (status e.g. PENDING).
 */
export const createPayPalPayout = async ({ senderBatchId, receiverEmail, amountCents, note, currency = "EUR" }) => {
  // Cleaner payouts are real money: never sent from the demo (sandbox) mode
  if (paypalMode() !== "live" && process.env.NODE_ENV !== "test") {
    throw httpError(409, "PayPal payouts are switched off while payments are in demo mode. Switch payments to live first, or pay by bank transfer.");
  }
  const response = await paypalRequest("POST", "/v1/payments/payouts", {
    sender_batch_header: {
      sender_batch_id: senderBatchId,
      email_subject: "Deine Fiduxa-Auszahlung",
      email_message: "Danke für deine Arbeit bei Fiduxa!",
    },
    items: [
      {
        recipient_type: "EMAIL",
        receiver: receiverEmail,
        amount: { value: centsToValue(amountCents), currency },
        note: String(note || "Fiduxa Auszahlung").slice(0, 4000),
        sender_item_id: senderBatchId,
      },
    ],
  });
  if (response.status >= 300) throw paypalError("PayPal payout failed", response);
  return {
    batchId: response.body.batch_header?.payout_batch_id ?? null,
    status: response.body.batch_header?.batch_status ?? "PENDING",
  };
};

/**
 * Status of a payout batch → { status: "SUCCESS"|"DENIED"|"PENDING"|"PROCESSING"...,
 * itemId, transactionId, errorMessage }.
 */
export const getPayPalPayoutStatus = async (batchId, mode = paypalMode()) => {
  const response = await paypalRequest("GET", `/v1/payments/payouts/${encodeURIComponent(batchId)}`, undefined, undefined, mode);
  if (response.status >= 300) throw paypalError("PayPal payout lookup failed", response);
  const item = response.body.items?.[0];
  return {
    status: response.body.batch_header?.batch_status ?? "PENDING",
    itemStatus: item?.transaction_status ?? null,
    itemId: item?.payout_item_id ?? null,
    transactionId: item?.transaction_id ?? null,
    errorMessage: item?.errors?.message ?? "",
  };
};

// ---------------------------------------------------------------------------
// Webhooks: PayPal signs every notification; we let PayPal verify the
// transmission (headers + body) against our webhook id before trusting it.
// ---------------------------------------------------------------------------
const verifyIn = async (mode, headers, event, webhookId) => {
  if (!webhookId || !isPayPalConfigured(mode)) return false;
  const response = await paypalRequest(
    "POST",
    "/v1/notifications/verify-webhook-signature",
    {
      auth_algo: headers["paypal-auth-algo"],
      cert_url: headers["paypal-cert-url"],
      transmission_id: headers["paypal-transmission-id"],
      transmission_sig: headers["paypal-transmission-sig"],
      transmission_time: headers["paypal-transmission-time"],
      webhook_id: webhookId,
      webhook_event: event,
    },
    undefined,
    mode
  );
  return response.status < 300 && response.body?.verification_status === "SUCCESS";
};

/**
 * Live and demo PayPal each have their own webhook (PAYPAL_WEBHOOK_ID,
 * PAYPAL_WEBHOOK_ID_SANDBOX). `webhookId` (legacy) = the live one.
 * Returns the PayPal system that signed the event ("live" | "sandbox") or
 * null when the signature is not valid – the caller only lets an event touch
 * payments of that same mode (a demo event never settles a live payment).
 */
export const verifyPayPalWebhookSignature = async (headers, event, webhookId = process.env.PAYPAL_WEBHOOK_ID) => {
  if (await verifyIn("live", headers, event, webhookId)) return "live";
  if (await verifyIn("sandbox", headers, event, process.env.PAYPAL_WEBHOOK_ID_SANDBOX)) return "sandbox";
  // single-key setups (tests, older env): verify against the current mode
  const mode = paypalMode();
  if (mode !== "live" && (await verifyIn(mode, headers, event, webhookId))) return mode;
  return null;
};

/** Webhook configured at all (live and/or demo webhook id) */
export const isPayPalWebhookConfigured = () => Boolean(process.env.PAYPAL_WEBHOOK_ID || process.env.PAYPAL_WEBHOOK_ID_SANDBOX);

/**
 * Current state of an order's capture, read from PayPal (in the payment's
 * mode) – the source of truth for pending captures resolved by webhooks.
 * Returns { status, captureId, amountCents, currency }.
 */
export const getPayPalOrderCapture = async (orderId) => {
  const mode = (await Payment.findOne({ checkoutSessionId: orderId }).select("mode").lean())?.mode ?? paypalMode();
  const response = await paypalRequest("GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`, undefined, undefined, mode);
  if (response.status >= 300) throw paypalError("PayPal order lookup failed", response);
  const capture = response.body.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture) return { status: response.body.status ?? "UNKNOWN", captureId: null, amountCents: null, currency: null };
  return { status: capture.status, captureId: capture.id, amountCents: Math.round(Number(capture.amount?.value) * 100), currency: capture.amount?.currency_code };
};
