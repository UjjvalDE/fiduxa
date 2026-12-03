// Fiduxa Rewards – scheduled work (jobs/index.js "rewards", hourly). Every task
// is idempotent: a restart or a second process never doubles anything.
import Booking from "../models/booking.model.js";
import RewardAccount from "../models/reward-account.model.js";
import RewardReservation from "../models/reward-reservation.model.js";
import { REWARDS } from "../config/pricing.js";
import { expireDueLots, recalculateAccount, releaseReservation } from "./rewards-ledger.service.js";
import { releaseVerifiedCashPoints } from "./rewards.service.js";
import { notifyExpired, sendExpiryReminders } from "./rewards-notify.service.js";
import { logger } from "../utils/logger.js";

/** Points past their validity → expired (+ e-mail). Runs even while the programme is paused. */
export const expirePoints = async (now = new Date()) => {
  const entries = await expireDueLots(now);
  if (entries.length) await notifyExpired(entries);
  return entries.length;
};

/** Safety net: reservations of bookings that expired/were cancelled without releasing them */
export const releaseStaleReservations = async ({ olderThanMs = 60 * 60 * 1000 } = {}) => {
  const open = await RewardReservation.find({ status: "reserved", updatedAt: { $lt: new Date(Date.now() - olderThanMs) } })
    .limit(500)
    .lean();
  let released = 0;
  for (const resv of open) {
    const booking = await Booking.findById(resv.booking).select("status").lean();
    if (!booking || ["expired", "cancelled", "rejected"].includes(booking.status)) {
      if (await releaseReservation(resv.booking, { reason: booking ? `Booking ${booking.status}` : "Booking missing" })) released++;
    }
  }
  return released;
};

/** Cached balances vs. ledger for accounts that changed recently (logged, not auto-fixed) */
export const checkLedgerDrift = async ({ sinceMs = 2 * 60 * 60 * 1000 } = {}) => {
  const accounts = await RewardAccount.find({ lastTransactionAt: { $gte: new Date(Date.now() - sinceMs) } })
    .select("customer")
    .limit(1000)
    .lean();
  let drifting = 0;
  for (const a of accounts) {
    const diff = await recalculateAccount(a.customer);
    if (Object.keys(diff).length) {
      drifting++;
      logger.warn({ customer: String(a.customer), diff }, "Rewards balance differs from ledger");
    }
  }
  return drifting;
};

export const runRewardsMaintenance = async () => {
  const out = {};
  out.expired = await expirePoints();
  out.staleReservations = await releaseStaleReservations();
  if (REWARDS.enabled) {
    out.reminders = await sendExpiryReminders();
    out.cashReleased = await releaseVerifiedCashPoints();
  }
  out.drift = await checkLedgerDrift();
  return out;
};
