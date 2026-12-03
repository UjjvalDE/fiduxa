// Job completion pipeline – ONE place for everything that happens when a
// cleaning is done, whoever confirms it:
//   • cleaner "Done" after Start (completeMyJob)
//   • cleaner late confirmation of a past job ("Job erledigt bestätigen")
//   • admin correction (override with reason, audited)
// Cleaner pay, cash, extra-time expiry, invoice, end-of-shift e-mails
// (customer + cleaner, each with a review link).
//
// Also the job-confirmation watch (evening reminder to the cleaner, admin
// alert once the grace window is over) and the "did not happen" report.
import Booking from "../models/booking.model.js";
import { earnForBooking } from "./rewards.service.js";
import { DAY_MS, formatGermanDate, httpError, slotLabel, slotStartInstant, todayInBerlin } from "../utils/helpers.js";
import { OPERATIONS } from "../config/pricing.js";
import { recordWorkerEarning } from "./payout.service.js";
import { recordCashPayment } from "./cash.service.js";
import { alertCashDebtIfNeeded } from "./money-policies.service.js";
import { flagDurationMismatch } from "./feedback.service.js";
import { issueInvoiceForBooking } from "./invoice.service.js";
import { expireOpenRequestsOnJobEnd, plannedEnd } from "./extra-time.service.js";
import User from "../models/user.model.js";
import {
  sendAdminNotificationEmail,
  sendFeedbackRequestEmail,
  sendJobCompletedWorkerEmail,
  sendJobConfirmReminderEmail,
  trySend,
} from "./email.service.js";
import { logger } from "../utils/logger.js";

export const JOB_CONFIRMATION = {
  // A past job can be confirmed by the cleaner up to 7 days after the job date
  graceDays: 7,
  // (The "please finish your job" reminder goes out when the shift has ENDED –
  //  booked end + late-start make-up + paid extensions – not at a fixed hour.)
  // Plausible length of one cleaning (late confirmation)
  minMinutes: 15,
  maxMinutes: 12 * 60,
};

/** Statuses of a job that still waits for the cleaner's "done" */
export const OPEN_JOB_STATUSES = ["confirmed", "in_progress"];

/**
 * When the shift ends: the booking's current end (late-start make-up and paid
 * extensions already move slotEnd) on the job day, Berlin time.
 */
export const shiftEndsAt = (booking) => {
  const end = plannedEnd(booking);
  return end ? slotStartInstant(booking.preferredDate, end) : slotStartInstant(booking.preferredDate, booking.slot);
};

/**
 * The cleaner may finish a shift only once it has ended (owner decision 12/2026:
 * no finishing – and so no rating – minutes after the start). The office can
 * still complete a job at any time (admin correction).
 * Older e2e suites complete jobs right after starting them: in NODE_ENV=test the
 * rule is on only with TEST_FINISH_RULE=1.
 */
export const finishRuleActive = () => process.env.NODE_ENV !== "test" || process.env.TEST_FINISH_RULE === "1";
export const tooEarlyToFinish = (booking, now = new Date()) => finishRuleActive() && now < shiftEndsAt(booking);

/** Last calendar day (inclusive) a job of `date` can still be confirmed late */
export const confirmDeadline = (date) => new Date(new Date(date).getTime() + JOB_CONFIRMATION.graceDays * DAY_MS);

/** Job is past (date before today), still open and not reported as "did not happen" */
export const needsConfirmation = (booking, today = todayInBerlin()) =>
  Boolean(booking.assignedWorker) &&
  OPEN_JOB_STATUSES.includes(booking.status) &&
  new Date(booking.preferredDate).getTime() < today.getTime() &&
  !booking.job?.notHappened?.reportedAt;

/** Late confirmation allowed: job day (after its start) up to graceDays later */
export const lateConfirmProblem = (booking, { now = new Date(), today = todayInBerlin() } = {}) => {
  if (!OPEN_JOB_STATUSES.includes(booking.status)) return "NOT_OPEN";
  if (booking.job?.notHappened?.reportedAt && booking.job.notHappened.decision === "pending") return "REPORTED_NOT_HAPPENED";
  const date = new Date(booking.preferredDate).getTime();
  if (date > today.getTime() || slotStartInstant(booking.preferredDate, booking.slot).getTime() > now.getTime()) return "NOT_YET";
  if (today.getTime() > confirmDeadline(booking.preferredDate).getTime()) return "WINDOW_CLOSED";
  return null;
};

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMinutes = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Booked slot as default times for the late-confirmation form */
export const bookedTimes = (booking) => {
  const start = hhmm.test(booking.slot ?? "") ? booking.slot : "08:00";
  const end = hhmm.test(booking.slotEnd ?? "")
    ? booking.slotEnd
    : fromMinutes(Math.min(23 * 60 + 59, toMinutes(start) + (booking.estimate?.durationMinutes ?? 120)));
  return { startTime: start, endTime: end };
};

/**
 * Validate the actual times of a late confirmation (same day as the job).
 * Returns { startedAt, completedAt, minutes } or throws 422.
 */
export const resolveActualTimes = (booking, { startTime, endTime } = {}, { now = new Date() } = {}) => {
  const def = bookedTimes(booking);
  const start = startTime ?? def.startTime;
  const end = endTime ?? def.endTime;
  if (!hhmm.test(start) || !hhmm.test(end)) throw Object.assign(httpError(422, "Please enter times as HH:MM."), { code: "INVALID_TIME" });
  const minutes = toMinutes(end) - toMinutes(start);
  if (minutes <= 0) throw Object.assign(httpError(422, "The end time must be after the start time (same day)."), { code: "END_BEFORE_START" });
  if (minutes < JOB_CONFIRMATION.minMinutes || minutes > JOB_CONFIRMATION.maxMinutes) {
    throw Object.assign(
      httpError(422, `A cleaning must last between ${JOB_CONFIRMATION.minMinutes} minutes and ${JOB_CONFIRMATION.maxMinutes / 60} hours.`),
      { code: "DURATION_OUT_OF_RANGE" }
    );
  }
  const startedAt = slotStartInstant(booking.preferredDate, start);
  const completedAt = slotStartInstant(booking.preferredDate, end);
  if (completedAt.getTime() > now.getTime()) throw Object.assign(httpError(422, "The end time cannot be in the future."), { code: "END_IN_FUTURE" });
  return { startedAt, completedAt, minutes };
};

/**
 * End-of-shift e-mails, sent exactly once per booking whatever completed it:
 *  • customer: "your cleaning is finished" + link to rate the cleaner
 *  • cleaner:  "job finished" + link to rate the customer (internal)
 * Claimed atomically via completionMails.sentAt (legacy: feedback.emailedAt),
 * so a double tap, a parallel admin correction or a retry never sends twice.
 * Returns { sent, customer, worker } (mail outcomes, null = not sent).
 */
export const sendCompletionMails = async (booking) => {
  const now = new Date();
  const claimed = await Booking.updateOne(
    {
      _id: booking._id,
      status: "completed",
      "completionMails.sentAt": { $exists: false },
      "feedback.emailedAt": { $exists: false },
    },
    { $set: { "completionMails.sentAt": now, "feedback.emailedAt": now } }
  );
  if (claimed.modifiedCount !== 1) return { sent: false, customer: null, worker: null };
  booking.set("completionMails.sentAt", now);
  booking.set("feedback.emailedAt", now);

  const stamps = {};
  const customer = await trySend("Shift completed (customer)", () => sendFeedbackRequestEmail({ booking }));
  if (customer === "sent") stamps["completionMails.customerAt"] = new Date();

  let worker = null;
  const workerId = booking.assignedWorker?._id ?? booking.assignedWorker;
  const cleaner = workerId ? await User.findById(workerId).select("name email preferredLanguage").lean() : null;
  if (cleaner?.email) {
    worker = await trySend("Shift completed (cleaner)", () => sendJobCompletedWorkerEmail({ worker: cleaner, booking }));
    if (worker === "sent") stamps["completionMails.workerAt"] = new Date();
  }
  if (Object.keys(stamps).length) {
    await Booking.updateOne({ _id: booking._id }, { $set: stamps });
    for (const [k, v] of Object.entries(stamps)) booking.set(k, v);
  }
  return { sent: true, customer, worker };
};

/**
 * Complete a job: the shared pipeline. Mutates + saves the booking.
 *  source: "worker" | "late" | "admin"
 * Cash bookings that are still open need cashCollectedCents (422 CASH_AMOUNT_REQUIRED)
 * – except an admin correction, which may record it later.
 * Returns { booking, feedbackPending }.
 */
export const completeJob = async (
  booking,
  { actor, source = "worker", note = "", checklistDone = [], cashCollectedCents, actualDurationMinutes, startedAt, completedAt, historyNote }
) => {
  const cashOpen = booking.payment?.method === "cash" && booking.payment?.status !== "paid";
  if (cashOpen && cashCollectedCents === undefined && source !== "admin") {
    throw Object.assign(httpError(422, "Please enter the cash amount you received from the customer."), { code: "CASH_AMOUNT_REQUIRED" });
  }

  // Claim atomically: a double tap / two devices / admin + cleaner at once
  // never run the pipeline twice (earning, invoice, e-mails).
  const claimed = await Booking.updateOne(
    { _id: booking._id, status: { $in: OPEN_JOB_STATUSES } },
    { $set: { status: "completed" } }
  );
  if (claimed.modifiedCount === 0) throw Object.assign(httpError(409, "This job is already completed."), { code: "ALREADY_COMPLETED" });

  booking.setStatus("completed", actor?._id ?? actor, historyNote ?? "Completed by worker");
  if (startedAt) booking.set("job.startedAt", startedAt);
  else if (!booking.job?.startedAt) booking.set("job.startedAt", completedAt ?? new Date());
  booking.set("job.completedAt", completedAt ?? new Date());
  if (note) booking.set("job.workerNote", note);
  if (checklistDone?.length) booking.set("job.checklistDone", checklistDone);
  if (source === "late") booking.set("job.lateConfirmation", true);
  if (actualDurationMinutes !== undefined) {
    booking.set("job.actualDurationMinutes", actualDurationMinutes);
    await flagDurationMismatch(booking);
  }
  // Unanswered or unpaid extensions end with the job (nothing is charged)
  await expireOpenRequestsOnJobEnd(booking);
  await recordWorkerEarning(booking);
  const takeCash = cashOpen && cashCollectedCents !== undefined;
  if (takeCash) {
    await recordCashPayment(booking, { amountCents: cashCollectedCents, actorId: actor?._id ?? actor, byWorker: source !== "admin" });
  }
  await booking.save();
  // Fiduxa Rewards: points for the customer (only paid cleanings; never blocks completion)
  await earnForBooking(booking.toObject()).catch((error) => console.error(`Rewards earning failed for ${booking.reference}:`, error.message));
  // Cash held vs. pay: warn the office when the cleaner crosses the suspension line
  if (takeCash && source !== "admin") await alertCashDebtIfNeeded(actor);

  // Every completed cleaning has an invoice: online/cash-paid bookings got it
  // when the payment was recorded – everything else gets it now.
  if (!booking.invoice?.number) {
    try {
      await issueInvoiceForBooking(booking);
    } catch (error) {
      console.error(`Invoice creation on completion failed for ${booking.reference}:`, error.message);
    }
  }

  // End-of-shift e-mails: ONE to the customer (thank you + rate the cleaner),
  // ONE to the cleaner (thank you + rate the customer) – exactly once.
  await sendCompletionMails(booking);

  // The cleaner app opens the (internal) feedback pop-up right away
  return { booking, feedbackPending: source !== "admin" };
};

// ---------------------------------------------------------------------------
// Job-confirmation watch (housekeeping, lock-guarded by the scheduler)
// ---------------------------------------------------------------------------

/**
 * 1) Evening reminder to the cleaner: today's job (after reminderHour) or a
 *    past job inside the grace window that is still not confirmed – once.
 * 2) Admin alert once the grace window is over – once.
 */
export const processJobConfirmations = async ({ now = new Date() } = {}) => {
  const today = todayInBerlin();
  const windowStart = new Date(today.getTime() - JOB_CONFIRMATION.graceDays * DAY_MS);
  const base = {
    status: { $in: OPEN_JOB_STATUSES },
    assignedWorker: { $ne: null },
    "job.notHappened.reportedAt": { $exists: false },
  };

  let reminders = 0;
  const candidates = await Booking.find({
    ...base,
    preferredDate: { $gte: windowStart, $lte: today },
    "job.confirmReminderAt": { $exists: false },
  })
    .populate("assignedWorker", "name email preferredLanguage")
    .sort({ preferredDate: 1 })
    .limit(300);
  // Reminder right when the shift has ended – never before or at its start
  const due = candidates.filter((booking) => shiftEndsAt(booking) <= now);
  for (const booking of due) {
    const claimed = await Booking.updateOne(
      { _id: booking._id, "job.confirmReminderAt": { $exists: false } },
      { $set: { "job.confirmReminderAt": now } }
    );
    if (claimed.modifiedCount === 0 || !booking.assignedWorker?.email) continue;
    reminders += 1;
    await trySend("Job confirm reminder", () => sendJobConfirmReminderEmail({ worker: booking.assignedWorker, booking }));
  }

  let alerts = 0;
  const stuck = await Booking.find({
    ...base,
    preferredDate: { $lt: windowStart },
    "job.stuckAlertAt": { $exists: false },
  })
    .populate("assignedWorker", "name phone")
    .limit(200);
  for (const booking of stuck) {
    const claimed = await Booking.updateOne(
      { _id: booking._id, "job.stuckAlertAt": { $exists: false } },
      { $set: { "job.stuckAlertAt": now } }
    );
    if (claimed.modifiedCount === 0) continue;
    alerts += 1;
    await trySend("Admin notification", () =>
      sendAdminNotificationEmail({
        subject: `Auftrag nicht bestätigt: ${booking.reference}`,
        lines: [
          `Referenz: ${booking.reference}`,
          `Termin: ${formatGermanDate(booking.preferredDate)}, ${slotLabel(booking.slot, booking.slotEnd)}`,
          `Reinigungskraft: ${booking.assignedWorker?.name ?? "–"} (${booking.assignedWorker?.phone || "–"})`,
          `Status: ${booking.status}`,
          `Die Reinigungskraft hat den Auftrag ${JOB_CONFIRMATION.graceDays} Tage nach dem Termin nicht bestätigt.`,
          "Bitte klären und ggf. per Admin-Korrektur abschließen oder stornieren.",
        ],
      })
    );
    logger.warn({ bookingRef: booking.reference }, "Unconfirmed job after grace window");
  }

  return { reminders, alerts };
};

/** Admin dashboard: jobs waiting for the cleaner's confirmation or an admin decision */
export const findStuckJobs = async ({ limit = 50 } = {}) => {
  const today = todayInBerlin();
  const jobs = await Booking.find({
    status: { $in: OPEN_JOB_STATUSES },
    assignedWorker: { $ne: null },
    preferredDate: { $lt: today },
  })
    .select("reference preferredDate slot slotEnd status assignedWorker customerDetails.name job.notHappened job.stuckAlertAt")
    .populate("assignedWorker", "name")
    .sort({ preferredDate: 1 })
    .limit(limit)
    .lean();
  return jobs.map((b) => ({
    id: b._id,
    reference: b.reference,
    preferredDate: b.preferredDate,
    slot: b.slot,
    slotEnd: b.slotEnd,
    status: b.status,
    worker: b.assignedWorker?.name ?? null,
    customer: b.customerDetails?.name ?? null,
    notHappened: b.job?.notHappened?.reportedAt ? b.job.notHappened : null,
    windowClosed: today.getTime() > confirmDeadline(b.preferredDate).getTime(),
  }));
};
