// Fiduxa Rewards – follow-ups after points changed (referral qualification,
// review flags, customer e-mails). Called by rewards.service afterPointsChanged();
// must be idempotent – the same event can arrive more than once.
import { qualifyReferral, onQualifyingBookingRefunded } from "./referral.service.js";
import { eligibleCentsForBooking } from "./rewards.service.js";
import { raiseFlag } from "./rewards-flags.service.js";
import { notifyRewardEvent } from "./rewards-notify.service.js";

/**
 * event: { customer, booking, earnTx?, madeAvailable?, reversal?, refunded? }
 */
export const onRewardEvent = async (event) => {
  const { customer, booking, earnTx, reversal, refunded } = event;

  // Points of a cleaning are usable → this may be a referred friend's qualifying cleaning
  let referralResult = null;
  if (earnTx && earnTx.status === "available" && booking) {
    referralResult = await qualifyReferral({ customer, booking });
  }

  if (refunded && booking) {
    await onQualifyingBookingRefunded(booking, await eligibleCentsForBooking(booking));
  }

  if (reversal?.shortfallPoints > 0) {
    await raiseFlag({
      kind: "refund_after_reward",
      customer,
      booking: booking?._id ?? null,
      transaction: reversal._id,
      details: `${reversal.shortfallPoints} points of a refunded cleaning had already been used.`,
      dedupeKey: `refund_after_reward:${reversal._id}`,
    });
  }

  await notifyRewardEvent({ ...event, referralResult });
};
