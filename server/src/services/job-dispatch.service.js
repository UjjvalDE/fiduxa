// Open-job marketplace: confirmed bookings are offered to approved cleaners
// who are free at that time. The first cleaner to accept gets the job.
import Booking from "../models/booking.model.js";
import User from "../models/user.model.js";
import { OPERATIONS, POLICIES } from "../config/pricing.js";
import { rankCandidates } from "./matching.service.js";
import { DAY_MS, formatGermanDate, slotLabel, slotStartInstant, todayInBerlin } from "../utils/helpers.js";
import {
  sendAdminNotificationEmail,
  sendCleanerAssignedEmail,
  sendJobAssignedToWorkerEmail,
  sendNewJobAvailableEmail,
  trySend,
} from "./email.service.js";
import { jobMismatch } from "./worker-profile.service.js";
import { eligibilityProblem } from "./work-eligibility.service.js";
import { isPaused } from "./reliability.service.js";
import { withLock } from "../utils/lock.js";
import { httpError } from "../utils/helpers.js";
import { JOB_SPAN_FIELDS, occupiedMinutes } from "../utils/job-span.js";

// payment_pending counts too: a recurring occurrence waiting for its pay link
// already belongs to the preferred cleaner's schedule.
export const BUSY_STATUSES = ["payment_pending", "confirmed", "in_progress", "accepted"];

/** Error code for "this cleaner already has an overlapping job" (409) */
export const WORKER_CONFLICT_CODE = "WORKER_SCHEDULE_CONFLICT";

/**
 * Serialise every change to ONE cleaner's schedule (accept, admin assign,
 * reschedule, extra time, recurring assignment) with a MongoDB lock, so the
 * "no overlapping jobs" check and the write are atomic across processes.
 */
export const withWorkerSchedule = (workerId, fn) => withLock(`worker-schedule:${workerId}`, fn);

/** 409 with code WORKER_SCHEDULE_CONFLICT */
export const workerConflictError = (conflict, message) =>
  Object.assign(httpError(409, message ?? `The cleaner already has job ${conflict?.reference ?? ""} at that time (incl. ${OPERATIONS.travelBufferMinutes} min travel buffer).`), {
    code: WORKER_CONFLICT_CODE,
    conflictReference: conflict?.reference,
  });

/**
 * [start, end) of a booking in real time: slot start + booked duration
 * + late-start recovery + accepted extension waiting for payment (job-span.js)
 */
export const jobTimeRange = (booking) => {
  const start = slotStartInstant(booking.preferredDate, booking.slot);
  return { start, end: new Date(start.getTime() + occupiedMinutes(booking) * 60 * 1000) };
};

const overlaps = (a, b, bufferMs) =>
  a.start.getTime() < b.end.getTime() + bufferMs && b.start.getTime() < a.end.getTime() + bufferMs;

/**
 * Another job of this cleaner that overlaps (incl. travel buffer), or null.
 */
export const findWorkerConflict = async (workerId, booking) => {
  // Neighbouring days too: a late job can run into the next day's early one
  const day = new Date(booking.preferredDate).getTime();
  const sameDay = await Booking.find({
    _id: { $ne: booking._id },
    assignedWorker: workerId,
    preferredDate: { $gte: new Date(day - DAY_MS), $lte: new Date(day + DAY_MS) },
    status: { $in: BUSY_STATUSES },
  }).select(`reference preferredDate slot ${JOB_SPAN_FIELDS}`);

  const range = jobTimeRange(booking);
  const buffer = OPERATIONS.travelBufferMinutes * 60 * 1000;
  return sameDay.find((other) => overlaps(range, jobTimeRange(other), buffer)) ?? null;
};

/**
 * A job of another booking that is OFFERED to this cleaner (waiting for their
 * confirmation) and overlaps `booking` (incl. travel buffer), or null. Used
 * when a new offer is made – one cleaner never holds two overlapping offers.
 * At accept time only real assignments count (findWorkerConflict).
 */
export const findOfferConflict = async (workerId, booking) => {
  const day = new Date(booking.preferredDate).getTime();
  const offered = await Booking.find({
    _id: { $ne: booking._id },
    "assignment.offer.worker": workerId,
    status: "confirmed",
    preferredDate: { $gte: new Date(day - DAY_MS), $lte: new Date(day + DAY_MS) },
  }).select("reference preferredDate slot estimate.durationMinutes");
  const range = jobTimeRange(booking);
  const buffer = OPERATIONS.travelBufferMinutes * 60 * 1000;
  return offered.find((other) => overlaps(range, jobTimeRange(other), buffer)) ?? null;
};

/**
 * Busy time ranges of several cleaners on several days in ONE query
 * (avoids one query per cleaner/job). Map workerId → [{ start, end, reference, day }].
 */
export const loadBusyRanges = async (workerIds, dates) => {
  const rows = await Booking.find({
    assignedWorker: { $in: workerIds },
    preferredDate: { $in: dates },
    status: { $in: BUSY_STATUSES },
  })
    .select(`assignedWorker reference preferredDate slot ${JOB_SPAN_FIELDS}`)
    .lean();
  const map = new Map();
  for (const row of rows) {
    const key = String(row.assignedWorker);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ ...jobTimeRange(row), reference: row.reference, id: String(row._id) });
  }
  return map;
};

/**
 * Save a booking whose time range may have changed (reschedule, duration
 * edit, extra time) – atomically re-checks the assigned cleaner's schedule
 * under the schedule lock. Throws 409 WORKER_SCHEDULE_CONFLICT on overlap.
 */
export const saveScheduleChange = async (booking) => {
  const timeChanged = ["preferredDate", "slot", "slotEnd", "estimate", "timing"].some((path) => booking.isModified(path));
  if (!booking.assignedWorker || !timeChanged || !BUSY_STATUSES.includes(booking.status)) return booking.save();
  return withWorkerSchedule(booking.assignedWorker, async () => {
    const conflict = await findWorkerConflict(booking.assignedWorker, booking);
    if (conflict) throw workerConflictError(conflict);
    return booking.save();
  });
};

/** In-memory version of findWorkerConflict using loadBusyRanges() output */
export const conflictIn = (ranges = [], booking) => {
  const range = jobTimeRange(booking);
  const buffer = OPERATIONS.travelBufferMinutes * 60 * 1000;
  return ranges.find((other) => other.id !== String(booking._id) && overlaps(range, other, buffer)) ?? null;
};

/** A pending direct-assignment offer (waiting for that cleaner's confirmation) */
export const pendingOfferWorker = (booking) => booking?.assignment?.offer?.worker ?? null;

/**
 * A confirmed booking without cleaner that is still in the future and not
 * offered to one cleaner right now (that cleaner confirms or declines first)
 */
export const isOpenJob = (booking) =>
  booking.status === "confirmed" &&
  !booking.assignedWorker &&
  !pendingOfferWorker(booking) &&
  jobTimeRange(booking).start.getTime() > Date.now();

/**
 * Recurring plans: a new occurrence is reserved for the customer's preferred
 * cleaner until jobOffer.priorityUntil. True = this worker may NOT see/accept it yet.
 */
export const priorityBlocks = (booking, workerId, now = Date.now()) => {
  const offer = booking.jobOffer;
  // Cleaner discount code: only the requested cleaner, always
  if (booking.requestedWorker) return String(booking.requestedWorker) !== String(workerId);
  if (!offer?.priorityUntil || new Date(offer.priorityUntil).getTime() <= now) return false;
  if (offer.priorityWorker) return String(offer.priorityWorker) !== String(workerId);
  // Top-N window: only the best-matching cleaners see the job
  if (offer.priorityWorkers?.length) return !offer.priorityWorkers.some((id) => String(id) === String(workerId));
  return false;
};

/** Is this cleaner in the job's exclusive window right now? (badge "only for you / top cleaners") */
export const priorityFor = (booking, workerId, now = Date.now()) => {
  const offer = booking.jobOffer;
  if (!offer?.priorityUntil || new Date(offer.priorityUntil).getTime() <= now) return null;
  const mine =
    String(offer.priorityWorker ?? "") === String(workerId) ||
    (offer.priorityWorkers ?? []).some((id) => String(id) === String(workerId));
  return mine ? { until: offer.priorityUntil, exclusive: Boolean(offer.priorityWorker) } : null;
};

/** Approved, active cleaners who haven't declined and are free at that time */
export const findEligibleWorkers = async (booking) => {
  const excluded = [
    ...(booking.jobOffer?.declinedBy ?? []),
    ...(booking.jobOffer?.releasedBy ?? []),
  ].map(String);

  const windowOpen = new Date(booking.jobOffer?.priorityUntil ?? 0).getTime() > Date.now();
  const exclusive = windowOpen && booking.jobOffer?.priorityWorker;
  const topN = windowOpen && !exclusive && booking.jobOffer?.priorityWorkers?.length ? booking.jobOffer.priorityWorkers : null;
  const workers = await User.find({
    role: "worker",
    workerStatus: "approved",
    isActive: true,
    emailVerified: true,
    ...(exclusive && { _id: booking.jobOffer.priorityWorker }),
    ...(topN && { _id: { $in: topN } }),
    ...(booking.requestedWorker && { _id: booking.requestedWorker }),
  }).select("name email role preferredLanguage workerProfile.petsOk availability holidays reliability.pausedAt reliability.pausedUntil documents workEligibility");

  const busy = await loadBusyRanges(workers.map((w) => w._id), [booking.preferredDate]);
  return workers.filter(
    (worker) =>
      !excluded.includes(String(worker._id)) &&
      !isPaused(worker) && // paused for reliability strikes (package E)
      !jobMismatch(worker, booking) &&
      !eligibilityProblem(worker, booking.preferredDate) && // documents valid on the job date
      !conflictIn(busy.get(String(worker._id)), booking)
  );
};

const hoursUntilStart = (booking, now = Date.now()) => (jobTimeRange(booking).start.getTime() - now) / 3_600_000;

/**
 * Board mode, first offer of a new job: the best-matching free cleaners
 * (POLICIES.assignment.priorityTopN, ranked like the automatic assignment:
 * distance, rating, reliability, customer preference, skills, workload) get
 * it exclusively for priorityMinutes. The window never runs past the
 * fallback point (fallbackHours before the start). Returns the number of
 * cleaners notified, or null when no window applies.
 */
const offerToTopCleaners = async (booking, now = Date.now()) => {
  const rules = POLICIES.assignment ?? {};
  const topN = rules.priorityTopN ?? 0;
  const minutes = rules.priorityMinutes ?? 0;
  if (topN <= 0 || minutes <= 0 || booking.requestedWorker || booking.jobOffer?.priorityWorker) return null;
  if (booking.jobOffer?.priorityWorkers?.length || booking.jobOffer?.openedAt) return null; // already offered
  const latest = jobTimeRange(booking).start.getTime() - (rules.fallbackHours ?? 0) * 3_600_000;
  const until = Math.min(now + minutes * 60_000, latest);
  if (until - now < 10 * 60_000) return null; // too close to the start for a window
  const ranked = (await rankCandidates(booking)).filter((r) => r.suitable).slice(0, topN);
  if (ranked.length === 0) return null;
  booking.set("jobOffer.priorityWorkers", ranked.map((r) => r.worker._id));
  booking.set("jobOffer.priorityUntil", new Date(until));
  for (const { worker } of ranked) {
    await trySend("New job (priority)", () => sendNewJobAvailableEmail({ worker, booking }));
  }
  booking.set("jobOffer.notifiedAt", new Date());
  return ranked.length;
};

/** Email all eligible cleaners about a new open job. Does NOT save the booking. */
export const offerJob = async (booking) => {
  if (!isOpenJob(booking)) return 0;
  const top = await offerToTopCleaners(booking);
  if (top !== null) return top;
  const workers = await findEligibleWorkers(booking);
  for (const worker of workers) {
    await trySend("New job", () => sendNewJobAvailableEmail({ worker, booking }));
  }
  booking.set("jobOffer.notifiedAt", new Date());
  return workers.length;
};

/**
 * Atomically give an open job to a cleaner (first come, first served).
 * Returns the updated booking, or null if someone else was faster / it is no longer open.
 */
export const claimJob = async (bookingId, workerId) =>
  Booking.findOneAndUpdate(
    // Not while the job is offered to one cleaner (direct assignment waiting for confirmation)
    { _id: bookingId, status: "confirmed", assignedWorker: null, "assignment.offer.worker": null },
    {
      $set: { assignedWorker: workerId, assignedAt: new Date(), assignedBy: workerId },
      $push: {
        statusHistory: {
          status: "confirmed",
          changedAt: new Date(),
          changedBy: workerId,
          note: "Job accepted by cleaner",
        },
      },
    },
    { returnDocument: "after" }
  );

/** Customer (and, if assigned by the office, the cleaner) get an email. */
export const notifyAssignment = async (booking, worker, { byAdmin }) => {
  await trySend("Cleaner assigned", () =>
    sendCleanerAssignedEmail({ booking, workerName: worker.name })
  );
  if (byAdmin) {
    await trySend("Job assigned", () => sendJobAssignedToWorkerEmail({ worker, booking }));
  }
};

/**
 * Board mode, every minute:
 *  1. priority window over → offer the job to every other free cleaner
 *  2. still nobody fallbackHours before the start → the best free cleaner
 *     gets the job as an offer to confirm (nobody → needs attention: admin +
 *     customer informed; declined / no answer → next best cleaner)
 */
export const advanceOpenJobs = async (now = Date.now()) => {
  const { isAutoMode } = await import("./assignment-mode.js");
  if (isAutoMode()) return { skipped: "auto mode" };
  const rules = POLICIES.assignment ?? {};
  let opened = 0;
  let fallback = 0;

  const due = await Booking.find({
    status: "confirmed",
    assignedWorker: null,
    "jobOffer.priorityWorkers.0": { $exists: true },
    "jobOffer.priorityUntil": { $lte: new Date(now) },
    "jobOffer.openedAt": { $exists: false },
    "assignment.offer.worker": null, // offered to one cleaner – reopened when they decline
  }).limit(100);
  for (const booking of due) {
    booking.set("jobOffer.openedAt", new Date(now));
    booking.set("jobOffer.priorityUntil", new Date(Math.min(Date.now(), new Date(booking.jobOffer.priorityUntil).getTime()))); // window over from now on
    if (isOpenJob(booking)) {
      const already = new Set(booking.jobOffer.priorityWorkers.map(String));
      for (const worker of await findEligibleWorkers(booking)) {
        if (already.has(String(worker._id))) continue;
        await trySend("New job", () => sendNewJobAvailableEmail({ worker, booking }));
      }
      opened += 1;
    }
    await booking.save();
  }

  if ((rules.fallbackHours ?? 0) > 0) {
    const horizon = new Date(now + rules.fallbackHours * 3_600_000);
    const candidates = await Booking.find({
      status: "confirmed",
      assignedWorker: null,
      preferredDate: { $lte: new Date(horizon.getTime() + DAY_MS) },
      "jobOffer.fallbackAt": { $exists: false },
      "assignment.offer.worker": null, // waiting for a cleaner's confirmation
    }).limit(100);
    const { autoAssign } = await import("./auto-assign.service.js");
    for (const booking of candidates) {
      if (!isOpenJob(booking) || hoursUntilStart(booking, now) > rules.fallbackHours) continue;
      await Booking.updateOne({ _id: booking._id }, { $set: { "jobOffer.fallbackAt": new Date(now) } });
      const result = await autoAssign(booking._id, { reason: "nobody accepted in time – automatic assignment", source: "fallback" });
      if (["assigned", "offered"].includes(result?.state)) fallback += 1;
    }
  }
  return { opened, fallback };
};

/**
 * Warn the admin once about confirmed jobs that still have no cleaner shortly
 * before the appointment (runs every minute with the hold expiry).
 */
export const alertUnassignedJobs = async () => {
  const horizon = new Date(Date.now() + OPERATIONS.unassignedAlertHours * 60 * 60 * 1000);
  const today = todayInBerlin();

  const candidates = await Booking.find({
    status: "confirmed",
    assignedWorker: null,
    preferredDate: { $gte: today, $lte: new Date(horizon.getTime() + DAY_MS) },
    "jobOffer.unassignedAlertSentAt": { $exists: false },
    "assignment.offer.worker": null, // a cleaner is about to confirm (offers end ≥ 2 h before the start)
  }).limit(100);

  let sent = 0;
  for (const booking of candidates) {
    if (jobTimeRange(booking).start > horizon) continue;
    await trySend("Admin notification", () =>
      sendAdminNotificationEmail({
        subject: `Noch keine Reinigungskraft: ${booking.reference}`,
        lines: [
          `Referenz: ${booking.reference}`,
          `Termin: ${formatGermanDate(booking.preferredDate)}, ${slotLabel(booking.slot, booking.slotEnd)}`,
          `PLZ: ${booking.customerDetails.postcode}`,
          "Bitte manuell zuweisen.",
        ],
      })
    );
    booking.set("jobOffer.unassignedAlertSentAt", new Date());
    await booking.save();
    sent += 1;
  }
  return sent;
};

/**
 * Free time after a job before the cleaner's NEXT job (incl. travel buffer):
 * { minutes, next } – minutes = Infinity when nothing follows. Used to cap a
 * late-start recovery and to offer only extensions that fit.
 */
export const freeMinutesAfter = async (workerId, booking) => {
  if (!workerId) return { minutes: Infinity, next: null };
  const day = new Date(booking.preferredDate).getTime();
  const others = await Booking.find({
    _id: { $ne: booking._id },
    assignedWorker: workerId,
    preferredDate: { $gte: new Date(day - DAY_MS), $lte: new Date(day + DAY_MS) },
    status: { $in: BUSY_STATUSES },
  })
    .select(`reference preferredDate slot ${JOB_SPAN_FIELDS}`)
    .lean();
  const range = jobTimeRange(booking);
  const buffer = OPERATIONS.travelBufferMinutes * 60 * 1000;
  let minutes = Infinity;
  let next = null;
  for (const other of others) {
    const r = jobTimeRange(other);
    if (r.start.getTime() < range.start.getTime()) continue; // earlier job – not "next"
    const free = Math.floor((r.start.getTime() - buffer - range.end.getTime()) / 60000);
    if (free < minutes) {
      minutes = free;
      next = other;
    }
  }
  return { minutes: Math.max(0, minutes), next };
};
