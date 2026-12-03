// Recurring cleaning plans ("Putzplan"): a confirmed weekly / biweekly /
// monthly booking becomes a series; occurrences are created RECURRING.generateDaysAhead
// days ahead through the real pricing + slot reservation, paid per occurrence.
//
//   confirmBooking()  → ensureSeriesForBooking()   (once per first booking)
//   hourly job        → generateDueOccurrences()   (idempotent per series + date)
//   customer / admin  → pauseSeries / resumeSeries / endSeries / skipOccurrence
import mongoose from "mongoose";

import Booking from "../models/booking.model.js";
import BookingSeries from "../models/booking-series.model.js";
import AvailabilitySlot from "../models/availability-slot.model.js";
import { OPERATIONS, PRICING, RECURRING } from "../config/pricing.js";
import { createEstimate } from "./estimate.service.js";
import { pricingSnapshot, vatContained } from "./quote.service.js";
import { getSlotsForDate, reserveAndCreate } from "./availability.service.js";
import { cancelBooking, confirmBooking } from "./booking-lifecycle.service.js";
import { createCheckoutForBooking, isOnlinePaymentAvailable, pickMethod } from "./payment.service.js";
import { findWorkerConflict, offerJob } from "./job-dispatch.service.js";
import User from "../models/user.model.js";
import { jobMismatch } from "./worker-profile.service.js";
import { eligibilityProblem } from "./work-eligibility.service.js";
import { isPaused } from "./reliability.service.js";
import { sendAdminNotificationEmail, sendSeriesPaymentEmail, trySend } from "./email.service.js";
import { generateBookingReference } from "../utils/booking-reference.js";
import { DAY_MS, formatGermanDate, httpError, parseCalendarDate, slotStartInstant, slotStartTime, todayInBerlin } from "../utils/helpers.js";
import { withLock } from "../utils/lock.js";
import { isAutoMode } from "./assignment-mode.js";

export const INTERVAL_DAYS = { weekly: 7, biweekly: 14, monthly: 28 };

const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);

/** First date in the series rhythm strictly after `after` (default: today) */
export const nextDateAfter = (series, after = todayInBerlin()) => {
  const step = INTERVAL_DAYS[series.template.frequency] ?? 7;
  let next = new Date(series.nextDate);
  while (next.getTime() <= after.getTime()) next = addDays(next, step);
  return next;
};

const paymentMethodOf = (booking) => {
  const m = booking.payment?.method;
  if (m === "cash") return "cash";
  if (m === "stripe" || m === "paypal" || m === "mollie") return "online";
  // invoice, gift_card (one-off cover) and legacy records → invoice (confirmed, billed)
  return "invoice";
};

/**
 * Create the plan for a confirmed recurring booking – exactly once per
 * booking, whichever confirmation path ran (cash, invoice, payment webhook,
 * admin). Occurrences themselves never start a new plan.
 */
export const ensureSeriesForBooking = async (booking) => {
  if (!booking || booking.frequency === "one-time" || !INTERVAL_DAYS[booking.frequency]) return null;
  if (booking.series) return null; // an occurrence of an existing plan
  const existing = await BookingSeries.findOne({ createdFrom: booking._id });
  if (existing) return existing;

  const date = parseCalendarDate(booking.preferredDate);
  const startTime = slotStartTime(booking.slot);
  try {
    const series = await BookingSeries.create({
      customer: booking.customer,
      template: {
        serviceId: booking.serviceId,
        areaM2: booking.areaM2,
        condition: booking.condition,
        extras: booking.extras ?? [],
        notes: booking.notes ?? "",
        pets: Boolean(booking.pets),
        customerDetails: {
          name: booking.customerDetails.name,
          email: booking.customerDetails.email,
          phone: booking.customerDetails.phone,
          postcode: booking.customerDetails.postcode,
          address: booking.customerDetails.address,
          accessNotes: booking.customerDetails.accessNotes ?? "",
        },
        durationMinutes: booking.estimate?.durationMinutes ?? PRICING.minimumMinutes,
        startTime,
        weekday: date.getUTCDay(),
        frequency: booking.frequency,
        locale: booking.locale ?? "de",
        paymentMethod: paymentMethodOf(booking),
      },
      status: "active",
      preferredWorker: null,
      nextDate: addDays(date, INTERVAL_DAYS[booking.frequency]),
      createdFrom: booking._id,
      counters: { generated: 0, completed: 0 },
      ...(booking.testData && { testData: booking.testData }),
    });
    // The first booking is occurrence #0 of its plan
    await Booking.updateOne({ _id: booking._id, series: null }, { $set: { series: series._id, seriesIndex: 0 } });
    booking.series = series._id;
    booking.seriesIndex = 0;
    return series;
  } catch (error) {
    if (error.code === 11000) return BookingSeries.findOne({ createdFrom: booking._id }); // parallel confirm
    throw error;
  }
};

// ---------------------------------------------------------------------------
// Pricing of an occurrence: the real estimate (current rates, recurring
// discount of the plan's frequency), VAT contained – no promotions, no gift cards.
// ---------------------------------------------------------------------------
export const occurrenceQuote = (template) => {
  const estimate = createEstimate({
    serviceId: template.serviceId,
    areaM2: template.areaM2,
    condition: template.condition,
    frequency: template.frequency,
    extras: template.extras ?? [],
    durationMinutes: template.durationMinutes,
  });
  const totalCents = estimate.totalCents;
  return {
    estimate,
    currency: "EUR",
    lines: {
      labourCents: estimate.labourCents,
      extraFeesCents: estimate.extraFeesCents,
      subtotalCents: estimate.subtotalCents,
      recurringDiscountCents: estimate.discountCents,
      priceCents: totalCents,
      promotionDiscountCents: 0,
      totalCents,
      vatRate: PRICING.vatRate,
      vatCents: vatContained(totalCents),
      giftCardCents: 0,
      payableCents: totalCents,
    },
    promotion: null,
    giftCards: [],
  };
};

/** Preferred cleaner is active, eligible, not on holiday and has no overlapping job then */
const preferredWorkerCanTake = async (workerId, probe) => {
  const worker = await User.findOne({ _id: workerId, role: "worker", workerStatus: "approved", isActive: true })
    .select("role availability holidays reliability.pausedAt reliability.pausedUntil documents workEligibility nationality workerProfile.petsOk")
    .lean();
  if (!worker || isPaused(worker) || jobMismatch(worker, probe) || eligibilityProblem(worker, probe.preferredDate)) return false;
  return !(await findWorkerConflict(workerId, probe));
};

const noteProblem = async (series, date, reason, message = "") => {
  const previous = series.lastProblem;
  const same = previous && previous.reason === reason && previous.date && previous.date.getTime() === date.getTime();
  series.lastProblem = { date, reason, message: String(message).slice(0, 500), at: new Date() };
  await series.save();
  if (same) return; // admin already knows about this occurrence
  await trySend("Admin notification", () =>
    sendAdminNotificationEmail({
      subject: `Putzplan: Termin konnte nicht angelegt werden (${formatGermanDate(date)})`,
      lines: [
        `Kunde: ${series.template.customerDetails.name} (${series.template.customerDetails.email})`,
        `Plan: ${series.template.frequency}, ${series.template.startTime} Uhr, PLZ ${series.template.customerDetails.postcode}`,
        `Datum: ${formatGermanDate(date)}`,
        `Grund: ${reason}${message ? ` – ${message}` : ""}`,
        "Bitte Zeitfenster prüfen oder den Termin manuell anlegen.",
      ],
    })
  );
};

/**
 * Create ONE occurrence of a series on `date`. Returns the booking, or null
 * when nothing could be created (problem recorded on the series).
 * Must run inside the series lock.
 */
const createOccurrence = async (series, date, now, { startTime: chosenStart = null, requestedWorker = null, holdUntil = null, notify = true } = {}) => {
  const t = series.template;
  const index = (series.counters?.generated ?? 0) + 1;
  const start = chosenStart ?? t.startTime;

  // Idempotent: the position or the day already exists → only advance
  const duplicate = await Booking.findOne({
    series: series._id,
    $or: [{ seriesIndex: index }, { preferredDate: date, status: { $ne: "cancelled" } }],
  }).select("_id");
  if (duplicate) return { booking: null, advance: true };

  // The window of that day whose start matches the plan's start time
  const job = {
    serviceId: t.serviceId,
    extras: [...(t.extras ?? [])].sort(),
    postcode: t.customerDetails?.postcode ?? null,
    pets: Boolean(t.pets),
    // Customer chose "same cleaner": only times when THAT cleaner is free (as with cleaner codes)
    ...(requestedWorker && { requestedWorker: String(requestedWorker) }),
  };
  const options = await getSlotsForDate(date, t.durationMinutes, job);
  const option = options.find((o) => o.startTime === start);
  if (!option) {
    if (chosenStart) return { booking: null, advance: false, taken: true }; // customer pick: no admin alert
    const hasWindow = await AvailabilitySlot.exists({ date, active: true, capacity: { $gt: 0 } });
    await noteProblem(series, date, hasWindow ? "no_capacity" : "no_window", `${t.startTime} Uhr, ${t.durationMinutes} Min.`);
    return { booking: null, advance: false };
  }

  let quote;
  try {
    quote = occurrenceQuote(t);
  } catch (error) {
    await noteProblem(series, date, "pricing", error.message);
    return { booking: null, advance: false };
  }
  const estimate = quote.estimate;
  const payable = quote.lines.payableCents;
  // Production (NODE_ENV=production or PAYMENT_REQUIRE_ONLINE=1): an occurrence
  // is never confirmed unpaid "on invoice" – every non-cash plan pays each
  // occurrence online (also plans whose first booking was covered by a gift
  // card). Online payment down → no occurrence now, the office is told and the
  // next run tries again. Dev/test keep the invoice fallback.
  const requireOnline = process.env.NODE_ENV === "production" || process.env.PAYMENT_REQUIRE_ONLINE === "1";
  if (requireOnline && t.paymentMethod !== "cash" && payable >= 50 && !isOnlinePaymentAvailable()) {
    await noteProblem(series, date, "payment_unavailable", "Online-Zahlung nicht verfügbar – Termin wird beim nächsten Lauf erneut versucht");
    return { booking: null, advance: false };
  }
  const online = (t.paymentMethod === "online" || (requireOnline && t.paymentMethod !== "cash")) && isOnlinePaymentAvailable() && payable >= 50;
  const method = t.paymentMethod === "cash" ? "cash" : online ? pickMethod() ?? "invoice" : "invoice";
  const reference = await generateBookingReference();
  // Priority window only when the preferred cleaner can actually take the job –
  // otherwise nobody may accept it for priorityHours (a cleaner never gets two
  // overlapping jobs, see job-dispatch.service.js).
  // Auto mode: no priority window – the plan's cleaner is preferred by the
  // automatic assignment after confirmation (auto-assign.service.js)
  const priority =
    !isAutoMode() &&
    series.preferredWorker &&
    RECURRING.priorityHours > 0 &&
    (await preferredWorkerCanTake(series.preferredWorker, { _id: null, preferredDate: date, slot: t.startTime, pets: t.pets, estimate: { durationMinutes: estimate.durationMinutes } }));

  // Payment deadline: at most onlineHoldDays, and always 24 h before the start
  // (the cleaner must know in time); a customer paying right now gets the normal checkout hold
  const startsAt = slotStartInstant(date, start) ?? date;
  const holdExpiresAt = holdUntil ?? new Date(Math.max(now.getTime() + 60 * 60 * 1000, Math.min(now.getTime() + RECURRING.onlineHoldDays * DAY_MS, startsAt.getTime() - 24 * 3600e3)));

  const booking = await reserveAndCreate(
    { slotId: option.windowId, date, startTime: start, durationMinutes: estimate.durationMinutes, job: { ...job, customer: series.customer, series: series._id } },
    async (slot, { startTime, endTime }) => {
      const doc = new Booking({
        reference,
        customer: series.customer,
        serviceId: t.serviceId,
        areaM2: t.areaM2,
        condition: t.condition,
        frequency: t.frequency,
        extras: estimate.extras.map((e) => e.id),
        customerDetails: { ...t.customerDetails },
        preferredDate: date,
        slot: startTime,
        slotEnd: endTime,
        availabilitySlot: slot._id,
        notes: t.notes,
        pets: t.pets,
        estimate,
        pricing: pricingSnapshot(quote, []),
        locale: t.locale,
        series: series._id,
        seriesIndex: index,
        ...(requestedWorker && { requestedWorker }),
        consents: { earlyStartRequestedAt: series.createdAt ?? now },
        payment: { status: "unpaid", method, amountCents: payable, currency: "EUR" },
        holdExpiresAt: online ? holdExpiresAt : null,
        jobOffer: priority ? { priorityWorker: series.preferredWorker, priorityUntil: new Date(now.getTime() + RECURRING.priorityHours * 3600e3) } : {},
        ...(series.testData && { testData: series.testData }),
      });
      doc.setStatus("payment_pending", undefined, `Recurring plan – occurrence #${index}`);
      await doc.save();
      return doc;
    }
  );
  if (!booking) {
    if (chosenStart) return { booking: null, advance: false, taken: true };
    await noteProblem(series, date, "no_capacity", `${t.startTime} Uhr belegt`);
    return { booking: null, advance: false };
  }

  if (!online) {
    await confirmBooking(booking, {
      actorId: undefined,
      note: method === "cash" ? "Recurring plan – confirmed, cash after the cleaning" : "Recurring plan – confirmed, payment by invoice",
      paid: false,
    });
  } else {
    // Pay link: the slot is held RECURRING.onlineHoldDays; the hold-expiry job frees it otherwise
    let url = null;
    try {
      ({ url } = await createCheckoutForBooking(booking, series.customer, {}));
    } catch (error) {
      console.error(`Recurring checkout failed for ${booking.reference}:`, error.message);
    }
    // (the checkout may have extended the hold – keep the plan's deadline)
    booking.holdExpiresAt = holdExpiresAt;
    await booking.save();
    if (notify) await trySend("Series payment", () => sendSeriesPaymentEmail({ booking, url }));
    return { booking, advance: true, url };
  }
  return { booking, advance: true };
};

/**
 * Create the due occurrences of every active plan (hourly job; also used by
 * tests). Never throws for one broken plan – problems are recorded per series.
 */
export const generateDueOccurrences = async ({ now = new Date() } = {}) => {
  const today = todayInBerlin();
  const horizon = addDays(today, RECURRING.generateDaysAhead);
  const result = { created: 0, skipped: 0, problems: 0, reopened: 0 };

  // Paused plans whose pause has ended continue automatically
  await BookingSeries.updateMany(
    { status: "paused", pausedUntil: { $ne: null, $lte: today } },
    { $set: { status: "active", pausedUntil: null } }
  );

  const due = await BookingSeries.find({ status: "active", nextDate: { $lte: horizon } }).sort({ nextDate: 1 }).limit(500);
  for (const found of due) {
    try {
      await withLock(`series:${found._id}`, async () => {
        const series = await BookingSeries.findById(found._id);
        if (!series || series.status !== "active") return;
        const step = INTERVAL_DAYS[series.template.frequency] ?? 7;
        // At most a handful per run – a plan that was behind catches up over a few runs
        for (let guard = 0; guard < 4 && series.nextDate.getTime() <= horizon.getTime(); guard++) {
          const date = new Date(series.nextDate);
          if (date.getTime() <= today.getTime()) {
            // Bookings are possible from tomorrow – a missed day is skipped
            series.nextDate = addDays(date, step);
            result.skipped += 1;
            await series.save();
            continue;
          }
          const { booking, advance } = await createOccurrence(series, date, now);
          if (booking) {
            series.counters.generated = (series.counters.generated ?? 0) + 1;
            series.lastGeneratedDate = date;
            series.lastProblem = null;
            result.created += 1;
          }
          if (!advance) {
            result.problems += 1;
            break; // try again next run (window may be published later)
          }
          series.nextDate = addDays(date, step);
          await series.save();
        }
      });
    } catch (error) {
      console.error(`Recurring generation failed for series ${found._id}:`, error.message);
      result.problems += 1;
    }
  }

  // Priority window over → the job goes to the whole board (email once; board mode only)
  const released = isAutoMode() ? [] : await Booking.find({
    status: "confirmed",
    assignedWorker: null,
    "jobOffer.priorityUntil": { $ne: null, $lte: now },
    "assignment.offer.worker": null, // offered to one cleaner – they answer first
    preferredDate: { $gte: today },
    $expr: { $lt: ["$jobOffer.notifiedAt", "$jobOffer.priorityUntil"] },
  }).limit(100);
  for (const booking of released) {
    await offerJob(booking);
    if (!booking.jobOffer.notifiedAt || booking.jobOffer.notifiedAt < booking.jobOffer.priorityUntil) {
      booking.set("jobOffer.notifiedAt", new Date(Math.max(now.getTime(), booking.jobOffer.priorityUntil.getTime() + 1)));
    }
    await booking.save();
    result.reopened += 1;
  }

  return result;
};

// ---------------------------------------------------------------------------
// Customer / admin actions
// ---------------------------------------------------------------------------
const FUTURE_STATUSES = ["payment_pending", "confirmed"];

/** Whether an occurrence can still be cancelled without a fee (same rule as the customer cancel) */
export const occurrenceCancellable = (booking, now = Date.now()) => {
  if (booking.status === "payment_pending") return true;
  if (booking.status !== "confirmed") return false;
  const cutoff = slotStartInstant(booking.preferredDate, booking.slot).getTime() - OPERATIONS.cancellationCutoffHours * 3600e3;
  return now <= cutoff;
};

/** Generated occurrences of a plan that are still ahead */
export const upcomingOccurrences = (seriesId, { from = todayInBerlin(), until = null } = {}) =>
  Booking.find({
    series: seriesId,
    status: { $in: FUTURE_STATUSES },
    preferredDate: until ? { $gte: from, $lt: until } : { $gte: from },
  })
    .select("reference preferredDate slot slotEnd status payment.status payment.method pricing.totalCents holdExpiresAt assignedWorker seriesIndex")
    .sort({ preferredDate: 1 });

/** Cancel the generated occurrences in [today, until) that are still free to cancel */
const cancelFutureOccurrences = async (series, { until, actorId, reason }) => {
  const occurrences = await Booking.find({
    series: series._id,
    status: { $in: FUTURE_STATUSES },
    preferredDate: until ? { $gte: todayInBerlin(), $lt: until } : { $gte: todayInBerlin() },
  });
  const cancelled = [];
  const kept = [];
  for (const booking of occurrences) {
    if (occurrenceCancellable(booking)) {
      await cancelBooking(booking, { actorId, reason, note: reason, autoRefund: true });
      cancelled.push(booking.reference);
    } else {
      kept.push(booking.reference);
    }
  }
  return { cancelled, kept };
};

export const pauseSeries = async (series, { pausedUntil = null, actorId, byAdmin = false }) => {
  if (series.status === "ended") throw httpError(409, "This cleaning plan has already ended.");
  const until = pausedUntil ? parseCalendarDate(pausedUntil) : null;
  if (pausedUntil && !until) throw httpError(400, "Please provide a valid date (YYYY-MM-DD).");
  if (until && until.getTime() <= todayInBerlin().getTime()) throw httpError(422, "The pause must end on a future day.");
  series.status = "paused";
  series.pausedUntil = until;
  if (until) {
    // Occurrences after the pause keep the rhythm
    const step = INTERVAL_DAYS[series.template.frequency] ?? 7;
    let next = new Date(series.nextDate);
    while (next.getTime() < until.getTime()) next = addDays(next, step);
    series.nextDate = next;
  }
  await series.save();
  const reason = byAdmin ? "Cleaning plan paused by the office" : "Cleaning plan paused by customer";
  return cancelFutureOccurrences(series, { until, actorId, reason });
};

export const resumeSeries = async (series) => {
  if (series.status === "ended") throw httpError(409, "This cleaning plan has already ended.");
  if (series.status === "active") return series;
  series.status = "active";
  series.pausedUntil = null;
  series.nextDate = nextDateAfter(series);
  await series.save();
  return series;
};

export const endSeries = async (series, { actorId, byAdmin = false }) => {
  if (series.status === "ended") throw httpError(409, "This cleaning plan has already ended.");
  series.status = "ended";
  series.pausedUntil = null;
  series.endedAt = new Date();
  series.endedReason = byAdmin ? "admin" : "customer";
  await series.save();
  const reason = byAdmin ? "Cleaning plan ended by the office" : "Cleaning plan ended by customer";
  return cancelFutureOccurrences(series, { until: null, actorId, reason });
};

/**
 * Skip one occurrence: an already created booking on that day is cancelled
 * (free until the cutoff); a not yet created date just moves `nextDate` on.
 * Without a date the next upcoming occurrence is skipped.
 */
export const skipOccurrence = async (series, { date, actorId }) => {
  if (series.status === "ended") throw httpError(409, "This cleaning plan has already ended.");
  const today = todayInBerlin();
  let target = date ? parseCalendarDate(date) : null;
  if (date && !target) throw httpError(400, "Please provide a valid date (YYYY-MM-DD).");

  const generated = await Booking.find({ series: series._id, status: { $in: FUTURE_STATUSES }, preferredDate: { $gt: today } })
    .sort({ preferredDate: 1 })
    .limit(20);
  if (!target) {
    const first = generated[0]?.preferredDate;
    target = first && first.getTime() < series.nextDate.getTime() ? new Date(first) : new Date(series.nextDate);
  }

  const booking = generated.find((b) => b.preferredDate.getTime() === target.getTime());
  if (booking) {
    if (!occurrenceCancellable(booking)) {
      throw httpError(409, `This cleaning can no longer be skipped online (less than ${OPERATIONS.cancellationCutoffHours} hours before the start). Please contact us.`);
    }
    await cancelBooking(booking, { actorId, reason: "Skipped by customer", note: "Occurrence skipped (cleaning plan)", autoRefund: true });
    return { skippedDate: target, cancelledReference: booking.reference, nextDate: series.nextDate };
  }
  if (target.getTime() === series.nextDate.getTime()) {
    const step = INTERVAL_DAYS[series.template.frequency] ?? 7;
    series.nextDate = addDays(target, step);
    await series.save();
    return { skippedDate: target, cancelledReference: null, nextDate: series.nextDate };
  }
  throw httpError(422, "This date is not an upcoming cleaning of your plan.");
};

/** Plain view of a series for API responses */
export const seriesView = async (series, { admin = false } = {}) => {
  const [upcoming, completed] = await Promise.all([
    upcomingOccurrences(series._id).limit(6).populate("assignedWorker", "name").lean(),
    Booking.countDocuments({ series: series._id, status: "completed" }),
  ]);
  const t = series.template;
  const worker = series.preferredWorker && typeof series.preferredWorker === "object" ? series.preferredWorker : null;
  return {
    _id: series._id,
    status: series.status,
    frequency: t.frequency,
    intervalDays: INTERVAL_DAYS[t.frequency],
    serviceId: t.serviceId,
    areaM2: t.areaM2,
    condition: t.condition,
    extras: t.extras,
    durationMinutes: t.durationMinutes,
    startTime: t.startTime,
    weekday: t.weekday,
    paymentMethod: t.paymentMethod,
    pets: t.pets,
    address: { postcode: t.customerDetails.postcode, address: t.customerDetails.address },
    ...(admin && { customer: series.customer, customerDetails: t.customerDetails, lastProblem: series.lastProblem, notes: t.notes }),
    preferredWorker: worker ? { _id: worker._id, name: worker.name } : series.preferredWorker ? { _id: series.preferredWorker, name: null } : null,
    // The fixed cleaner agreed to the plan (confirmed one of its jobs) → later
    // occurrences are theirs without a confirmation per occurrence
    preferredWorkerAgreed: Boolean(
      series.preferredWorker && (series.agreements ?? []).some((a) => String(a.worker) === String(series.preferredWorker._id ?? series.preferredWorker))
    ),
    ...(admin && { agreements: (series.agreements ?? []).map((a) => ({ worker: a.worker, at: a.at, booking: a.booking })) }),
    // Never a date in the past: the next date of the plan's rhythm from today
    nextDate: series.status === "active" ? nextDateAfter(series, addDays(todayInBerlin(), -1)) : series.nextDate,
    pausedUntil: series.pausedUntil,
    counters: { generated: series.counters?.generated ?? 0, completed },
    createdFrom: series.createdFrom,
    lastGeneratedDate: series.lastGeneratedDate,
    upcoming: upcoming.map((b) => ({
      _id: b._id,
      reference: b.reference,
      preferredDate: b.preferredDate,
      slot: b.slot,
      slotEnd: b.slotEnd,
      status: b.status,
      paymentStatus: b.payment?.status ?? "unpaid",
      paymentMethod: b.payment?.method,
      totalCents: b.pricing?.totalCents ?? null,
      holdExpiresAt: b.holdExpiresAt,
      cleaner: b.assignedWorker ? { _id: b.assignedWorker._id, name: b.assignedWorker.name } : null,
      cancellable: occurrenceCancellable(b),
    })),
    endedAt: series.endedAt,
    endedReason: series.endedReason,
    createdAt: series.createdAt,
    updatedAt: series.updatedAt,
  };
};

// ---------------------------------------------------------------------------
// Customer picks (and pays) the next appointment – e.g. right after rating the
// last cleaning. Same cleaner first; other cleaners only when they have no
// free time around the plan date. The appointment is confirmed only once
// paid (normal checkout). The hourly job is just the safety net.
// ---------------------------------------------------------------------------
const PICK_WINDOW_DAYS = 3; // ± days around the plan date
const OTHER_TIMES_PER_DAY = 3;

/** "Same cleaner" of a plan: the fixed cleaner, else whoever did the last cleaning */
export const planCleaner = async (series) => {
  if (series.preferredWorker) return series.preferredWorker._id ?? series.preferredWorker;
  const last = await Booking.findOne({ series: series._id, status: "completed", assignedWorker: { $ne: null } })
    .sort({ preferredDate: -1 })
    .select("assignedWorker")
    .lean();
  return last?.assignedWorker ?? null;
};

/** Booked (paid/confirmed) or reserved (unpaid) next appointment of the plan, if any */
const nextOccurrence = (series) =>
  Booking.findOne({ series: series._id, status: { $in: FUTURE_STATUSES }, preferredDate: { $gt: todayInBerlin() } }).sort({ preferredDate: 1 }).lean();

/**
 * Free start times around the next plan date.
 * Returns { planDate, cleaner, priceCents, durationMinutes, days: [{ date, times: [{ startTime, sameCleaner }] }], next }
 */
export const nextAppointmentOptions = async (series) => {
  const t = series.template;
  const today = todayInBerlin();
  const next = await nextOccurrence(series);
  const step = INTERVAL_DAYS[t.frequency] ?? 7;
  // The date to plan around: the plan's rhythm after the last (or the reserved) appointment
  const planDate = next && next.status === "payment_pending" ? parseCalendarDate(next.preferredDate) : nextDateAfter(series, today);
  const cleanerId = await planCleaner(series);
  const cleaner = cleanerId ? await User.findById(cleanerId).select("name").lean() : null;
  const baseJob = { serviceId: t.serviceId, extras: [...(t.extras ?? [])].sort(), postcode: t.customerDetails?.postcode ?? null, pets: Boolean(t.pets) };

  const dates = [];
  for (let d = -PICK_WINDOW_DAYS; d <= PICK_WINDOW_DAYS; d++) {
    const date = addDays(planDate, d);
    if (date.getTime() > today.getTime()) dates.push(date);
  }
  const days = [];
  let sameFound = false;
  for (const date of dates) {
    const same = cleaner ? await getSlotsForDate(date, t.durationMinutes, { ...baseJob, requestedWorker: String(cleaner._id) }) : [];
    if (same.length) sameFound = true;
    days.push({ date, same: same.map((o) => o.startTime) });
  }
  // No time with the same cleaner around the plan date → other cleaners too
  for (const day of days) {
    const others = !sameFound ? (await getSlotsForDate(day.date, t.durationMinutes, baseJob)).map((o) => o.startTime) : [];
    // Plan time first, then the rest in time order
    const order = (a, b) => (a === t.startTime ? -1 : b === t.startTime ? 1 : a.localeCompare(b));
    day.times = [
      ...day.same.sort(order).map((startTime) => ({ startTime, sameCleaner: true })),
      ...others.sort(order).slice(0, OTHER_TIMES_PER_DAY).map((startTime) => ({ startTime, sameCleaner: false })),
    ];
    delete day.same;
  }
  let priceCents = null;
  try {
    priceCents = occurrenceQuote(t).lines.payableCents;
  } catch {
    /* priced again when booking */
  }
  return {
    planDate,
    planStartTime: t.startTime,
    stepDays: step,
    cleaner: cleaner ? { _id: cleaner._id, firstName: String(cleaner.name || "").split(" ")[0] } : null,
    priceCents,
    durationMinutes: t.durationMinutes,
    paymentMethod: t.paymentMethod,
    days: days.filter((d) => d.times.length).map((d) => ({ date: d.date, times: d.times })),
    next: next ? { _id: next._id, reference: next.reference, preferredDate: next.preferredDate, slot: next.slot, status: next.status, paymentStatus: next.payment?.status ?? "unpaid" } : null,
  };
};

/**
 * Book the customer's chosen next appointment. An unpaid reserved one is
 * replaced; a paid/confirmed one must be moved on its booking page instead.
 * Returns { booking, url } – url = payment page (online plans).
 */
export const bookNextOccurrence = async (series, { date, startTime, sameCleaner = true, actorId, now = new Date() }) =>
  withLock(`series:${series._id}`, async () => {
    const fresh = await BookingSeries.findById(series._id);
    if (!fresh || fresh.status !== "active") throw httpError(409, "This cleaning plan is not active.");
    const day = parseCalendarDate(date);
    if (!day) throw httpError(422, "Please choose a date.");

    // Only what we offer: date/time from the current options (same rules, same cleaner logic)
    const options = await nextAppointmentOptions(fresh);
    const offered = options.days.find((d) => d.date.getTime() === day.getTime())?.times.find((x) => x.startTime === startTime && x.sameCleaner === Boolean(sameCleaner));
    if (!offered) throw Object.assign(httpError(409, "This time is no longer available. Please choose another one."), { code: "SLOT_TAKEN" });
    if (options.next && options.next.status === "confirmed") {
      throw Object.assign(httpError(409, "Your next appointment is already booked – you can move it on its booking page."), { code: "NEXT_ALREADY_BOOKED", bookingId: String(options.next._id) });
    }
    // Replace an unpaid reservation (frees its slot)
    if (options.next && options.next.status === "payment_pending") {
      const old = await Booking.findById(options.next._id);
      if (old) await cancelBooking(old, { actorId, reason: "Replaced by the customer's choice of the next appointment" });
    }

    const cleanerId = sameCleaner ? await planCleaner(fresh) : null;
    const isCash = fresh.template.paymentMethod === "cash";
    const { booking, url, taken } = await createOccurrence(fresh, day, now, {
      startTime,
      requestedWorker: cleanerId,
      // The customer pays right now → the normal checkout hold
      holdUntil: isCash ? null : new Date(now.getTime() + OPERATIONS.holdMinutes * 60 * 1000),
      notify: false,
    });
    if (!booking) {
      throw Object.assign(httpError(409, taken ? "This time is no longer available. Please choose another one." : "The appointment could not be created. Please try another time."), { code: "SLOT_TAKEN" });
    }
    // The plan's rhythm continues from the chosen date; the safety net waits for the next one
    fresh.counters.generated = (fresh.counters?.generated ?? 0) + 1;
    fresh.lastGeneratedDate = day;
    fresh.lastProblem = null;
    fresh.nextDate = addDays(day, INTERVAL_DAYS[fresh.template.frequency] ?? 7);
    await fresh.save();
    return { booking, url: url ?? null };
  });

export const isSeriesId = (id) => mongoose.isValidObjectId(id);

/* ---------- Cleaner view: the plan behind a job, planned dates for the calendar ---------- */

const addMinutesToTime = (hhmm, minutes) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  const total = Math.min(24 * 60, h * 60 + m + Math.max(0, minutes || 0));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};
const isoDay = (d) => d.toISOString().slice(0, 10);
const PLANNED_HORIZON_DAYS = 122; // same horizon as bookings (4 months)

/**
 * Dates of an active plan that have no booking yet (occurrences are only
 * created RECURRING.generateDaysAhead days ahead). Paused days are skipped.
 */
export const plannedDates = (series, { from = todayInBerlin(), to = null, skip = new Set(), limit = 60 } = {}) => {
  if (!series || series.status !== "active" || !INTERVAL_DAYS[series.template?.frequency]) return [];
  const step = INTERVAL_DAYS[series.template.frequency];
  const until = to ?? addDays(todayInBerlin(), PLANNED_HORIZON_DAYS);
  const out = [];
  let d = new Date(series.nextDate);
  while (d < from) d = addDays(d, step);
  for (; d <= until && out.length < limit; d = addDays(d, step)) {
    if (series.pausedUntil && d <= series.pausedUntil) continue;
    if (!skip.has(isoDay(d))) out.push(new Date(d));
  }
  return out;
};

const seriesFor = (booking) =>
  BookingSeries.findOne(booking.series ? { _id: booking.series } : { createdFrom: booking._id })
    .select("template status nextDate pausedUntil preferredWorker agreements")
    .lean();

const isRegularOf = (series, workerId) =>
  String(series.preferredWorker ?? "") === String(workerId) && (series.agreements ?? []).some((a) => String(a.worker) === String(workerId));

/**
 * Recurring info on a cleaner's job: rhythm, plan status and the next dates –
 * occurrences already created (marked when they are this cleaner's) and the
 * plan's later dates. Never exposes other cleaners or the customer's plan settings.
 */
export const workerSeriesView = async (booking, workerId) => {
  if (!booking || !INTERVAL_DAYS[booking.frequency]) return null;
  const series = await seriesFor(booking);
  if (!series) return { frequency: booking.frequency, status: "pending", regular: false, upcoming: [] };
  const t = series.template;
  const today = todayInBerlin();
  const occurrences = await Booking.find({
    series: series._id,
    _id: { $ne: booking._id },
    status: { $in: FUTURE_STATUSES },
    preferredDate: { $gte: today },
  })
    .select("preferredDate slot slotEnd status assignedWorker estimate.durationMinutes")
    .sort({ preferredDate: 1 })
    .limit(20)
    .lean();
  const skip = new Set([isoDay(booking.preferredDate), ...occurrences.map((o) => isoDay(o.preferredDate))]);
  const planned = plannedDates(series, { from: today, skip, limit: 12 });
  const endOf = (start, minutes) => addMinutesToTime(start, minutes);
  const upcoming = [
    ...occurrences.map((o) => {
      const mine = String(o.assignedWorker ?? "") === String(workerId);
      return {
        date: isoDay(o.preferredDate),
        slot: o.slot,
        slotEnd: o.slotEnd ?? endOf(o.slot, o.estimate?.durationMinutes),
        kind: mine ? "mine" : o.assignedWorker ? "other" : "open",
        ...(mine && { bookingId: o._id }),
      };
    }),
    ...planned.map((d) => ({ date: isoDay(d), slot: t.startTime, slotEnd: endOf(t.startTime, t.durationMinutes), kind: "planned" })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 12);
  return {
    frequency: t.frequency,
    status: series.status,
    pausedUntil: series.pausedUntil ? isoDay(series.pausedUntil) : null,
    // Regular cleaner of the plan: later dates come to them directly
    regular: isRegularOf(series, workerId),
    upcoming,
  };
};

/**
 * Planned (not yet created) dates of the plans a cleaner works on, for the
 * calendar between `from` and `to`. A plan counts as the cleaner's when they
 * are its regular cleaner, agreed to it, or have one of its recent / upcoming
 * jobs – unless the customer chose another cleaner as regular.
 */
export const workerPlannedShifts = async (workerId, { from, to }) => {
  const recentFrom = addDays(todayInBerlin(), -60);
  const mine = await Booking.find({
    assignedWorker: workerId,
    frequency: { $in: Object.keys(INTERVAL_DAYS) },
    status: { $in: ["confirmed", "in_progress", "completed"] },
    preferredDate: { $gte: recentFrom },
  })
    .select("_id series")
    .lean();
  const seriesIds = mine.filter((b) => b.series).map((b) => b.series);
  const firstBookings = mine.filter((b) => !b.series).map((b) => b._id);
  const plans = await BookingSeries.find({
    status: "active",
    $or: [{ _id: { $in: seriesIds } }, { createdFrom: { $in: firstBookings } }, { preferredWorker: workerId }, { "agreements.worker": workerId }],
  })
    .select("template status nextDate pausedUntil preferredWorker agreements")
    .lean();
  const relevant = plans.filter((s) => !s.preferredWorker || String(s.preferredWorker) === String(workerId));
  if (!relevant.length) return [];
  const existing = await Booking.find({ series: { $in: relevant.map((s) => s._id) }, preferredDate: { $gte: from, $lte: to } })
    .select("series preferredDate")
    .lean();
  const taken = new Map();
  for (const b of existing) {
    const key = String(b.series);
    if (!taken.has(key)) taken.set(key, new Set());
    taken.get(key).add(isoDay(b.preferredDate));
  }
  return relevant
    .flatMap((s) =>
      plannedDates(s, { from, to, skip: taken.get(String(s._id)) ?? new Set() }).map((d) => ({
        seriesId: s._id,
        date: isoDay(d),
        slot: s.template.startTime,
        slotEnd: addMinutesToTime(s.template.startTime, s.template.durationMinutes),
        durationMinutes: s.template.durationMinutes,
        serviceId: s.template.serviceId,
        postcode: s.template.customerDetails?.postcode,
        frequency: s.template.frequency,
        regular: isRegularOf(s, workerId),
      }))
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot));
};
