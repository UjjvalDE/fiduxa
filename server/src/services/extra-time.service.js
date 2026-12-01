// Paid time extensions (reuses booking.priceAdjustments – kind "duration").
//
// Two ways in, ONE flow – both parties must agree and the customer must pay
// before anything changes:
//   origin "cleaner"  – the cleaner asks during the running job (15/30/45/60 min
//                       + optional reason) → the customer accepts / declines
//   origin "customer" – the customer asks on a confirmed booking with a cleaner
//                       (or during the job) → the cleaner accepts / declines
//                       (they may have another commitment)
//
//   proposed  waiting for the other party (expiresAt: 2 h during the job,
//             up to 24 h – at the latest the start – before it)
//   open      accepted → pay link (existing adjustment checkout). The minutes
//             are HELD in the cleaner's schedule (timing.holdMinutes) so no
//             other job can be put into that time while the payment is pending.
//   paid      payment succeeded → activatePaidExtension(): duration, end time,
//             price and cleaner pay grow (appliedAt; idempotent, atomic claim)
//   declined  the original duration stays; both parties are told
//   expired   no answer in time / the job ended before the payment
//   withdrawn the customer took back their request or an unpaid extension
//
// Rules: one open extension per booking at a time (per-booking lock), the
// longer job may never run into the cleaner's next job incl. travel buffer
// (checked on request, re-checked atomically on acceptance), every step is
// written to booking.timeLog. Late-start recovery (late-start.service.js) is
// never billed and never paid extra – only paid extensions are.
import Booking from "../models/booking.model.js";
import Payment from "../models/payment.model.js";
import User from "../models/user.model.js";
import { OPERATIONS, PRICING, WORKER_PAY } from "../config/pricing.js";
import {
  WORKER_CONFLICT_CODE,
  findWorkerConflict,
  freeMinutesAfter,
  saveScheduleChange,
  workerConflictError,
} from "./job-dispatch.service.js";
import { httpError, slotStartInstant, slotStartTime, todayInBerlin } from "../utils/helpers.js";
import { occupiedMinutes } from "../utils/job-span.js";
import { withLock } from "../utils/lock.js";
import { addPriceAdjustment, settleAdjustment } from "./money-policies.service.js";
import {
  sendExtensionDecisionEmails,
  sendExtensionPaidEmails,
  sendExtensionRequestToWorkerEmail,
  sendExtraTimeExpiredEmail,
  sendExtensionExpiredToCustomerEmail,
  sendExtraTimeRequestEmail,
} from "./extra-time-email.service.js";
import { sendAdminNotificationEmail, trySend } from "./email.service.js";

export const EXTRA_TIME = {
  options: [15, 30, 45, 60],
  minMinutes: 15,
  maxMinutes: 60,
  stepMinutes: 15,
  // Running job: the other party answers within 2 h
  expiryMinutes: 120,
  // Customer request before the job: the cleaner answers within 24 h, at the
  // latest by the start (but always gets at least 30 min)
  advanceExpiryHours: 24,
  minAnswerMinutes: 30,
};

/** Statuses in which a booking can still get more time */
export const EXTENDABLE_STATUSES = ["confirmed", "in_progress"];

const MIN = 60 * 1000;

export const toMinutes = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const toHHMM = (mins) => `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/** Planned end "HH:MM" of a booking (slotEnd, else start + duration) */
export const plannedEnd = (booking) => {
  if (booking.slotEnd) return booking.slotEnd;
  const start = toMinutes(booking.slot);
  return start == null ? "" : toHHMM(start + (booking.estimate?.durationMinutes ?? 0));
};

export const shiftEnd = (booking, minutes) => {
  const end = toMinutes(plannedEnd(booking));
  return end == null ? "" : toHHMM(end + minutes);
};

export const isCleanerRequest = (a) => a?.origin === "cleaner";
export const isCustomerRequest = (a) => a?.origin === "customer";
/** A paid time extension (cleaner or customer request) – not an admin price edit */
export const isExtension = (a) => (isCleanerRequest(a) || isCustomerRequest(a)) && (a.kind ?? "duration") === "duration";

/** The extension that is still waiting for an answer or for the payment */
export const openExtension = (booking) => (booking.priceAdjustments ?? []).find((a) => isExtension(a) && ["proposed", "open"].includes(a.status));

/** Price of N extra minutes at the booking's hourly rate */
export const extraTimePrice = (booking, minutes) => Math.round((minutes / 60) * (booking.estimate?.hourlyRateCents ?? PRICING.hourlyRateCents));

const roleOf = (origin) => (origin === "cleaner" ? "worker" : "customer");

/** Append an entry to the booking's time log (mutates; caller saves) */
export const logTime = (booking, entry) => {
  booking.timeLog.push({ at: new Date(), ...entry });
};

/** Keep the booked schedule once, before the first time change (mutates) */
export const snapshotOriginal = (booking) => {
  if (booking.timing?.originalSlotEnd) return;
  booking.set("timing.scheduledStart", booking.slot);
  booking.set("timing.originalSlotEnd", plannedEnd(booking));
  booking.set("timing.originalDurationMinutes", booking.estimate?.durationMinutes ?? 0);
};

const changeHold = (booking, deltaMinutes) => {
  const next = Math.max(0, (booking.timing?.holdMinutes ?? 0) + deltaMinutes);
  booking.set("timing.holdMinutes", next);
};

/** Pay links that are still open for this adjustment can no longer be used */
const expirePayLinks = (adjustment) =>
  Payment.updateMany({ purpose: "adjustment", adjustment: adjustment._id, status: "created" }, { $set: { status: "expired" } });

/** Mark an unanswered request as expired (mutates; caller saves) */
const markExpired = (booking, adjustment, why) => {
  adjustment.status = "expired";
  adjustment.resolvedAt = new Date();
  logTime(booking, { type: "extension_expired", minutes: adjustment.minutes, adjustment: adjustment._id, note: why });
};

/** Expire the request lazily when its deadline passed. Returns true if it expired now. */
export const expireIfDue = (booking, adjustment, now = new Date()) => {
  if (!isExtension(adjustment) || adjustment.status !== "proposed") return false;
  const jobOver = !EXTENDABLE_STATUSES.includes(booking.status);
  if (!jobOver && !(adjustment.expiresAt && adjustment.expiresAt <= now)) return false;
  markExpired(booking, adjustment, jobOver ? "job ended" : "no answer");
  return true;
};

/** Deadline for the other party's answer */
const answerDeadline = (booking, origin, now = Date.now()) => {
  if (origin === "cleaner" || booking.status === "in_progress") return new Date(now + EXTRA_TIME.expiryMinutes * MIN);
  const start = slotStartInstant(booking.preferredDate, booking.slot).getTime();
  const latest = Math.min(now + EXTRA_TIME.advanceExpiryHours * 60 * MIN, start);
  return new Date(Math.max(latest, now + EXTRA_TIME.minAnswerMinutes * MIN));
};

/**
 * Minutes left until 23:59 of the job day after the job's CURRENT end (booked
 * duration + late-start recovery + held extension). Times are "HH:MM" of the
 * job day, so a job never runs past midnight (same cap as the late-start
 * recovery) – otherwise slotEnd would wrap to "00:20".
 */
export const LAST_MINUTE_OF_DAY = 23 * 60 + 59;
export const minutesLeftInDay = (booking) => {
  const start = toMinutes(slotStartTime(booking.slot));
  if (start == null) return Infinity;
  return Math.max(0, LAST_MINUTE_OF_DAY - (start + occupiedMinutes(booking)));
};

/** 409 EXTENSION_PAST_MIDNIGHT when `minutes` more would end after 23:59 */
const assertFitsDay = (booking, minutes) => {
  if (minutes <= minutesLeftInDay(booking)) return;
  throw Object.assign(httpError(409, "This much extra time would run past midnight. Please choose fewer minutes."), {
    code: "EXTENSION_PAST_MIDNIGHT",
    maxMinutes: minutesLeftInDay(booking),
  });
};

/** The longer job must not run into the cleaner's next job (incl. travel buffer) */
const extensionConflict = async (booking, minutes) => {
  if (OPERATIONS.extraTimeBlockedByNextJob === false || !booking.assignedWorker) return null;
  const probe = {
    _id: booking._id,
    preferredDate: booking.preferredDate,
    slot: booking.slot,
    estimate: { durationMinutes: (booking.estimate?.durationMinutes ?? 0) + minutes },
    timing: { recoveredMinutes: booking.timing?.recoveredMinutes ?? 0, holdMinutes: booking.timing?.holdMinutes ?? 0 },
  };
  return findWorkerConflict(booking.assignedWorker, probe);
};

const conflictMessage = (origin, conflict) =>
  origin === "cleaner"
    ? `Extra time would overlap your next job ${conflict.reference} (incl. ${OPERATIONS.travelBufferMinutes} min travel). Please contact the office.`
    : "Your cleaner has another appointment afterwards – this extension is not possible. Please choose fewer minutes.";

/** One change at a time per booking: no duplicate requests / decisions */
const withExtensionLock = (bookingId, fn) => withLock(`extension:${bookingId}`, fn);

const workerOf = (booking) => User.findById(booking.assignedWorker?._id ?? booking.assignedWorker).select("name email").lean();

/**
 * Create an extension request. origin "cleaner" (running job) or "customer"
 * (confirmed booking with a cleaner, or running job). Returns { booking, adjustment }.
 * 409 EXTENSION_OPEN while another extension waits for an answer or payment.
 */
export const createExtensionRequest = async (bookingId, actor, { origin, minutes, reason = "" }) =>
  withExtensionLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    if (!booking) throw httpError(404, "Booking not found.");
    // Cleaner: during the shift – running, or today's confirmed job (there is no "start" step any more)
    const shiftDay = booking.status === "confirmed" && new Date(booking.preferredDate).getTime() === todayInBerlin().getTime();
    if (origin === "cleaner" && booking.status !== "in_progress" && !shiftDay) {
      throw httpError(409, "Extra time can only be requested while the job is in progress.");
    }
    if (origin === "customer") {
      if (!EXTENDABLE_STATUSES.includes(booking.status)) {
        throw Object.assign(httpError(409, "More time can only be booked for a confirmed or running cleaning."), { code: "EXTENSION_NOT_POSSIBLE" });
      }
      if (!booking.assignedWorker) {
        throw Object.assign(httpError(409, "More time can be booked as soon as a cleaner is assigned."), { code: "EXTENSION_NO_CLEANER" });
      }
    }
    if (!EXTRA_TIME.options.includes(minutes)) throw httpError(422, `Please choose ${EXTRA_TIME.options.join(", ")} minutes.`);
    const open = openExtension(booking);
    if (open && !expireIfDue(booking, open)) {
      throw Object.assign(
        httpError(409, origin === "cleaner" ? "There is already an open extra-time request for this job." : "There is already an open extension request for this booking."),
        { code: "EXTENSION_OPEN" }
      );
    }
    assertFitsDay(booking, minutes);
    const conflict = await extensionConflict(booking, minutes);
    if (conflict) throw workerConflictError(conflict, conflictMessage(origin, conflict));

    const adjustment = addPriceAdjustment(booking, {
      deltaCents: extraTimePrice(booking, minutes),
      reason,
      kind: "duration",
      minutes,
      by: actor._id,
      status: "proposed",
    });
    adjustment.origin = origin;
    adjustment.expiresAt = answerDeadline(booking, origin);
    adjustment.previousDurationMinutes = booking.estimate?.durationMinutes;
    adjustment.newSlotEnd = shiftEnd(booking, minutes);
    logTime(booking, {
      type: "extension_requested",
      byRole: roleOf(origin),
      by: actor._id,
      minutes,
      fromEnd: plannedEnd(booking),
      toEnd: adjustment.newSlotEnd,
      adjustment: adjustment._id,
      note: reason,
    });
    await booking.save();
    if (origin === "cleaner") {
      await trySend("Extra time request", () => sendExtraTimeRequestEmail({ booking, adjustment, workerName: actor.name }));
    } else {
      const worker = await workerOf(booking);
      if (worker) await trySend("Extension request", () => sendExtensionRequestToWorkerEmail({ booking, adjustment, worker }));
    }
    return { booking, adjustment };
  });

/** Cleaner: request extra time for the running job. Returns the adjustment. */
export const requestExtraTime = async (booking, worker, { minutes, reason = "" }) =>
  (await createExtensionRequest(booking._id, worker, { origin: "cleaner", minutes, reason })).adjustment;

/** Cleaner pay after more time became active (only while not yet paid out) */
const recalcWorkerPay = (booking) => {
  const p = booking.workerPayout;
  if (!p?.status || !["pending", "on_hold"].includes(p.status) || p.payout) return;
  const grossCents = booking.pricing?.totalCents ?? booking.estimate?.totalCents ?? 0;
  const minutes = booking.estimate?.durationMinutes ?? p.minutes;
  const amountCents =
    p.basis === "hourly"
      ? Math.round((minutes / 60) * (p.rateCents ?? WORKER_PAY.hourlyRateCents))
      : Math.max(0, grossCents - Math.round((grossCents * (p.commissionPct ?? 0)) / 100));
  booking.set("workerPayout.minutes", minutes);
  booking.set("workerPayout.grossCents", grossCents);
  booking.set("workerPayout.amountCents", amountCents);
  booking.set("workerPayout.commissionCents", grossCents - amountCents);
};

/** Apply a PAID extension: duration, end time, price, cleaner pay (mutates) */
const applyExtraTime = (booking, adjustment) => {
  const minutes = adjustment.minutes;
  adjustment.previousDurationMinutes = booking.estimate?.durationMinutes;
  // From the CURRENT end (a late start may have moved it since the request)
  adjustment.newSlotEnd = shiftEnd(booking, minutes);
  const estimate = { ...(booking.estimate ?? {}) };
  estimate.durationMinutes = (estimate.durationMinutes ?? 0) + minutes;
  estimate.extraTimeMinutes = (estimate.extraTimeMinutes ?? 0) + minutes;
  // Extra time is labour: keep the invoice line (hours × rate) in step with the total
  if (typeof estimate.labourCents === "number") estimate.labourCents += adjustment.deltaCents;
  booking.estimate = estimate;
  booking.markModified("estimate");
  if (adjustment.newSlotEnd) booking.slotEnd = adjustment.newSlotEnd;

  const total = (booking.pricing?.totalCents ?? booking.estimate?.totalCents ?? 0) + adjustment.deltaCents;
  const vatRate = booking.pricing?.vatRate ?? PRICING.vatRate ?? 0;
  booking.set("pricing.totalCents", total);
  booking.set("pricing.vatRate", vatRate);
  booking.set("pricing.vatCents", Math.round(total - total / (1 + vatRate)));
  recalcWorkerPay(booking);
};

/**
 * The other party answers an extension request. role: "customer" answers
 * cleaner requests, "worker" answers customer requests.
 * approve → time held in the cleaner's schedule + pay link (nothing changes
 * until the payment succeeded); decline → original duration stays.
 * Throws 409 EXTRA_TIME_EXPIRED when the request is no longer answerable.
 */
export const decideExtension = async (bookingId, adjustmentId, decision, { actor, role }) =>
  withExtensionLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    const adjustment = booking?.priceAdjustments.id(adjustmentId);
    if (!booking || !adjustment || !isExtension(adjustment)) throw httpError(404, "Request not found.");
    const answerer = isCleanerRequest(adjustment) ? "customer" : "worker";
    if (role !== answerer) {
      throw Object.assign(httpError(403, "This request is waiting for the other party."), { code: "EXTENSION_NOT_YOURS" });
    }
    if (expireIfDue(booking, adjustment)) {
      await booking.save();
      await notifyExpired(booking, adjustment);
      throw Object.assign(httpError(409, "This extra-time request has expired."), { code: "EXTRA_TIME_EXPIRED" });
    }
    if (adjustment.status !== "proposed") throw httpError(409, "This adjustment has already been decided.");
    const now = new Date();
    adjustment.decidedAt = now;
    adjustment.decidedBy = actor._id;
    const approved = decision === "approve";
    if (!approved) {
      adjustment.status = "declined";
      adjustment.resolvedAt = now;
      adjustment.resolvedBy = actor._id;
      logTime(booking, { type: "extension_declined", byRole: role, by: actor._id, minutes: adjustment.minutes, fromEnd: plannedEnd(booking), toEnd: plannedEnd(booking), adjustment: adjustment._id });
      await booking.save();
    } else {
      // Hold the minutes in the cleaner's schedule while the payment is pending;
      // atomic overlap re-check under the cleaner's schedule lock.
      // The end may have moved since the request (late start) – still same day?
      assertFitsDay(booking, adjustment.minutes);
      adjustment.status = "open";
      changeHold(booking, adjustment.minutes);
      logTime(booking, { type: "extension_accepted", byRole: role, by: actor._id, minutes: adjustment.minutes, fromEnd: plannedEnd(booking), toEnd: shiftEnd(booking, adjustment.minutes), adjustment: adjustment._id, note: "waiting for payment" });
      try {
        if (OPERATIONS.extraTimeBlockedByNextJob !== false) await saveScheduleChange(booking);
        else await booking.save();
      } catch (error) {
        if (error.code === WORKER_CONFLICT_CODE) throw workerConflictError({ reference: error.conflictReference }, conflictMessage(adjustment.origin, { reference: error.conflictReference }));
        throw error;
      }
      // Pay link for exactly this extension (separate Payment record, reused while open)
      await settleAdjustment(booking, adjustment, { actorId: actor._id });
      await booking.save();
    }
    const worker = await workerOf(booking);
    await trySend("Extension decision", () => sendExtensionDecisionEmails({ booking, adjustment, worker, approved }));
    return { booking, adjustment };
  });

/**
 * Payment for an extension succeeded (or the office marked it paid): the
 * extension becomes active – duration, end time, price and cleaner pay.
 * Idempotent: an atomic claim on appliedAt makes sure it is applied once.
 * Returns the booking (or null when it was already active).
 */
export const activatePaidExtension = async (bookingId, adjustmentId) => {
  const claimed = await Booking.updateOne(
    { _id: bookingId, priceAdjustments: { $elemMatch: { _id: adjustmentId, appliedAt: { $exists: false } } } },
    { $set: { "priceAdjustments.$.appliedAt": new Date() } }
  );
  if (claimed.modifiedCount === 0) return null;
  const booking = await Booking.findById(bookingId);
  const adjustment = booking.priceAdjustments.id(adjustmentId);
  snapshotOriginal(booking);
  const fromEnd = plannedEnd(booking);
  const fromDurationMinutes = booking.estimate?.durationMinutes ?? 0;
  // The held minutes become booked minutes – the cleaner's time range stays the same
  changeHold(booking, -adjustment.minutes);
  applyExtraTime(booking, adjustment);
  logTime(booking, {
    type: "extension_active",
    byRole: "system",
    minutes: adjustment.minutes,
    fromEnd,
    toEnd: plannedEnd(booking),
    fromDurationMinutes,
    toDurationMinutes: booking.estimate?.durationMinutes,
    adjustment: adjustment._id,
    note: adjustment.paidVia ? `paid (${adjustment.paidVia})` : "paid",
  });
  await booking.save();
  const worker = await workerOf(booking);
  await trySend("Extension paid", () => sendExtensionPaidEmails({ booking, adjustment, worker }));
  return booking;
};

/**
 * Release an accepted extension that will not be paid (withdrawn / waived /
 * job ended): hold back to the schedule, pay links expired (mutates; caller saves).
 */
export const releaseExtension = async (booking, adjustment, { status, why, byRole = "system", by } = {}) => {
  const wasOpen = adjustment.status === "open";
  if (wasOpen) {
    changeHold(booking, -adjustment.minutes);
    await expirePayLinks(adjustment);
  }
  adjustment.status = status;
  adjustment.resolvedAt = new Date();
  if (by) adjustment.resolvedBy = by;
  logTime(booking, { type: status === "withdrawn" ? "extension_withdrawn" : "extension_expired", byRole, by, minutes: adjustment.minutes, adjustment: adjustment._id, note: why });
};

/** Customer takes back their own request or an extension that is not paid yet. Saves. */
export const withdrawExtension = async (bookingId, adjustmentId, { actor }) =>
  withExtensionLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    const adjustment = booking?.priceAdjustments.id(adjustmentId);
    if (!booking || !adjustment || !isExtension(adjustment)) throw httpError(404, "Request not found.");
    const ownProposal = adjustment.status === "proposed" && isCustomerRequest(adjustment);
    if (!ownProposal && adjustment.status !== "open") throw httpError(409, "This extension can no longer be withdrawn.");
    await releaseExtension(booking, adjustment, { status: "withdrawn", why: "withdrawn by the customer", byRole: "customer", by: actor._id });
    await booking.save();
    return { booking, adjustment };
  });

/** Admin waived an extension (no charge): the time is not added. Mutates. */
export const waiveExtension = async (booking, adjustment) => {
  if (adjustment.status === "open") changeHold(booking, -adjustment.minutes);
  logTime(booking, { type: "extension_expired", byRole: "admin", minutes: adjustment.minutes, adjustment: adjustment._id, note: "waived by the office – time not added" });
};

const notifyExpired = async (booking, adjustment) => {
  if (isCleanerRequest(adjustment)) {
    const worker = await workerOf(booking);
    if (worker) await trySend("Extra time expired", () => sendExtraTimeExpiredEmail({ booking, adjustment, worker }));
  } else {
    await trySend("Extension expired", () => sendExtensionExpiredToCustomerEmail({ booking, adjustment }));
  }
};

/**
 * Job completed / cancelled: unanswered requests expire, accepted but unpaid
 * extensions end too (hold released, pay links expired – the job is over, so
 * the time can no longer be added). Mutates; caller saves.
 */
export const expireOpenRequestsOnJobEnd = async (booking) => {
  const expired = [];
  for (const a of booking.priceAdjustments ?? []) {
    if (!isExtension(a) || !["proposed", "open"].includes(a.status)) continue;
    await releaseExtension(booking, a, { status: "expired", why: a.status === "open" ? "job ended before the payment" : "job ended" });
    expired.push(a);
  }
  return expired;
};

/** Scheduler sweep: expire requests whose deadline passed. Returns the count. */
export const expireStaleExtraTimeRequests = async (now = new Date()) => {
  const due = await Booking.find({
    priceAdjustments: { $elemMatch: { origin: { $in: ["cleaner", "customer"] }, status: "proposed", expiresAt: { $lte: now } } },
  })
    .select("_id")
    .limit(200)
    .lean();
  let count = 0;
  for (const { _id } of due) {
    // Same lock as answering / requesting: an answer in the last second and
    // the sweep never both change the request (no "expired" with held time)
    let booking;
    let expired = [];
    try {
      ({ booking, expired } = await withExtensionLock(_id, async () => {
        const fresh = await Booking.findById(_id);
        const list = [];
        if (!fresh) return { booking: null, expired: list };
        for (const a of fresh.priceAdjustments) if (expireIfDue(fresh, a, now)) list.push(a);
        if (list.length) await fresh.save();
        return { booking: fresh, expired: list };
      }));
    } catch (error) {
      console.error(`Extra-time expiry failed for booking ${_id}:`, error.message); // next run retries
      continue;
    }
    if (!expired.length) continue;
    for (const a of expired) {
      count++;
      await notifyExpired(booking, a);
    }
  }
  if (count > 0) {
    await trySend("Admin notification", () =>
      sendAdminNotificationEmail({ subject: `${count} Mehrzeit-Anfrage(n) unbeantwortet abgelaufen`, lines: ["Es wurde nichts berechnet."] })
    );
  }
  return count;
};

/** Customer-facing view of an extension request (reason, minutes, price, deadline) */
export const extraTimeView = (a) => ({
  id: a._id,
  origin: a.origin,
  minutes: a.minutes,
  reason: a.reason,
  deltaCents: a.deltaCents,
  status: a.status,
  expiresAt: a.expiresAt ?? null,
  previousDurationMinutes: a.previousDurationMinutes ?? null,
  newSlotEnd: a.newSlotEnd ?? "",
  at: a.at,
  decidedAt: a.decidedAt ?? null,
  appliedAt: a.appliedAt ?? null,
  checkoutUrl: a.status === "open" ? a.checkoutUrl || "" : "",
});

/** Cleaner-facing view (no prices) */
export const workerExtensionView = (a) => ({
  id: a._id,
  origin: a.origin,
  minutes: a.minutes,
  reason: a.reason,
  status: a.status,
  expiresAt: a.expiresAt ?? null,
  newSlotEnd: a.newSlotEnd ?? "",
  at: a.at,
  decidedAt: a.decidedAt ?? null,
  appliedAt: a.appliedAt ?? null,
  // A customer request this cleaner has to answer
  needsMyAnswer: isCustomerRequest(a) && a.status === "proposed" && (!a.expiresAt || new Date(a.expiresAt) > new Date()),
});

const LOG_NOTE_TYPES = new Set(["extension_requested"]);

/**
 * Booked vs. actual shift times for the dashboards (works on lean objects).
 * audience "worker" also sees which next job capped a late-start recovery.
 */
export const shiftTimeView = (booking, { audience = "customer" } = {}) => {
  const timing = booking.timing ?? {};
  const extensions = (booking.priceAdjustments ?? []).filter(isExtension);
  const activeMinutes = extensions.filter((a) => a.appliedAt).reduce((s, a) => s + (a.minutes ?? 0), 0);
  const pending = extensions.find((a) => a.status === "open" || (a.status === "proposed" && !(a.expiresAt && new Date(a.expiresAt) <= new Date())));
  const duration = booking.estimate?.durationMinutes ?? 0;
  const recovered = timing.recoveredMinutes ?? 0;
  return {
    scheduledStart: timing.scheduledStart || booking.slot,
    originalEnd: timing.originalSlotEnd || plannedEnd(booking),
    originalDurationMinutes: timing.originalDurationMinutes ?? duration,
    actualStartAt: timing.actualStartAt ?? booking.job?.startedAt ?? null,
    lateMinutes: timing.lateMinutes ?? null,
    graceMinutes: 15,
    recoveredMinutes: recovered,
    unrecoveredMinutes: timing.unrecoveredMinutes ?? 0,
    ...(audience === "worker" ? { cappedBy: timing.cappedBy ?? null } : {}),
    extensionMinutes: activeMinutes,
    pending: pending ? { origin: pending.origin, minutes: pending.minutes, status: pending.status } : null,
    billableDurationMinutes: duration,
    totalDurationMinutes: duration + recovered,
    expectedEnd: plannedEnd(booking),
    log: (booking.timeLog ?? []).map((e) => ({
      at: e.at,
      type: e.type,
      byRole: e.byRole,
      minutes: e.minutes ?? null,
      fromEnd: e.fromEnd ?? "",
      toEnd: e.toEnd ?? "",
      note: LOG_NOTE_TYPES.has(e.type) ? e.note ?? "" : "",
    })),
  };
};

/**
 * Customer: what more time would cost and whether it fits before the
 * cleaner's next job. { possible, reason?, options: [{ minutes, priceCents, newEnd, available }] }
 */
export const extensionOptions = async (booking) => {
  if (!EXTENDABLE_STATUSES.includes(booking.status)) return { possible: false, reason: "status", options: [] };
  if (!booking.assignedWorker) return { possible: false, reason: "no_cleaner", options: [] };
  const open = openExtension(booking);
  if (open && !(open.status === "proposed" && open.expiresAt && new Date(open.expiresAt) <= new Date())) {
    return { possible: false, reason: "open", options: [] };
  }
  const nextJobFree =
    OPERATIONS.extraTimeBlockedByNextJob === false ? Infinity : (await freeMinutesAfter(booking.assignedWorker._id ?? booking.assignedWorker, booking)).minutes;
  // Never past midnight of the job day either
  const free = Math.min(nextJobFree, minutesLeftInDay(booking));
  return {
    possible: true,
    options: EXTRA_TIME.options.map((minutes) => ({
      minutes,
      priceCents: extraTimePrice(booking, minutes),
      newEnd: shiftEnd(booking, minutes),
      available: minutes <= free,
    })),
  };
};
