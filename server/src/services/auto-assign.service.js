// Automatic cleaner assignment (round 3, POLICIES.assignment.mode = "auto").
//
// Flow
//   payment confirmed / gift card covers everything / admin manual booking
//   → confirmBooking() → autoAssign(): the best SUITABLE cleaner (see
//   matching.service.js) gets the job as an OFFER. The time is already
//   held by the reservation (availability.service.js) since the booking was
//   created, so a suitable cleaner exists unless something changed meanwhile.
//
// Cleaner confirmation (every DIRECT assignment: admin, auto mode, board
// fallback, replacement, cleaner code)
//   offer   → assignment.offer = { worker, expiresAt, … }, state "offered",
//             assignedWorker unchanged; e-mail + dashboard card to the cleaner,
//             the customer hears nothing yet
//   accept  → under the booking lock + the cleaner's schedule lock (overlap
//             re-check, 409 WORKER_SCHEDULE_CONFLICT) the assignment becomes
//             final; only now the customer gets "cleaner assigned"
//   decline / no answer before expiresAt (expireAssignmentOffers, every
//   minute) → replacement: board mode → back on the open board for everyone
//   (inside the fallback window: next best cleaner); auto mode → next best
//   cleaner gets an offer (the decliner is excluded); nobody → needs attention
//   Exception: occurrences of a recurring plan whose fixed cleaner already
//   agreed to the plan (BookingSeries.agreements) are assigned directly.
//   A cleaner accepting an open job on the board has confirmed already.
//
// Safety
//   – booking lock  `assign:<bookingId>`: one assignment run per booking at a
//     time; a booking that already has a cleaner is never assigned again, so
//     a repeated capture / webhook / retry is a no-op (idempotent).
//   – cleaner lock  `worker-schedule:<id>` (job-dispatch.service.js): the
//     overlap + workload re-check and the write happen as one step.
//   – the write itself is conditional ({ assignedWorker: null }) – exactly
//     one active assignment per booking – and runs in a MongoDB transaction
//     (booking + audit entry) when the deployment supports transactions
//     (replica set / sharded). A standalone server (tests, small installs)
//     falls back to the lock pattern above, which is equally safe here.
//   – the assignment is only confirmed (assignment.state = "assigned",
//     e-mails, notice) AFTER that schedule write succeeded.
//
// No suitable cleaner → never cancelled silently: state "needs_attention",
// admin informed at once, customer offered alternative times (pick / wait /
// cancel free with a full refund). A background job retries every
// POLICIES.assignment.retryMinutes and escalates close to the start.
import mongoose from "mongoose";

import Booking from "../models/booking.model.js";
import BookingSeries from "../models/booking-series.model.js";
import User from "../models/user.model.js";
import AuditLog from "../models/audit-log.model.js";
import { POLICIES } from "../config/pricing.js";
import { DAY_MS, formatGermanDate, httpError, slotLabel, slotStartInstant, todayInBerlin } from "../utils/helpers.js";
import { withLock } from "../utils/lock.js";
import { findOfferConflict, findWorkerConflict, jobTimeRange, offerJob, pendingOfferWorker, withWorkerSchedule, workerConflictError } from "./job-dispatch.service.js";
import { jobMismatch, MISMATCH_MESSAGES } from "./worker-profile.service.js";
import { ELIGIBILITY_MESSAGES, eligibilityProblem } from "./work-eligibility.service.js";
import { isPaused } from "./reliability.service.js";
import { PROBLEM_LABELS, jobProfile, loadSchedules, mainReason, rankCandidates, summariseProblems, workloadProblem } from "./matching.service.js";
import { assertWorkerMayTakeCash } from "./money-policies.service.js";
import { bumpAvailability, moveBooking, slotsForBooking } from "./availability.service.js";
import { recordAudit } from "./audit.service.js";
import { sendAdminNotificationEmail, sendCleanerAssignedEmail, trySend } from "./email.service.js";
import { sendAutoAssignedToWorkerEmail, sendCleanerChangedEmail, sendJobOfferEmail, sendJobRemovedEmail, sendNoCleanerEmail } from "./assignment-email.service.js";
import { isAutoMode } from "./assignment-mode.js";

const rules = () => POLICIES.assignment;
const bookingLock = (id, fn) => withLock(`assign:${id}`, fn);

// ---------------------------------------------------------------------------
// Transactions (replica set) with a fallback for standalone servers
// ---------------------------------------------------------------------------
let txSupport = null;
export const supportsTransactions = async () => {
  if (txSupport !== null) return txSupport;
  if (process.env.ASSIGNMENT_TRANSACTIONS === "false") return (txSupport = false);
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    txSupport = Boolean(hello.setName || hello.msg === "isdbgrid");
  } catch {
    txSupport = false;
  }
  return txSupport;
};

const runAtomic = async (fn) => {
  if (!(await supportsTransactions())) return fn(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const entry = (action, { worker = null, previousWorker = null, by = null, byRole = "system", reason = "", score, details } = {}) => ({
  at: new Date(),
  action,
  worker,
  previousWorker,
  by,
  byRole,
  reason: String(reason ?? "").slice(0, 500),
  ...(score !== undefined && { score }),
  ...(details && { details }),
});

const audit = (session, { actor, action, booking, before = null, after = null }) =>
  AuditLog.create([{ actor: actor ?? null, action, entityType: "Booking", entityId: booking._id, before, after }], session ? { session } : {});

const isFuture = (booking) => jobTimeRange(booking).start.getTime() > Date.now();

// ---------------------------------------------------------------------------
// Write one assignment (under the cleaner's schedule lock)
// ---------------------------------------------------------------------------
/**
 * Atomically give `booking` to `worker` if it still has `expectWorker`
 * (null = unassigned). Re-checks overlaps and workload under the cleaner's
 * schedule lock. Returns the updated booking or null (taken / clash).
 * Throws 409 WORKER_SCHEDULE_CONFLICT when `throwOnConflict`.
 */
const writeAssignment = (booking, worker, { expectWorker = null, offerWorker = null, action = "assigned", by = null, byRole = "system", reason = "", score, details, throwOnConflict = false, skipWorkload = false, conflictMessage }) =>
  withWorkerSchedule(worker._id, async () => {
    const conflict = await findWorkerConflict(worker._id, booking);
    if (conflict) {
      if (throwOnConflict) throw workerConflictError(conflict, conflictMessage?.(conflict));
      return null;
    }
    if (!skipWorkload) {
      const schedules = await loadSchedules([worker._id], [booking.preferredDate], { excludeId: booking._id });
      if (workloadProblem(worker, schedules.get(String(worker._id)), jobProfile(booking))) return null;
    }
    return runAtomic(async (session) => {
      const updated = await Booking.findOneAndUpdate(
        // offerWorker: the cleaner confirms THEIR pending offer; otherwise no offer may be pending
        { _id: booking._id, status: "confirmed", assignedWorker: expectWorker, "assignment.offer.worker": offerWorker ?? null },
        {
          $set: {
            assignedWorker: worker._id,
            assignedAt: new Date(),
            assignedBy: by,
            "assignment.state": "assigned",
            "assignment.reason": "",
            "assignment.score": score ?? null,
            "assignment.workerSeenAt": null,
            "assignment.escalatedAt": null,
          },
          ...(offerWorker && { $unset: { "assignment.offer": "" } }),
          $push: { assignmentHistory: entry(action, { worker: worker._id, previousWorker: expectWorker, by, byRole, reason, score, details }) },
        },
        { returnDocument: "after", ...(session && { session }) }
      );
      if (!updated) return null;
      await audit(session, {
        actor: by,
        action: action === "reassigned" ? "booking.worker.reassigned" : "booking.worker.auto_assigned",
        booking: updated,
        before: { assignedWorker: expectWorker },
        after: { assignedWorker: worker._id, score: score ?? null, reason, byRole },
      });
      return updated;
    });
  });

/** E-mails + "notified" history after a successful assignment */
const afterAssigned = async (booking, worker, { changed = false, previousWorker = null, confirmed = false } = {}) => {
  bumpAvailability();
  await trySend("Job assigned", () => sendAutoAssignedToWorkerEmail({ worker, booking, confirmed }));
  if (changed) await trySend("Cleaner changed", () => sendCleanerChangedEmail({ booking, workerName: worker.name }));
  else await trySend("Cleaner assigned", () => sendCleanerAssignedEmail({ booking, workerName: worker.name }));
  if (previousWorker) {
    const prev = await User.findById(previousWorker).select("name email preferredLanguage");
    if (prev) await trySend("Job removed", () => sendJobRemovedEmail({ worker: prev, booking }));
  }
  await Booking.updateOne(
    { _id: booking._id },
    { $push: { assignmentHistory: entry("notified", { worker: worker._id, reason: changed ? "cleaner + customer (cleaner changed)" : "cleaner + customer" }) } }
  );
};

// ---------------------------------------------------------------------------
// Cleaner confirmation: offers
// ---------------------------------------------------------------------------
const MIN_OFFER_MS = 15 * 60_000;

/**
 * Until when the cleaner must answer an offer made at `now`:
 *   confirmHours (default 4 h) – the job starts within confirmUrgentWithinHours
 *   (24 h) → confirmUrgentMinutes (60 min) – but never later than
 *   confirmLatestBeforeStartHours (2 h) before the start. Very short notice:
 *   at least 15 minutes, never past the start.
 */
export const offerDeadline = (booking, now = Date.now()) => {
  const r = rules();
  const start = jobTimeRange(booking).start.getTime();
  const urgent = (start - now) / 3600e3 <= (r.confirmUrgentWithinHours ?? 24);
  const windowMs = urgent ? (r.confirmUrgentMinutes ?? 60) * 60_000 : (r.confirmHours ?? 4) * 3600e3;
  let until = Math.min(now + windowMs, start - (r.confirmLatestBeforeStartHours ?? 2) * 3600e3);
  if (until < now + MIN_OFFER_MS) until = Math.min(now + MIN_OFFER_MS, start);
  return new Date(until);
};

const offerError = (status, code, message) => Object.assign(httpError(status, message), { code });

/**
 * Recurring plans: the plan's fixed (preferred) cleaner when they already
 * agreed to the plan – their occurrences need no confirmation. Never for the
 * first booking of a plan (seriesIndex 0). Plans from before the confirmation
 * step: a completed occurrence of the plan counts as agreement.
 */
export const agreedPlanCleaner = async (booking) => {
  if (!booking?.series || !booking.seriesIndex) return null;
  const series = await BookingSeries.findById(booking.series).select("preferredWorker agreements status").lean();
  if (!series?.preferredWorker || series.status === "ended") return null;
  const id = String(series.preferredWorker);
  if ((series.agreements ?? []).some((a) => String(a.worker) === id)) return series.preferredWorker;
  const done = await Booking.exists({ series: series._id, assignedWorker: series.preferredWorker, status: "completed" });
  return done ? series.preferredWorker : null;
};

/** The cleaner confirmed (offer or job board) a job of a recurring plan → agreed to the plan */
export const recordPlanAgreement = async (booking, workerId) => {
  if (!booking?.series || !workerId) return;
  await BookingSeries.updateOne(
    { _id: booking.series, "agreements.worker": { $ne: workerId } },
    { $push: { agreements: { worker: workerId, at: new Date(), booking: booking._id } } }
  );
};

const withdrawPlanAgreement = async (booking, workerId) => {
  if (!booking?.series || !workerId) return;
  await BookingSeries.updateOne({ _id: booking.series }, { $pull: { agreements: { worker: workerId } } });
};

/**
 * Offer `booking` to `worker` (under the cleaner's schedule lock: no
 * overlapping job and no overlapping pending offer). `expectWorker` = the
 * current cleaner (office reassignment – they keep the job until the new
 * cleaner accepts) or null. Returns the updated booking or null.
 */
const writeOffer = (booking, worker, { expectWorker = null, by = null, byRole = "system", reason = "", score, details, source = "auto", changed = false, throwOnConflict = false, skipWorkload = false }) =>
  withWorkerSchedule(worker._id, async () => {
    const conflict = (await findWorkerConflict(worker._id, booking)) ?? (await findOfferConflict(worker._id, booking));
    if (conflict) {
      if (throwOnConflict) throw workerConflictError(conflict, `This cleaner already has job ${conflict.reference} at that time (or it is offered to them), incl. travel buffer.`);
      return null;
    }
    if (!skipWorkload) {
      const schedules = await loadSchedules([worker._id], [booking.preferredDate], { excludeId: booking._id, includeOffers: true });
      if (workloadProblem(worker, schedules.get(String(worker._id)), jobProfile(booking))) return null;
    }
    const now = new Date();
    const expiresAt = offerDeadline(booking, now.getTime());
    const text = String(reason ?? "").slice(0, 500);
    return runAtomic(async (session) => {
      const updated = await Booking.findOneAndUpdate(
        { _id: booking._id, status: "confirmed", assignedWorker: expectWorker, "assignment.offer.worker": null },
        {
          $set: {
            "assignment.state": expectWorker ? "assigned" : "offered",
            "assignment.offer": { worker: worker._id, offeredAt: now, expiresAt, by, byRole, source, reason: text, score: score ?? null, changed: Boolean(changed || expectWorker), details },
            ...(!expectWorker && { "assignment.reason": "" }),
          },
          $push: { assignmentHistory: entry("offered", { worker: worker._id, previousWorker: expectWorker, by, byRole, reason: text, score, details: { ...(details ?? {}), source, expiresAt } }) },
        },
        { returnDocument: "after", ...(session && { session }) }
      );
      if (!updated) return null;
      await audit(session, {
        actor: by,
        action: "booking.worker.offered",
        booking: updated,
        before: { assignedWorker: expectWorker },
        after: { offeredTo: worker._id, expiresAt, source, byRole, reason: text, score: score ?? null },
      });
      return updated;
    });
  });

/** The cleaner learns about the offer (e-mail + dashboard card) – the customer not yet */
const afterOffered = async (booking, worker) => {
  await trySend("Job offer", () => sendJobOfferEmail({ worker, booking, expiresAt: booking.assignment?.offer?.expiresAt }));
};

const inFallbackWindow = (booking, now = Date.now()) => {
  const hours = rules().fallbackHours ?? 0;
  return hours > 0 && (jobTimeRange(booking).start.getTime() - now) / 3600e3 <= hours;
};

const offerEndedAdminMail = async (booking, offer, { kind, workerName, outcome }) =>
  trySend("Admin notification", () =>
    sendAdminNotificationEmail({
      bookingRef: booking.reference,
      subject: `${kind === "declined" ? "Angebot abgelehnt" : "Angebot nicht bestätigt"}: ${booking.reference}`,
      lines: [
        `Referenz: ${booking.reference}`,
        `Termin: ${formatGermanDate(booking.preferredDate)}, ${slotLabel(booking.slot, booking.slotEnd)}`,
        `Reinigungskraft: ${workerName ?? ""}`,
        kind === "declined"
          ? "Die Reinigungskraft hat das Angebot abgelehnt."
          : `Keine Antwort bis ${new Date(offer.expiresAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}.`,
        outcome,
      ],
    })
  );

/**
 * Replacement after an offer was declined / not answered (booking lock held).
 *   reassignment by the office → the current cleaner keeps the job
 *   board mode → back on the open board for every free cleaner
 *     (the fallback offer itself, or inside the fallback window → next best)
 *   auto mode → next best cleaner (decliner excluded); nobody → needs attention
 */
const replaceAfterOffer = async (booking, { offer, kind, by, byRole }) => {
  if (booking.status !== "confirmed" || !isFuture(booking)) return { state: "past", booking };
  const worker = await User.findById(offer.worker).select("name").lean();
  if (booking.assignedWorker) {
    if (offer.byRole === "admin" && kind !== "withdrawn") {
      await offerEndedAdminMail(booking, offer, { kind, workerName: worker?.name, outcome: "Die bisherige Reinigungskraft bleibt eingeplant." });
    }
    return { state: "kept", booking };
  }
  // Cleaner-code booking and the code's cleaner said no → other cleaners may take it
  // (like a handed-back code job: the discount is no longer taken from their share)
  if (booking.requestedWorker && String(booking.requestedWorker) === String(offer.worker)) {
    booking.requestedWorker = null;
    if (booking.pricing?.promotion?.funding === "cleaner") {
      booking.set("pricing.promotion.funding", "shared");
      booking.markModified("pricing.promotion");
    }
    await booking.save();
  }
  let result;
  if (!isAutoMode() && offer.source !== "fallback" && !inFallbackWindow(booking)) {
    // Board mode: open to EVERY free cleaner at once – no top-cleaner window
    booking.set("jobOffer.priorityWorkers", []);
    booking.set("jobOffer.priorityWorker", null);
    booking.set("jobOffer.priorityUntil", null);
    booking.set("jobOffer.openedAt", new Date());
    booking.set("jobOffer.unassignedAlertSentAt", undefined);
    await offerJob(booking);
    await booking.save();
    bumpAvailability();
    result = { state: "open", booking };
  } else {
    result = await autoAssignLocked(booking._id, {
      by,
      byRole,
      reason: `replacement – offer ${kind}`,
      changed: Boolean(offer.changed),
      source: offer.source === "fallback" ? "fallback" : "replacement",
    });
  }
  if (offer.byRole === "admin" && kind !== "withdrawn") {
    const outcome =
      result.state === "open"
        ? "Der Auftrag ist wieder auf der Auftragsbörse."
        : result.state === "offered"
          ? `Neues Angebot an: ${result.worker?.name ?? ""}`
          : result.state === "assigned"
            ? `Zugewiesen an: ${result.worker?.name ?? ""}`
            : "Kein Ersatz gefunden – bitte unter Disposition prüfen.";
    await offerEndedAdminMail(booking, offer, { kind, workerName: worker?.name, outcome });
  }
  return result;
};

/**
 * End the pending offer (booking lock held): declined / expired / withdrawn.
 * `replace` = run the replacement workflow afterwards.
 */
const endOffer = async (booking, { kind, by = null, byRole = "system", reason = "", replace = true }) => {
  const offer = booking.assignment?.offer?.toObject?.() ?? booking.assignment?.offer;
  if (!offer?.worker) return { state: "no_offer", booking };
  const action = { declined: "offer_declined", expired: "offer_expired", withdrawn: "offer_withdrawn" }[kind];
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, "assignment.offer.worker": offer.worker, "assignment.offer.offeredAt": offer.offeredAt },
    {
      $unset: { "assignment.offer": "" },
      $set: { "assignment.state": booking.assignedWorker ? "assigned" : null },
      // Declined / not answered: not offered to them again for this booking
      // (the office can still pick them with an override); declined also hides it on the board
      ...(kind !== "withdrawn" && { $addToSet: { "assignment.excluded": offer.worker, ...(kind === "declined" && { "jobOffer.declinedBy": offer.worker }) } }),
      $push: { assignmentHistory: entry(action, { worker: offer.worker, by, byRole, reason: reason || kind, details: { source: offer.source, offeredAt: offer.offeredAt, expiresAt: offer.expiresAt } }) },
    },
    { returnDocument: "after" }
  );
  if (!updated) return { state: "no_offer", booking };
  await recordAudit({ actor: by, action: `booking.worker.offer_${kind}`, entityType: "Booking", entityId: booking._id, after: { worker: offer.worker, reason, source: offer.source, expiresAt: offer.expiresAt } });
  // Declining an occurrence = no longer agreed to the plan (next ones need confirmation again)
  if (kind === "declined") await withdrawPlanAgreement(updated, offer.worker);
  if (!replace) return { state: kind, booking: updated };
  const result = await replaceAfterOffer(updated, { offer, kind, by, byRole });
  return { ...result, ended: kind };
};

/** Cleaner: accept the offer → final assignment (customer informed now) */
export const acceptOffer = (bookingId, worker) =>
  bookingLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    const offer = booking?.assignment?.offer;
    if (!booking || !offer?.worker || String(offer.worker) !== String(worker._id)) {
      throw offerError(404, "OFFER_NOT_FOUND", "This offer is no longer available.");
    }
    if (booking.status !== "confirmed" || !isFuture(booking)) throw offerError(409, "OFFER_CLOSED", "This job can no longer be accepted.");
    if (new Date(offer.expiresAt).getTime() <= Date.now()) throw offerError(409, "OFFER_EXPIRED", "The time to confirm this job has run out.");
    // Things that may have changed since the offer was made
    if (isPaused(worker)) throw offerError(409, "WORKER_PAUSED", "Your account is paused – you cannot take new jobs right now.");
    const mismatch = jobMismatch(worker, booking, { strictHours: false });
    if (mismatch) throw Object.assign(offerError(409, "OFFER_MISMATCH", MISMATCH_MESSAGES[mismatch] ?? "This job does not fit your settings."), { reason: mismatch });
    const eligibility = eligibilityProblem(worker, booking.preferredDate);
    if (eligibility) throw offerError(409, eligibility.code, ELIGIBILITY_MESSAGES[eligibility.code]);
    await assertWorkerMayTakeCash(worker, booking);

    const previous = booking.assignedWorker ?? null;
    const updated = await writeAssignment(booking, worker, {
      expectWorker: previous,
      offerWorker: worker._id,
      action: previous ? "reassigned" : "assigned",
      by: offer.by ?? null,
      byRole: offer.byRole ?? "system",
      reason: offer.reason ?? "",
      score: offer.score ?? undefined,
      details: { ...(offer.details ?? {}), source: offer.source, offeredAt: offer.offeredAt, confirmedAt: new Date(), confirmedBy: "cleaner" },
      throwOnConflict: true,
      skipWorkload: true, // checked when offered – the cleaner decides now
      conflictMessage: (c) => `You already have job ${c?.reference ?? ""} at that time.`,
    });
    if (!updated) throw offerError(409, "OFFER_CLOSED", "This job changed meanwhile – please reload.");
    if (previous) await Booking.updateOne({ _id: booking._id }, { $addToSet: { "assignment.excluded": previous } });
    await recordPlanAgreement(updated, worker._id);
    await afterAssigned(updated, worker, { changed: Boolean(previous || offer.changed), previousWorker: previous, confirmed: true });
    return { state: "assigned", booking: updated };
  });

/** Cleaner: decline the offer → replacement workflow */
export const declineOffer = (bookingId, worker, { reason = "" } = {}) =>
  bookingLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    const offer = booking?.assignment?.offer;
    if (!booking || !offer?.worker || String(offer.worker) !== String(worker._id)) {
      throw offerError(404, "OFFER_NOT_FOUND", "This offer is no longer available.");
    }
    return endOffer(booking, { kind: "declined", by: worker._id, byRole: "worker", reason: reason || "declined by the cleaner" });
  });

/** Office: take back a pending offer, then the replacement workflow runs */
export const withdrawOffer = (bookingId, { by = null, reason = "" } = {}) =>
  bookingLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    if (!booking) throw httpError(404, "Booking not found.");
    if (!pendingOfferWorker(booking)) throw offerError(409, "OFFER_NOT_FOUND", "There is no pending offer for this booking.");
    return endOffer(booking, { kind: "withdrawn", by, byRole: "admin", reason: reason || "withdrawn by the office" });
  });

/**
 * Background (every minute, idempotent): offers nobody answered in time →
 * replacement. Offers of bookings that were cancelled meanwhile are closed.
 */
export const expireAssignmentOffers = async ({ now = new Date() } = {}) => {
  const due = await Booking.find({ "assignment.offer.expiresAt": { $lte: now } }).select("_id").limit(100).lean();
  const result = { expired: 0, closed: 0 };
  for (const { _id } of due) {
    try {
      await bookingLock(_id, async () => {
        const booking = await Booking.findById(_id);
        const offer = booking?.assignment?.offer;
        if (!offer?.worker || !offer.expiresAt || new Date(offer.expiresAt).getTime() > now.getTime()) return;
        if (booking.status !== "confirmed") {
          await endOffer(booking, { kind: "expired", reason: `booking ${booking.status}`, replace: false });
          result.closed += 1;
          return;
        }
        await endOffer(booking, { kind: "expired", reason: "no answer in time" });
        result.expired += 1;
      });
    } catch (error) {
      console.error(`Offer expiry failed for booking ${_id}:`, error.message);
    }
  }
  return result;
};

// ---------------------------------------------------------------------------
// Automatic assignment
// ---------------------------------------------------------------------------
const autoAssignLocked = async (bookingId, { by = null, byRole = "system", reason = "payment confirmed", preferWorker = null, changed = false, previousWorker = null, source = "auto" } = {}) => {
  const booking = await Booking.findById(bookingId);
  if (!booking) return { state: "missing" };
  if (booking.assignedWorker) return { state: "already_assigned", booking };
  // Waiting for a cleaner's answer – the expiry job continues if they do not answer
  if (pendingOfferWorker(booking)) return { state: "offered", booking, pending: true };
  if (booking.status !== "confirmed") return { state: "skipped", booking };
  if (!isFuture(booking)) return { state: "past", booking };

  const rows = await rankCandidates(booking, { preferWorker });
  await Booking.updateOne({ _id: booking._id }, { $inc: { "assignment.attempts": 1 }, $set: { "assignment.lastAttemptAt": new Date() } });
  const planCleaner = await agreedPlanCleaner(booking);
  for (const row of rows) {
    if (!row.suitable) break;
    try {
      await assertWorkerMayTakeCash(row.worker, booking);
    } catch {
      continue; // cash rules (tier / cash held) – next candidate
    }
    const opts = {
      by,
      byRole,
      reason,
      score: row.score.total,
      details: { parts: row.score.parts, km: row.score.km, candidates: rows.filter((r) => r.suitable).length },
    };
    // Recurring plan, fixed cleaner already agreed to the plan → directly, no confirmation
    if (planCleaner && String(planCleaner) === String(row.worker._id)) {
      const updated = await writeAssignment(booking, row.worker, { ...opts, reason: `${reason} – recurring plan (cleaner agreed to the plan)`, details: { ...opts.details, planAgreed: true } });
      if (updated) {
        await afterAssigned(updated, row.worker, { changed, previousWorker });
        return { state: "assigned", booking: updated, worker: row.worker, score: row.score.total };
      }
      continue;
    }
    const offered = await writeOffer(booking, row.worker, { ...opts, source, changed });
    if (offered) {
      await afterOffered(offered, row.worker);
      return { state: "offered", booking: offered, worker: row.worker, score: row.score.total };
    }
  }
  return markNeedsAttention(booking, rows, { by, byRole, reason });
};

/**
 * Offer the job to the best suitable cleaner of a confirmed booking without
 * one (they confirm before it is final). Idempotent: an assigned booking or
 * one with a pending offer is left as it is.
 */
export const autoAssign = (bookingId, opts = {}) => bookingLock(bookingId, () => autoAssignLocked(bookingId, opts));

/**
 * Board mode, recurring plan: the occurrence goes straight to the plan's fixed
 * cleaner who agreed to the plan (no confirmation, no board) when they can
 * take it. Returns { state: "assigned" } or { state: "skipped" } (nothing changed).
 */
const assignAgreedPlanCleaner = (bookingId, workerId, { by = null, byRole = "system" } = {}) =>
  bookingLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    if (!booking || booking.assignedWorker || pendingOfferWorker(booking) || booking.status !== "confirmed" || !isFuture(booking)) return { state: "skipped" };
    const rows = await rankCandidates(booking, { preferWorker: workerId });
    const row = rows.find((r) => String(r.worker._id) === String(workerId));
    if (!row?.suitable) return { state: "skipped" };
    try {
      await assertWorkerMayTakeCash(row.worker, booking);
    } catch {
      return { state: "skipped" };
    }
    const updated = await writeAssignment(booking, row.worker, {
      by,
      byRole,
      reason: "recurring plan (cleaner agreed to the plan)",
      score: row.score.total,
      details: { parts: row.score.parts, km: row.score.km, planAgreed: true },
    });
    if (!updated) return { state: "skipped" };
    await afterAssigned(updated, row.worker);
    return { state: "assigned", booking: updated, worker: row.worker, score: row.score.total };
  });

/** Hook for confirmBooking(): auto mode offers to the best cleaner, board mode opens the job */
export const assignAfterConfirmation = async (booking, { by = null, byRole = "system", reason = "payment confirmed" } = {}) => {
  if (booking.assignedWorker) return { state: "already_assigned" };
  if (!isAutoMode()) {
    // Cleaner discount code: the booking belongs to that cleaner → offered to them (they confirm)
    if (booking.requestedWorker) return autoAssign(booking._id, { by, byRole, reason: "booked with the cleaner's code", source: "code" });
    // Recurring plan whose fixed cleaner agreed to it → theirs directly
    const planCleaner = await agreedPlanCleaner(booking);
    if (planCleaner) {
      const direct = await assignAgreedPlanCleaner(booking._id, planCleaner, { by, byRole });
      if (direct.state === "assigned") return direct;
    }
    await offerJob(booking);
    await booking.save();
    return { state: "offered" };
  }
  try {
    return await autoAssign(booking._id, { by, byRole, reason });
  } catch (error) {
    // Never lose the booking: the retry job picks it up
    console.error(`Auto-assignment failed for ${booking.reference}:`, error.message);
    return { state: "error", error: error.message };
  }
};

// ---------------------------------------------------------------------------
// Nobody suitable → needs attention
// ---------------------------------------------------------------------------
const ALTERNATIVE_DAYS_BEFORE = 3;
const ALTERNATIVE_DAYS_AFTER = 10;
const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + (m || 0);
};

/** The next N genuinely free times near the booked one (suitable cleaner free) */
export const computeAlternatives = async (booking, n = rules().alternativesCount ?? 5) => {
  const tomorrow = todayInBerlin().getTime() + DAY_MS;
  const latest = todayInBerlin().getTime() + 90 * DAY_MS;
  const base = new Date(booking.preferredDate).getTime();
  const origin = toMin(booking.slot);
  const found = [];
  for (let d = -ALTERNATIVE_DAYS_BEFORE; d <= ALTERNATIVE_DAYS_AFTER; d++) {
    const t = base + d * DAY_MS;
    if (t < tomorrow || t > latest) continue;
    const date = new Date(t);
    const options = await slotsForBooking(booking, date);
    for (const o of options) {
      if (d === 0 && o.startTime === booking.slot) continue;
      found.push({ date: date.toISOString().slice(0, 10), slotId: o.windowId, startTime: o.startTime, endTime: o.endTime, distance: Math.abs(d * 1440 + toMin(o.startTime) - origin) });
    }
  }
  return found
    .sort((a, b) => a.distance - b.distance)
    .slice(0, n)
    .map(({ distance: _d, ...rest }) => rest)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
};

const markNeedsAttention = async (booking, rows, { by, byRole, reason }) => {
  const code = mainReason(rows);
  const counts = summariseProblems(rows);
  const first = booking.assignment?.state !== "needs_attention";
  const set = { "assignment.state": "needs_attention", "assignment.reason": code, "assignment.reasons": counts };
  if (first) set["assignment.needsAttentionAt"] = new Date();
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, assignedWorker: null },
    { $set: set, ...(first && { $push: { assignmentHistory: entry("needs_attention", { by, byRole, reason: `${reason}: ${PROBLEM_LABELS[code] ?? code}`, details: counts }) } }) },
    { returnDocument: "after" }
  );
  if (!updated) return { state: "already_assigned" };
  if (!first) return { state: "needs_attention", reason: code, booking: updated };

  await recordAudit({ actor: by, action: "booking.assignment.needs_attention", entityType: "Booking", entityId: booking._id, after: { reason: code, counts, trigger: reason } });
  await trySend("Admin notification", () =>
    sendAdminNotificationEmail({
      bookingRef: updated.reference,
      subject: `Keine Reinigungskraft gefunden: ${updated.reference}`,
      lines: [
        `Referenz: ${updated.reference}`,
        `Termin: ${formatGermanDate(updated.preferredDate)}, ${slotLabel(updated.slot, updated.slotEnd)}`,
        `PLZ: ${updated.customerDetails.postcode}`,
        `Grund: ${PROBLEM_LABELS[code] ?? code}`,
        `Auslöser: ${reason}`,
        "Die Kundin / der Kunde bekommt Ausweichtermine angeboten. Bitte unter Admin → Disposition prüfen.",
      ],
    })
  );
  await Booking.updateOne({ _id: booking._id }, { $set: { "assignment.adminNotifiedAt": new Date() } });

  // Alternatives for the customer (once per needs-attention episode)
  try {
    const alternatives = await computeAlternatives(updated);
    await Booking.updateOne({ _id: booking._id }, { $set: { "assignment.alternatives": alternatives, "assignment.alternativesSentAt": new Date(), "assignment.customerChoice": null } });
    updated.set("assignment.alternatives", alternatives);
    await trySend("No cleaner available", () => sendNoCleanerEmail({ booking: updated, alternatives }));
  } catch (error) {
    console.error(`Alternatives failed for ${updated.reference}:`, error.message);
  }
  return { state: "needs_attention", reason: code, booking: updated };
};

// ---------------------------------------------------------------------------
// Replacement (emergency, suspension, block, document expiry, admin removal)
// ---------------------------------------------------------------------------
export const REPLACEMENT_KINDS = ["emergency", "removed", "suspended", "blocked", "paused", "documents", "no_show"];

/**
 * Take the job away from `workerId`, exclude them for this booking and
 * assign the next best cleaner (auto mode) – or re-open it on the board.
 * Idempotent: does nothing if the booking no longer belongs to `workerId`.
 */
export const replaceAssignment = (bookingId, { workerId, kind = "removed", reason = "", by = null, byRole = "system", notifyPrevious = true } = {}) =>
  bookingLock(bookingId, async () => {
    const booking = await Booking.findById(bookingId);
    if (!booking || !booking.assignedWorker || String(booking.assignedWorker) !== String(workerId)) return { state: "not_assigned" };
    if (booking.status !== "confirmed") return { state: "skipped" };
    const updated = await runAtomic(async (session) => {
      const doc = await Booking.findOneAndUpdate(
        { _id: booking._id, assignedWorker: workerId, status: "confirmed" },
        {
          $set: {
            assignedWorker: null,
            assignedAt: null,
            assignedBy: null,
            "assignment.state": null,
            "assignment.score": null,
            // Board mode: like a handed-back shift the job is open to EVERY free
            // cleaner at once (no top-cleaner / plan-cleaner window any more)
            "jobOffer.priorityWorkers": [],
            "jobOffer.priorityWorker": null,
            "jobOffer.priorityUntil": null,
            "jobOffer.openedAt": new Date(),
          },
          // Re-arm the safety nets: the "still no cleaner" admin alert (the
          // alert query looks for a MISSING field – null would never match) and
          // the board-mode fallback assignment inside fallbackHours
          $unset: { "jobOffer.unassignedAlertSentAt": "", "jobOffer.fallbackAt": "" },
          $addToSet: { "assignment.excluded": workerId, ...(["emergency", "no_show"].includes(kind) && { "jobOffer.releasedBy": workerId }) },
          $push: { assignmentHistory: entry(kind === "emergency" ? "emergency" : "removed", { worker: workerId, by, byRole, reason: reason || kind, details: { kind } }) },
        },
        { returnDocument: "after", ...(session && { session }) }
      );
      if (doc) await audit(session, { actor: by, action: `booking.worker.${kind === "emergency" ? "emergency" : "removed"}`, booking: doc, before: { assignedWorker: workerId }, after: { kind, reason, byRole } });
      return doc;
    });
    if (!updated) return { state: "not_assigned" };
    bumpAvailability();
    if (!isFuture(updated)) return { state: "past", booking: updated };
    if (!isAutoMode()) {
      await offerJob(updated);
      await updated.save();
      return { state: "offered", booking: updated };
    }
    // The job is off the previous cleaner now – they hear it at once (not only
    // once the replacement has confirmed)
    if (notifyPrevious && kind !== "emergency") {
      const prev = await User.findById(workerId).select("name email preferredLanguage");
      if (prev) await trySend("Job removed", () => sendJobRemovedEmail({ worker: prev, booking: updated }));
    }
    // Next best cleaner gets an offer (customer: "cleaner changed" once they confirm)
    const result = await autoAssignLocked(updated._id, { by, byRole, reason: `replacement (${kind})`, changed: true, source: "replacement" });
    return { ...result, replaced: true };
  });

/**
 * Replace a cleaner on all their future confirmed jobs (suspension, block,
 * pause) – optionally only jobs before `until` / from `from`.
 */
export const replaceWorkerJobs = async (workerId, { kind, reason = "", by = null, byRole = "system", from = null, until = null } = {}) => {
  // Offers still waiting for this cleaner's answer are taken back at once (both
  // modes) – the replacement workflow runs for each of them
  const offered = await Booking.find({ "assignment.offer.worker": workerId, status: "confirmed" }).select("_id preferredDate").lean();
  let withdrawn = 0;
  for (const job of offered) {
    if (until && new Date(job.preferredDate) > until) continue;
    try {
      await withdrawOffer(job._id, { by, reason: `cleaner ${kind}${reason ? `: ${reason}` : ""}` });
      withdrawn += 1;
    } catch {
      /* answered meanwhile */
    }
  }
  // Board mode (legacy): jobs stay where they are, the office reassigns by hand
  if (!isAutoMode()) return { total: 0, assigned: 0, needsAttention: 0, offersWithdrawn: withdrawn, skipped: "board mode" };
  const today = todayInBerlin();
  const filter = {
    assignedWorker: workerId,
    status: "confirmed",
    preferredDate: { $gte: from && from > today ? from : today, ...(until && { $lte: until }) },
  };
  const jobs = await Booking.find(filter).select("_id preferredDate slot estimate.durationMinutes").lean();
  const result = { total: 0, assigned: 0, offered: 0, needsAttention: 0, offersWithdrawn: withdrawn };
  for (const job of jobs) {
    if (slotStartInstant(job.preferredDate, job.slot).getTime() <= Date.now()) continue;
    const r = await replaceAssignment(job._id, { workerId, kind, reason, by, byRole });
    result.total += 1;
    if (r.state === "assigned") result.assigned += 1;
    if (r.state === "offered") result.offered += 1;
    if (r.state === "needs_attention") result.needsAttention += 1;
  }
  return result;
};

// ---------------------------------------------------------------------------
// Admin: manual (re)assignment from the ranked list – same locks
// ---------------------------------------------------------------------------
const HARD_PROBLEMS = ["inactive", "paused", "documents", "busy", "holiday", "day_off", "pets"];

/**
 * The office picks a cleaner (dispatch / booking detail). This is an OFFER:
 * the cleaner confirms before it is final; on a reassignment the current
 * cleaner keeps the job until then. `override` only skips the soft matching
 * rules (hours, radius, skills, workload, excluded) – never the confirmation.
 */
export const manualAssign = (bookingId, { workerId, by, reason = "", override = false }) =>
  bookingLock(bookingId, async () => {
    let booking = await Booking.findById(bookingId);
    if (!booking) throw httpError(404, "Booking not found.");
    if (booking.status !== "confirmed") throw httpError(409, "Only confirmed bookings that have not started can be (re)assigned.");
    const previous = booking.assignedWorker ? String(booking.assignedWorker) : null;
    if (previous === String(workerId)) return { state: "unchanged", booking };
    const pending = pendingOfferWorker(booking);
    if (pending && String(pending) === String(workerId)) return { state: "offered", booking, unchanged: true, expiresAt: booking.assignment.offer.expiresAt };
    const rows = await rankCandidates(booking, { strictHours: true });
    const row = rows.find((r) => String(r.worker._id) === String(workerId));
    if (!row) throw httpError(404, "Approved, active cleaner not found.");
    const problem = row.problem === "excluded" && override ? null : row.problem;
    if (problem === "busy") {
      // A real job – or a pending offer of another booking at that time
      const conflict = (await findWorkerConflict(row.worker._id, booking)) ?? (await findOfferConflict(row.worker._id, booking));
      throw workerConflictError(conflict, `This cleaner already has job ${conflict?.reference ?? ""} at that time, or it is offered to them (incl. travel buffer).`);
    }
    if (problem && HARD_PROBLEMS.includes(problem)) {
      throw Object.assign(httpError(409, `This cleaner cannot take the job: ${PROBLEM_LABELS[problem] ?? problem}.`), { code: "ASSIGN_NOT_SUITABLE", reason: problem });
    }
    if (problem && !override) {
      throw Object.assign(httpError(409, `Not suitable: ${PROBLEM_LABELS[problem] ?? problem}. Confirm the override to assign anyway.`), { code: "ASSIGN_OVERRIDE_REQUIRED", reason: problem });
    }
    await assertWorkerMayTakeCash(row.worker, booking);
    // Another cleaner's pending offer is replaced by this one
    if (pending) {
      await endOffer(booking, { kind: "withdrawn", by, byRole: "admin", reason: "replaced by a new offer from the office", replace: false });
      booking = await Booking.findById(bookingId);
    }
    const updated = await writeOffer(booking, row.worker, {
      expectWorker: previous ? booking.assignedWorker : null,
      by,
      byRole: "admin",
      reason: reason || "manual assignment",
      score: row.score.total,
      details: { parts: row.score.parts, km: row.score.km, override: Boolean(problem), problem: problem ?? undefined },
      source: "admin",
      throwOnConflict: true,
      skipWorkload: Boolean(override),
    });
    if (!updated) throw httpError(409, "The booking changed meanwhile – please reload and try again.");
    await afterOffered(updated, row.worker);
    return { state: "offered", booking: updated, worker: row.worker, score: row.score.total, expiresAt: updated.assignment.offer.expiresAt };
  });

/**
 * Board mode, Admin → booking: the office picked `worker` after the classic
 * checks (holiday, pets, documents, cash, overlap – admin.controller.js).
 * Also only an OFFER the cleaner confirms; no matching rules on top.
 */
export const officeOffer = (bookingId, worker, { by, reason = "" }) =>
  bookingLock(bookingId, async () => {
    let booking = await Booking.findById(bookingId);
    if (!booking) throw httpError(404, "Booking not found.");
    if (booking.status !== "confirmed") throw httpError(409, "Only confirmed bookings that have not started can be (re)assigned.");
    if (String(booking.assignedWorker ?? "") === String(worker._id)) return { state: "unchanged", booking };
    const pending = pendingOfferWorker(booking);
    if (pending && String(pending) === String(worker._id)) return { state: "offered", booking, unchanged: true, expiresAt: booking.assignment.offer.expiresAt };
    if (pending) {
      await endOffer(booking, { kind: "withdrawn", by, byRole: "admin", reason: "replaced by a new offer from the office", replace: false });
      booking = await Booking.findById(bookingId);
    }
    const updated = await writeOffer(booking, worker, {
      expectWorker: booking.assignedWorker ?? null,
      by,
      byRole: "admin",
      reason: reason || "manual assignment",
      source: "admin",
      throwOnConflict: true,
      skipWorkload: true,
    });
    if (!updated) throw httpError(409, "The booking changed meanwhile – please reload and try again.");
    await afterOffered(updated, worker);
    return { state: "offered", booking: updated, worker, expiresAt: updated.assignment.offer.expiresAt };
  });

// ---------------------------------------------------------------------------
// Cleaner: "emergency / can't make it"
// ---------------------------------------------------------------------------
/** Strike only when reported less than emergencyNoStrikeHours before the start */
export const emergencyStrikeDue = (booking, now = Date.now()) => {
  const r = rules();
  if (r.emergencyStrike === false) return false;
  const hoursAhead = (jobTimeRange(booking).start.getTime() - now) / 3600e3;
  return hoursAhead < (r.emergencyNoStrikeHours ?? 24);
};

// ---------------------------------------------------------------------------
// Customer choices when nobody is free
// ---------------------------------------------------------------------------
export const customerPickAlternative = (booking, { slotId, startTime, actor }) =>
  bookingLock(booking._id, async () => {
    const fresh = await Booking.findById(booking._id);
    if (!fresh || fresh.status !== "confirmed" || fresh.assignedWorker || fresh.assignment?.state !== "needs_attention") {
      throw Object.assign(httpError(409, "This booking does not need a new time any more."), { code: "NO_ALTERNATIVE_NEEDED" });
    }
    const option = (fresh.assignment.alternatives ?? []).find((a) => a.slotId === String(slotId) && a.startTime === startTime);
    const date = option ? new Date(`${option.date}T00:00:00.000Z`) : undefined;
    const moved = await moveBooking(fresh, { slotId, date, startTime, durationMinutes: fresh.estimate?.durationMinutes ?? 120 });
    if (!moved) throw Object.assign(httpError(409, "This time is no longer available. Please choose another one."), { code: "SLOT_TAKEN" });
    fresh.set("assignment.customerChoice", "rescheduled");
    fresh.set("assignment.customerChoiceAt", new Date());
    fresh.assignmentHistory.push(entry("customer_choice", { by: actor, byRole: "customer", reason: `new time ${fresh.preferredDate.toISOString().slice(0, 10)} ${fresh.slot}` }));
    await fresh.save();
    await recordAudit({ actor, action: "booking.assignment.rescheduled_by_customer", entityType: "Booking", entityId: fresh._id, after: { date: fresh.preferredDate, slot: fresh.slot } });
    return autoAssignLocked(fresh._id, { by: actor, byRole: "customer", reason: "customer picked a new time" });
  });

export const customerKeepWaiting = async (booking, { actor }) => {
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, "assignment.state": "needs_attention", assignedWorker: null },
    { $set: { "assignment.customerChoice": "wait", "assignment.customerChoiceAt": new Date() }, $push: { assignmentHistory: entry("customer_choice", { by: actor, byRole: "customer", reason: "keep waiting" }) } },
    { returnDocument: "after" }
  );
  if (!updated) throw Object.assign(httpError(409, "This booking does not need a new time any more."), { code: "NO_ALTERNATIVE_NEEDED" });
  return updated;
};

// ---------------------------------------------------------------------------
// Background: retry unassigned bookings, escalate close to the start
// ---------------------------------------------------------------------------
export const retryUnassignedBookings = async ({ now = new Date(), force = false } = {}) => {
  if (!isAutoMode()) return { skipped: "board mode" };
  const r = rules();
  const due = new Date(now.getTime() - (r.retryMinutes ?? 10) * 60_000);
  const candidates = await Booking.find({
    status: "confirmed",
    assignedWorker: null,
    "assignment.offer.worker": null, // waiting for a cleaner's answer (expiry job continues)
    preferredDate: { $gte: todayInBerlin() },
    ...(!force && { $or: [{ "assignment.lastAttemptAt": null }, { "assignment.lastAttemptAt": { $exists: false } }, { "assignment.lastAttemptAt": { $lte: due } }] }),
  })
    .select("_id reference preferredDate slot slotEnd customerDetails.postcode assignment")
    .limit(100);
  const result = { tried: 0, assigned: 0, offered: 0, escalated: 0 };
  for (const b of candidates) {
    if (slotStartInstant(b.preferredDate, b.slot).getTime() <= now.getTime()) continue;
    result.tried += 1;
    const out = await autoAssign(b._id, { reason: "background retry", source: "retry" });
    if (out.state === "assigned") {
      result.assigned += 1;
      continue;
    }
    if (out.state === "offered") {
      result.offered += 1;
      continue;
    }
    const hoursLeft = (slotStartInstant(b.preferredDate, b.slot).getTime() - now.getTime()) / 3600e3;
    if (out.state === "needs_attention" && hoursLeft <= (r.escalateHours ?? 24)) {
      const marked = await Booking.findOneAndUpdate({ _id: b._id, "assignment.escalatedAt": null }, { $set: { "assignment.escalatedAt": new Date() } });
      if (!marked) continue;
      await trySend("Admin notification", () =>
        sendAdminNotificationEmail({
          bookingRef: b.reference,
          subject: `DRINGEND – noch keine Reinigungskraft: ${b.reference}`,
          lines: [
            `Referenz: ${b.reference}`,
            `Termin: ${formatGermanDate(b.preferredDate)}, ${slotLabel(b.slot, b.slotEnd)} (in ${Math.max(0, Math.round(hoursLeft))} Std.)`,
            `PLZ: ${b.customerDetails?.postcode ?? ""}`,
            "Bitte sofort manuell zuweisen (Admin → Disposition) oder die Kundin / den Kunden anrufen.",
          ],
        })
      );
      await recordAudit({ actor: null, action: "booking.assignment.escalated", entityType: "Booking", entityId: b._id, after: { hoursLeft: Math.round(hoursLeft) } });
      result.escalated += 1;
    }
  }
  return result;
};
