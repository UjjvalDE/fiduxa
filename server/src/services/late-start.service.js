// Late start of a job (cleaner taps "Start"):
//   · the actual start is always recorded (timing.actualStartAt)
//   · up to 15 min late: nothing changes – no adjustment, no charge, no penalty
//   · more than 15 min late: the missed time is added to the end
//     (10:00–13:00, start 10:20 → end 13:20). This recovered time is NOT
//     billable and NOT extra pay – price, estimate.durationMinutes and cleaner
//     pay stay as booked (the cleaner gets the full scheduled duration).
//   · never into the cleaner's next job: the recovery is capped at the free
//     time before the next job incl. travel buffer; the part that could not be
//     added is recorded (timing.unrecoveredMinutes + cappedBy) – the customer is
//     not charged for it either, the office sees it in the log.
// Original and adjusted end stay visible (timing.*, booking.timeLog).
import { freeMinutesAfter } from "./job-dispatch.service.js";
import { slotStartInstant } from "../utils/helpers.js";
import { logTime, plannedEnd, shiftEnd, snapshotOriginal, toMinutes } from "./extra-time.service.js";

export const LATE_START = {
  // Up to this many minutes late: no adjustment at all
  graceMinutes: 15,
};

const LAST_MINUTE_OF_DAY = 23 * 60 + 59;

/**
 * Record the actual start and apply the late-start rule. Mutates the booking
 * (caller saves – under the cleaner's schedule lock, so the cap is atomic).
 * Returns { lateMinutes, recoveredMinutes, unrecoveredMinutes, cappedBy, end }.
 */
export const recordActualStart = async (booking, { now = new Date(), actorId } = {}) => {
  snapshotOriginal(booking);
  booking.set("timing.actualStartAt", now);
  const scheduled = slotStartInstant(booking.preferredDate, booking.slot);
  const lateMinutes = Math.max(0, Math.floor((now.getTime() - scheduled.getTime()) / 60000));
  booking.set("timing.lateMinutes", lateMinutes);
  const endBefore = plannedEnd(booking);

  if (lateMinutes <= LATE_START.graceMinutes) {
    logTime(booking, {
      type: "started",
      byRole: "worker",
      by: actorId,
      minutes: lateMinutes,
      fromEnd: endBefore,
      toEnd: endBefore,
      note: lateMinutes > 0 ? `started ${lateMinutes} min late – within ${LATE_START.graceMinutes} min, no change` : "started on time",
    });
    return { lateMinutes, recoveredMinutes: 0, unrecoveredMinutes: 0, cappedBy: null, end: endBefore };
  }

  const { minutes: free, next } = await freeMinutesAfter(booking.assignedWorker, booking);
  const endMinutes = toMinutes(endBefore);
  const dayLeft = endMinutes == null ? lateMinutes : Math.max(0, LAST_MINUTE_OF_DAY - endMinutes);
  const recoveredMinutes = Math.max(0, Math.min(lateMinutes, free, dayLeft));
  const unrecoveredMinutes = lateMinutes - recoveredMinutes;
  const cappedBy = unrecoveredMinutes > 0 && next && free < lateMinutes ? next.reference : null;

  booking.set("timing.recoveredMinutes", recoveredMinutes);
  if (unrecoveredMinutes > 0) booking.set("timing.unrecoveredMinutes", unrecoveredMinutes);
  if (cappedBy) booking.set("timing.cappedBy", cappedBy);
  const end = recoveredMinutes > 0 ? shiftEnd(booking, recoveredMinutes) : endBefore;
  if (recoveredMinutes > 0) booking.slotEnd = end;

  logTime(booking, {
    type: "late_start",
    byRole: "worker",
    by: actorId,
    minutes: recoveredMinutes,
    fromEnd: endBefore,
    toEnd: end,
    note:
      `started ${lateMinutes} min late – ${recoveredMinutes} min added to the end (not billable)` +
      (unrecoveredMinutes > 0 ? `; ${unrecoveredMinutes} min could not be added${cappedBy ? ` (next job ${cappedBy})` : ""}` : ""),
  });
  return { lateMinutes, recoveredMinutes, unrecoveredMinutes, cappedBy, end };
};
