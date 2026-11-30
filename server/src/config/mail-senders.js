// SMTP senders. Two IONOS mailboxes share one SMTP server:
//   common  (SMTP_COMMON, e.g. support@…) – every normal mail
//   finance (SMTP_FIN,    e.g. billing@…) – invoices, payouts, fees, payment links
// One password for both (SMTP_PASSWORD; SMTP_FIN_PASSWORD overrides it for
// billing). The older single-mailbox names SMTP_USER / SMTP_PASS / SMTP_FROM
// still work. SMTP_COMMON_LOGIN: when support@ is only an alias, log in with
// this mailbox (e.g. billing@) and still send as SMTP_COMMON. IONOS only accepts a From address equal to the logged-in
// mailbox, so *_FROM is used only when it is a valid single address.
import nodemailer from "nodemailer";

export const FINANCE_TEMPLATES = new Set([
  "invoice", "payout", "cancellationFee", "paymentLink", "seriesPayment", "giftCardPurchase",
  // Customer money mails of price adjustments / paid extensions: pay links,
  // payment receipts and refunds (the cleaner copies extraTime.worker.* stay common)
  "priceAdjustment.pay", "priceAdjustment.paid", "priceAdjustment.refunded",
  "extraTime.approved", "extraTime.paid",
]);

const ADDRESS = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const formatFrom = (raw, user) => {
  const value = String(raw || "").trim();
  const bare = value.match(/<([^>]+)>/)?.[1]?.trim() ?? value;
  if (value && ADDRESS.test(bare)) return value.includes("<") ? value : `Fiduxa <${bare}>`;
  return user ? `Fiduxa <${user}>` : "";
};

export const resolveSender = (template = "") => {
  const env = process.env;
  const address = env.SMTP_COMMON || env.SMTP_USER || "";
  const common = {
    user: env.SMTP_COMMON_LOGIN || address,
    pass: env.SMTP_PASSWORD || env.SMTP_PASS || "",
    from: formatFrom(env.SMTP_COMMON_FROM || env.SMTP_FROM, address),
  };
  if (FINANCE_TEMPLATES.has(template) && env.SMTP_FIN) {
    const user = env.SMTP_FIN;
    return { kind: "finance", user, pass: env.SMTP_FIN_PASSWORD || common.pass, from: formatFrom(env.SMTP_FIN_FROM, user) };
  }
  return { kind: "common", ...common };
};

/** Nodemailer transport for a sender; throws "Missing email configuration" when incomplete. */
export const createSmtpTransport = (sender, extra = {}) => {
  const missing = [
    !process.env.SMTP_HOST && "SMTP_HOST",
    !process.env.SMTP_PORT && "SMTP_PORT",
    !sender.user && "SMTP_COMMON",
    !sender.pass && "SMTP_PASSWORD",
  ].filter(Boolean);
  if (missing.length) throw new Error(`Missing email configuration: ${missing.join(", ")}`);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user: sender.user, pass: sender.pass },
    ...extra,
  });
};
