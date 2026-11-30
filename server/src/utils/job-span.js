// How long a job occupies its cleaner, in minutes from the booked start:
//   booked (billable) duration
//   + late-start recovery (cleaner started > 15 min late → end moved, NOT billable)
//   + accepted extension that waits for payment (time held in the schedule)
// Used by every overlap check, so neither a late start nor a pending
// extension can ever let another job slip into that time.
export const occupiedMinutes = (booking) =>
  (booking?.estimate?.durationMinutes ?? 120) + (booking?.timing?.recoveredMinutes ?? 0) + (booking?.timing?.holdMinutes ?? 0);

/** Fields occupiedMinutes() needs (for .select()) */
export const JOB_SPAN_FIELDS = "estimate.durationMinutes timing.recoveredMinutes timing.holdMinutes";
