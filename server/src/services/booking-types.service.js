// Booking types (admin: Einstellungen → Buchungsarten): one-time only,
// recurring only, or both. Only NEW bookings / quotes are checked – existing
// bookings and running recurring plans (BookingSeries) keep working.
import { OPERATIONS, frequencyOffered } from "../config/pricing.js";

/** 422 FREQUENCY_NOT_OFFERED when the booking-type setting excludes this frequency */
export const assertFrequencyOffered = (frequency) => {
  if (frequencyOffered(frequency)) return;
  const message =
    OPERATIONS.bookingTypes === "one-time"
      ? "Recurring cleanings are currently not offered. Please book a one-time cleaning."
      : "One-time cleanings are currently not offered. Please choose a recurring cleaning (weekly, every two weeks or monthly).";
  throw Object.assign(new Error(message), { statusCode: 422, code: "FREQUENCY_NOT_OFFERED", bookingTypes: OPERATIONS.bookingTypes });
};
