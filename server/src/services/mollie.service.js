// Mollie Payments API v2 (hosted checkout). Customers pay on Mollie's page
// (card, Apple Pay, SEPA … whatever is enabled in the Mollie dashboard);
// Mollie then calls our webhook with the payment id and redirects the
// customer to /zahlung/mollie. We NEVER trust the webhook body or the
// redirect: the payment is always re-read from Mollie (status, amount).
//
// Keys: MOLLIE_LIVE_KEY (live_…) = real money, MOLLIE_DEMO_KEY (test_…) =
// Mollie test mode. The admin switch (Admin → Zahlungen, paypal-mode.js –
// historical name, it is the platform's payment mode) picks the key for new
// payments; every Payment remembers its mode, so status reads and refunds
// always use the key the payment was created with.
import { httpError } from "../utils/helpers.js";
import { logger } from "../utils/logger.js";
import { paypalMode } from "./paypal-mode.js";

export const MOLLIE_PAYMENT_LIFETIME_MINUTES = 30;
const MOLLIE_LOCALES = { de: "de_DE", en: "en_US", pl: "pl_PL" };

/** API key for a mode: "live" → MOLLIE_LIVE_KEY, "sandbox" → MOLLIE_DEMO_KEY */
export const mollieKey = (mode = paypalMode()) => {
  const key = mode === "live" ? process.env.MOLLIE_LIVE_KEY : process.env.MOLLIE_DEMO_KEY;
  if (!key) return null;
  // A key of the wrong kind is never used (test key as "live" would fake real payments)
  if (mode === "live" ? !key.startsWith("live_") : !key.startsWith("test_")) return null;
  return key;
};

export const isMollieConfigured = (mode = paypalMode()) => Boolean(mollieKey(mode));

const apiBase = () => (process.env.MOLLIE_API_BASE || "https://api.mollie.com").replace(/\/$/, "");

export const centsToValue = (cents) => (cents / 100).toFixed(2);
export const valueToCents = (value) => Math.round(Number(value) * 100);

const mollieError = (message, extra = {}) => Object.assign(new Error(message), { mollie: true, ...extra });

/** Low-level request. Throws errors with `error.mollie = true` (502 for the caller). */
export const mollieRequest = async (method, path, body, { mode = paypalMode(), idempotencyKey } = {}) => {
  const key = mollieKey(mode);
  if (!key) throw httpError(503, "Online payment is not configured yet. Please contact us.");
  let response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw mollieError(`Mollie unreachable: ${error.message}`);
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    // Never log the key; Mollie's error body has title/detail/field only
    logger.warn({ status: response.status, path, title: data?.title, detail: data?.detail, field: data?.field }, "Mollie API error");
    throw mollieError(`Mollie ${response.status}: ${data?.detail ?? data?.title ?? "error"}`, { status: response.status, field: data?.field });
  }
  return data;
};

/** Webhook URL only when Mollie can reach it (https, not localhost) */
export const mollieWebhookUrl = (siteUrl) => {
  if (process.env.MOLLIE_WEBHOOK_URL) return process.env.MOLLIE_WEBHOOK_URL;
  try {
    const url = new URL(siteUrl);
    if (url.protocol !== "https:" || ["localhost", "127.0.0.1"].includes(url.hostname)) return null;
    return `${url.origin}/api/v1/payments/mollie/webhook`;
  } catch {
    return null;
  }
};

/**
 * Create a Mollie payment. Returns { id, url, mode, expiresAt }.
 * `redirectUrl` must contain our own Payment id – Mollie does not append anything.
 */
export const createMolliePayment = async ({ amountCents, description, redirectUrl, cancelUrl, webhookUrl, locale = "de", metadata, idempotencyKey, mode = paypalMode() }) => {
  if (!Number.isInteger(amountCents) || amountCents < 50) throw httpError(409, "There is no payable amount. Please contact us.");
  const data = await mollieRequest(
    "POST",
    "/v2/payments",
    {
      amount: { currency: "EUR", value: centsToValue(amountCents) },
      description: String(description || "Fiduxa").slice(0, 255),
      redirectUrl,
      ...(cancelUrl && { cancelUrl }),
      ...(webhookUrl && { webhookUrl }),
      locale: MOLLIE_LOCALES[locale] ?? "de_DE",
      ...(metadata && { metadata }),
    },
    { mode, idempotencyKey }
  );
  const url = data?._links?.checkout?.href;
  if (!data?.id || !url) throw mollieError("Mollie returned no checkout link");
  const expiresAt = data.expiresAt ? new Date(data.expiresAt) : new Date(Date.now() + MOLLIE_PAYMENT_LIFETIME_MINUTES * 60 * 1000);
  return { id: data.id, url, mode, expiresAt };
};

/**
 * Current state of a Mollie payment, normalised:
 * { status: "open"|"pending"|"authorized"|"paid"|"failed"|"canceled"|"expired", amountCents, currency, refundedCents, method }
 */
export const getMolliePayment = async (molliePaymentId, mode = paypalMode()) => {
  if (!/^tr_[A-Za-z0-9]+$/.test(String(molliePaymentId))) throw mollieError("Invalid Mollie payment id");
  const data = await mollieRequest("GET", `/v2/payments/${encodeURIComponent(molliePaymentId)}`, undefined, { mode });
  return {
    id: data.id,
    status: data.status,
    amountCents: valueToCents(data.amount?.value),
    currency: data.amount?.currency,
    refundedCents: data.amountRefunded ? valueToCents(data.amountRefunded.value) : 0,
    method: data.method ?? null,
    mode: data.mode === "live" ? "live" : "sandbox",
  };
};

/** Refund (fully when `amountCents` is omitted). Returns the Mollie refund id. */
export const refundMolliePayment = async (molliePaymentId, { amountCents, totalCents, description, idempotencyKey, mode = paypalMode() } = {}) => {
  const amount = amountCents ?? totalCents;
  if (!Number.isInteger(amount) || amount < 1) throw mollieError("Invalid refund amount");
  const data = await mollieRequest(
    "POST",
    `/v2/payments/${encodeURIComponent(molliePaymentId)}/refunds`,
    { amount: { currency: "EUR", value: centsToValue(amount) }, ...(description && { description: String(description).slice(0, 140) }) },
    { mode, idempotencyKey }
  );
  if (!data?.id) throw mollieError("Mollie returned no refund id");
  return data.id;
};
