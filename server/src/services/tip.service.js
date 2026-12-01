// Tips for the cleaner after a completed job.
//   customer: start (Tip + Mollie payment) → pay at Mollie → webhook / return page settle it
//   (legacy PayPal: approve at PayPal → capture on the return page)
//   cleaner:  100 % of the tip, paid with the next regular monthly payout
//             (payout.service settleWorker claims pending tips with the jobs)
// Tips are not Fiduxa revenue: they never touch booking pricing or workerPayout.
// Demo (sandbox) money never becomes cleaner pay: payout.status stays "none".
import Booking from "../models/booking.model.js";
import Payment from "../models/payment.model.js";
import Tip from "../models/tip.model.js";
import User from "../models/user.model.js";
import { OPERATIONS, TIPS } from "../config/pricing.js";
import { DAY_MS, httpError } from "../utils/helpers.js";
import { withLock } from "../utils/lock.js";
import { getSiteUrl } from "../utils/site-url.js";
import { availableMethods, startMolliePayment } from "./payment.service.js";
import { capturePayPalOrder, createPayPalOrder, ORDER_LIFETIME_MINUTES } from "./paypal.service.js";
import { isDemoPaymentMode } from "./paypal-mode.js";
import { displayPayoutStatus, payoutDueAt } from "./payout.service.js";
import { recordAudit } from "./audit.service.js";
import { trySend } from "./email.service.js";
import { sendTipReceivedEmail } from "./tip-email.service.js";

export const allowedTipAmount = (cents) => Number.isInteger(cents) && cents >= TIPS.minCents && cents <= TIPS.maxCents;

export const tipConfig = () => ({
  enabled: TIPS.enabled && availableMethods().some((m) => m === "mollie" || m === "paypal"),
  presetAmountsCents: TIPS.presetAmountsCents,
  minCents: TIPS.minCents,
  maxCents: TIPS.maxCents,
});

/** A tip can be given: completed job with a cleaner, inside the tip window */
export const tipWindowOpen = (booking) =>
  booking.status === "completed" &&
  Boolean(booking.assignedWorker) &&
  Date.now() - new Date(booking.job?.completedAt ?? booking.updatedAt).getTime() <= TIPS.windowDays * DAY_MS;

/** What the customer sees on the booking page */
export const customerTipView = (tip) =>
  tip ? { id: tip._id, status: tip.status, amountCents: tip.amountCents, paidAt: tip.paidAt ?? null } : null;

/** { tip, canTip, config } for GET /customer/bookings/:id */
export const tipStateForBooking = async (booking) => {
  const tip = await Tip.findOne({ booking: booking._id }).lean();
  const config = tipConfig();
  const tipped = tip && tip.status !== "pending_payment";
  return {
    tip: tipped ? customerTipView(tip) : null,
    canTip: config.enabled && !tipped && tipWindowOpen(booking),
    tipOptions: config,
  };
};

/**
 * Start a tip: create (or update the open) Tip of the booking and a PayPal
 * order over exactly that amount. Returns { url, tip }.
 * One tip per booking: a paid tip → 409.
 */
export const startTip = async ({ booking, customer, amountCents }) => {
  if (!TIPS.enabled) throw httpError(503, "Tips are not available at the moment.");
  if (!allowedTipAmount(amountCents)) {
    throw Object.assign(httpError(422, `Please choose a tip between ${(TIPS.minCents / 100).toFixed(2)} € and ${(TIPS.maxCents / 100).toFixed(2)} €.`), { code: "TIP_AMOUNT_INVALID" });
  }
  if (booking.status !== "completed" || !booking.assignedWorker) {
    throw Object.assign(httpError(409, "A tip can only be given after the cleaning has been completed."), { code: "TIP_NOT_COMPLETED" });
  }
  if (!tipWindowOpen(booking)) {
    throw Object.assign(httpError(409, "A tip can no longer be given for this booking."), { code: "TIP_WINDOW_CLOSED" });
  }
  const methods = availableMethods();
  const method = methods.includes("mollie") ? "mollie" : methods.includes("paypal") ? "paypal" : null;
  if (!method) {
    throw httpError(503, "Online payment is not configured yet. Please try again later.");
  }

  return withLock(`tip:${booking._id}`, async () => {
    let tip = await Tip.findOne({ booking: booking._id });
    if (tip && tip.status !== "pending_payment") {
      throw Object.assign(httpError(409, "You have already given a tip for this booking. Thank you!"), { code: "TIP_ALREADY_GIVEN" });
    }
    if (!tip) {
      tip = await Tip.create({ booking: booking._id, customer: customer._id, worker: booking.assignedWorker, amountCents });
    } else {
      tip.amountCents = amountCents;
      tip.worker = booking.assignedWorker;
    }
    // A new attempt replaces older open orders: they can no longer be captured,
    // so two approved orders can never both be charged.
    await Payment.updateMany({ purpose: "tip", tip: tip._id, status: "created" }, { $set: { status: "expired" } });

    const site = getSiteUrl();
    const locale = booking.locale || "de";
    const label = { de: "Trinkgeld", en: "Tip", pl: "Napiwek" }[locale] ?? "Trinkgeld";
    if (method === "mollie") {
      const started = await startMolliePayment({
        fields: { purpose: "tip", tip: tip._id, booking: booking._id, customer: customer._id },
        amountCents,
        description: `Fiduxa ${label} – ${booking.reference}`,
        locale,
        metadata: { tipId: String(tip._id), bookingId: String(booking._id), reference: booking.reference },
        cancelPath: `/konto/buchungen/${booking._id}?trinkgeld=abgebrochen#trinkgeld`,
        idempotencyKey: `tip-${tip._id}-${amountCents}-${Math.floor(Date.now() / 60000)}`,
      });
      tip.payment = started.paymentId;
      await tip.save();
      return { url: started.url, tip };
    }
    const { orderId, url, mode } = await createPayPalOrder({
      referenceId: String(tip._id),
      invoiceId: `${booking.reference}-TIP-${Date.now().toString(36)}`,
      description: `Fiduxa ${label} – ${booking.reference}`,
      amountCents,
      locale,
      returnUrl: `${site}/konto/buchungen/${booking._id}/trinkgeld`,
      cancelUrl: `${site}/konto/buchungen/${booking._id}?trinkgeld=abgebrochen#trinkgeld`,
      requestKey: `tip-${tip._id}-${amountCents}-${Math.floor(Date.now() / 60000)}`,
    });
    const payment = await Payment.findOneAndUpdate(
      { checkoutSessionId: orderId },
      {
        $set: { status: "created" },
        $setOnInsert: {
          purpose: "tip",
          tip: tip._id,
          booking: booking._id,
          customer: customer._id,
          provider: "paypal",
          checkoutSessionId: orderId,
          amountCents,
          currency: "EUR",
          checkoutUrl: url,
          mode,
          expiresAt: new Date(Date.now() + ORDER_LIFETIME_MINUTES * 60 * 1000),
        },
      },
      { upsert: true, returnDocument: "after" }
    );
    tip.payment = payment._id;
    await tip.save();
    return { url, tip };
  });
};

/**
 * Credit a paid tip payment to its Tip exactly once (atomic pending → paid).
 * Returns the Tip when it was credited now, null when it already was.
 */
export const creditTip = async (payment) => {
  const paidAt = payment.paidAt ?? new Date();
  const demo = isDemoPaymentMode(payment.mode);
  const tip = await Tip.findOneAndUpdate(
    { _id: payment.tip, status: "pending_payment" },
    {
      $set: {
        status: "paid",
        paidAt,
        amountCents: payment.amountCents,
        payment: payment._id,
        mode: payment.mode ?? null,
        demo,
        // Demo money never becomes cleaner pay
        "payout.status": demo ? "none" : "pending",
        "payout.dueAt": demo ? null : payoutDueAt(paidAt),
      },
    },
    { returnDocument: "after" }
  );
  if (!tip) return null;

  const [worker, booking] = await Promise.all([
    User.findById(tip.worker).select("name email preferredLanguage"),
    Booking.findById(tip.booking).select("reference"),
  ]);
  if (worker && booking && !demo) {
    await trySend("Tip received", () => sendTipReceivedEmail({ worker, tip, booking }));
  }
  await recordAudit({
    actor: tip.customer,
    action: "tip.paid",
    entityType: "Tip",
    entityId: tip._id,
    after: { booking: tip.booking, worker: tip.worker, amountCents: tip.amountCents, demo },
  });
  return tip;
};

/**
 * Capture an approved tip order (return page). Idempotent: an already paid
 * payment is never captured or credited again.
 * Returns { outcome: "paid"|"already_paid"|"pending", tip }.
 */
export const captureTip = async ({ booking, customerId, orderId }) =>
  withLock(`paypal:${orderId}`, async () => {
    const payment = await Payment.findOne({ purpose: "tip", booking: booking._id, customer: customerId, provider: "paypal", checkoutSessionId: orderId });
    if (!payment) throw httpError(404, "Payment not found.");
    const current = await Tip.findById(payment.tip);
    if (!current) throw httpError(404, "Payment not found.");

    if (["paid", "refunded", "partially_refunded"].includes(payment.status)) {
      // Paid earlier – make sure the tip is credited (e.g. a crash in between)
      if (payment.status === "paid") await creditTip(payment);
      return { outcome: "already_paid", tip: await Tip.findById(current._id) };
    }
    if (current.status !== "pending_payment") {
      throw Object.assign(httpError(409, "You have already given a tip for this booking. Thank you!"), { code: "TIP_ALREADY_GIVEN" });
    }
    if (!["created", "processing"].includes(payment.status)) {
      throw Object.assign(httpError(409, "This tip payment is no longer valid. You have not been charged."), { code: "TIP_PAYMENT_EXPIRED" });
    }

    const capture = await capturePayPalOrder(orderId);
    if (capture.status === "COMPLETED") {
      if (capture.amountCents !== payment.amountCents || capture.currency !== "EUR") {
        payment.status = "failed";
        payment.paymentIntentId = capture.captureId;
        payment.failureReason = `Amount mismatch: got ${capture.amountCents} ${capture.currency}`;
        await payment.save();
        throw httpError(409, "The payment could not be verified. Please contact us.");
      }
      payment.status = "paid";
      payment.paidAt = new Date();
      payment.paymentIntentId = capture.captureId;
      await payment.save();
      await creditTip(payment);
      return { outcome: "paid", tip: await Tip.findById(current._id) };
    }
    payment.paymentIntentId = capture.captureId;
    if (capture.status === "PENDING") {
      payment.status = "processing";
      await payment.save();
      return { outcome: "pending", tip: current };
    }
    payment.status = "failed";
    payment.failureReason = `PayPal status ${capture.status}`;
    await payment.save();
    throw Object.assign(httpError(402, "PayPal did not complete the payment. Please try again or choose another payment method."), { code: "PAYMENT_DECLINED" });
  });

/** Admin refund of a tip payment: only in full, never while it is being paid out */
export const assertTipRefundable = async (payment, amountCents) => {
  const tip = await Tip.findById(payment.tip).select("payout status");
  if (!tip) throw httpError(404, "Tip not found.");
  if (amountCents !== undefined && amountCents !== payment.amountCents - (payment.refundedCents ?? 0)) {
    throw Object.assign(httpError(422, "A tip can only be refunded in full."), { code: "TIP_REFUND_FULL_ONLY" });
  }
  if (tip.payout?.status === "processing") {
    throw Object.assign(httpError(409, "This tip is part of a payout in progress. Please try again once the payout is finished."), { code: "TIP_PAYOUT_PROCESSING" });
  }
  return tip;
};

/** After the refund: the tip no longer counts, and leaves the cleaner's pending payout */
export const markTipRefunded = async (payment) => {
  const now = new Date();
  await Tip.updateOne({ _id: payment.tip, "payout.status": { $in: ["none", "pending"] } }, { $set: { "payout.status": "cancelled" } });
  await Tip.updateOne({ _id: payment.tip }, { $set: { status: "refunded", refundedAt: now } });
};

// ---------------------------------------------------------------------------
// Cleaner statistics
// ---------------------------------------------------------------------------
const berlinMonth = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: OPERATIONS.timezone || "Europe/Berlin", year: "numeric", month: "2-digit" }).format(new Date(date)).slice(0, 7);

/** "YYYY-MM" keys of the last `n` months (Berlin), oldest first */
export const lastMonthKeys = (n = 12, now = new Date()) => {
  const [y, m] = berlinMonth(now).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const idx = y * 12 + (m - 1) - (n - 1 - i);
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
  });
};

/**
 * Tip statistics for the cleaner dashboard (real money only – demo tips and
 * refunded tips do not count): this month (total, tipping customers),
 * the last 12 months, open/paid-out amounts and the latest tips.
 */
export const workerTipStats = async (workerId, now = new Date()) => {
  const months = lastMonthKeys(12, now);
  const tips = await Tip.find({ worker: workerId, status: "paid", demo: { $ne: true } })
    .select("amountCents paidAt customer booking payout")
    .populate("booking", "reference serviceId preferredDate")
    .sort({ paidAt: -1 })
    .lean();

  const byMonth = new Map(months.map((k) => [k, { month: k, cents: 0, count: 0, customers: new Set() }]));
  for (const t of tips) {
    const row = byMonth.get(berlinMonth(t.paidAt));
    if (!row) continue;
    row.cents += t.amountCents;
    row.count += 1;
    row.customers.add(String(t.customer));
  }
  const history = [...byMonth.values()].map((r) => ({ month: r.month, cents: r.cents, count: r.count, customers: r.customers.size }));
  const current = history[history.length - 1];
  const sum = (pred) => tips.filter(pred).reduce((s, t) => s + t.amountCents, 0);

  return {
    thisMonth: { month: current.month, cents: current.cents, count: current.count, customers: current.customers },
    months: history,
    last12MonthsCents: history.reduce((s, r) => s + r.cents, 0),
    allTimeCents: sum(() => true),
    // Waiting for the next regular payout / already paid out
    openCents: sum((t) => ["pending", "processing"].includes(t.payout?.status)),
    paidOutCents: sum((t) => t.payout?.status === "paid"),
    recent: tips.slice(0, 20).map((t) => ({
      _id: t._id,
      amountCents: t.amountCents,
      paidAt: t.paidAt,
      reference: t.booking?.reference ?? "",
      serviceId: t.booking?.serviceId ?? "",
      date: t.booking?.preferredDate ?? null,
      dueAt: t.payout?.dueAt ?? null,
      payoutPaidAt: t.payout?.paidAt ?? null,
      status: displayPayoutStatus(t.payout) ?? "pending",
    })),
  };
};
