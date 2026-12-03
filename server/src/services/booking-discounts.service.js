// Lifecycle of the promotion + gift cards + Fiduxa Rewards points of a booking.
//   create   → reserveBookingDiscounts   (promo counted, gift card balances taken, points reserved)
//   paid/confirmed → finalizeBookingDiscounts (promo applied, gift cards captured,
//                    points captured once the booking is PAID – cash: when the cash is recorded)
//   cancelled/expired → releaseBookingDiscounts (promo freed, gift card money back,
//                    reserved points released / used points returned)
import Booking from "../models/booking.model.js";
import {
  applyPromotionForBooking,
  reacquirePromotionForBooking,
  releasePromotionForBooking,
  reservePromotion,
} from "./promotion.service.js";
import {
  captureGiftCardAmount,
  releaseGiftCardAmount,
  reserveGiftCardAmount,
} from "./gift-card.service.js";
import {
  captureReservation,
  reacquireReservation,
  releaseReservation,
  reservePoints,
  restoreCaptured,
} from "./rewards-ledger.service.js";
import { afterPointsChanged } from "./rewards.service.js";

/** Reserve everything for a new booking; rolls back on failure. Returns the reserved gift cards. */
export const reserveBookingDiscounts = async ({ quote, user, bookingId, contact, serviceId }) => {
  let promoReserved = false;
  const reserved = [];
  try {
    // Points first: the cheapest step to undo
    if (quote.rewards?.applied) {
      await reservePoints({ customer: user._id, booking: bookingId, points: quote.rewards.points, discountCents: quote.rewards.discountCents });
    }
    if (quote.promotionRef) {
      await reservePromotion(quote.promotionRef, {
        user,
        bookingId,
        discountCents: quote.promotion.discountCents,
        orderCents: quote.lines.priceCents,
        contact,
        serviceId,
        personalCodeId: quote.promotion.personalCodeId,
        code: quote.promotion.code,
      });
      promoReserved = true;
    }
    for (const g of quote.giftCards) {
      if (!g.ok || g.appliedCents <= 0) continue;
      await reserveGiftCardAmount({ cardId: g.id, bookingId, amountCents: g.appliedCents, actor: user._id, ownerId: user._id });
      reserved.push(g);
    }
    return reserved;
  } catch (error) {
    await rollback({ bookingId, promoReserved, reserved, actor: user._id });
    throw error;
  }
};

const rollback = async ({ bookingId, promoReserved, reserved, actor }) => {
  await releaseReservation(bookingId, { reason: "Booking not created" });
  if (promoReserved) await releasePromotionForBooking(bookingId);
  for (const g of reserved) {
    await releaseGiftCardAmount({ cardId: g.id, bookingId, amountCents: g.appliedCents, actor, note: "Booking not created" });
  }
};

/** Undo reservations of a booking that was never created (e.g. slot taken) */
export const rollbackBookingDiscounts = ({ bookingId, quote, reserved, actor }) =>
  rollback({ bookingId, promoReserved: Boolean(quote.promotionRef), reserved, actor });

/** Booking confirmed (paid, cash, invoice, fully covered) */
export const finalizeBookingDiscounts = async (booking) => {
  await applyPromotionForBooking(booking._id);
  const cards = booking.pricing?.giftCards ?? [];
  for (const entry of cards) {
    if (entry.state !== "reserved") continue;
    await captureGiftCardAmount({ cardId: entry.giftCard, bookingId: booking._id, amountCents: entry.amountCents, attempt: entry.attempt ?? 0 });
    entry.state = "captured";
  }
  if (cards.length) booking.markModified("pricing.giftCards");
  // Points are used only once the booking is actually paid (online, or cash recorded)
  if (booking.pricing?.rewardsPoints > 0 && booking.payment?.status === "paid") {
    const resv = await captureReservation(booking._id, { bookingRef: booking.reference });
    if (resv) await afterPointsChanged({ customer: resv.customer, booking, redeemed: resv });
  }
};

/** Cash recorded / payment arrived after confirmation: use the reserved points now. Idempotent. */
export const captureBookingPoints = async (booking) => {
  if (booking.pricing?.rewardsPoints > 0) {
    const resv = await captureReservation(booking._id, { bookingRef: booking.reference });
    if (resv) await afterPointsChanged({ customer: resv.customer, booking, redeemed: resv });
  }
};

/**
 * Booking cancelled/expired: free the promotion (unless the job was completed)
 * and credit gift card amounts back. Does NOT save the booking.
 */
export const releaseBookingDiscounts = async (booking, { actor, note = "" } = {}) => {
  if (booking.status !== "completed") await releasePromotionForBooking(booking._id);
  if (booking.pricing?.rewardsPoints > 0 && booking.status !== "completed") {
    const reason = note || `Booking ${booking.reference} ${booking.status}`;
    // Not paid yet → reservation released; already used → points returned
    if (!(await releaseReservation(booking._id, { reason }))) await restoreCaptured(booking._id, { reason, actor, bookingRef: booking.reference });
  }
  const cards = booking.pricing?.giftCards ?? [];
  for (const entry of cards) {
    if (entry.state === "released") continue;
    await releaseGiftCardAmount({
      cardId: entry.giftCard,
      bookingId: booking._id,
      amountCents: entry.amountCents,
      attempt: entry.attempt ?? 0,
      actor,
      type: entry.state === "captured" ? "refund" : "release",
      note: note || `Booking ${booking.reference} ${booking.status}`,
    });
    entry.state = "released";
  }
  if (cards.length) booking.markModified("pricing.giftCards");
};

/**
 * Late payment after the hold expired: take the promotion and gift card
 * amounts back. Returns false if that is no longer possible.
 */
export const reacquireBookingDiscounts = async (booking) => {
  if (booking.pricing?.rewardsPoints > 0 && !(await reacquireReservation(booking._id))) return false;
  if (!(await reacquirePromotionForBooking(booking._id))) {
    if (booking.pricing?.rewardsPoints > 0) await releaseReservation(booking._id, { reason: "Late payment rollback" });
    return false;
  }
  const cards = booking.pricing?.giftCards ?? [];
  const taken = [];
  try {
    for (const entry of cards) {
      if (entry.state !== "released") continue;
      const attempt = (entry.attempt ?? 0) + 1;
      await reserveGiftCardAmount({ cardId: entry.giftCard, bookingId: booking._id, amountCents: entry.amountCents, ownerId: booking.customer, attempt });
      taken.push({ entry, attempt });
    }
  } catch {
    for (const { entry, attempt } of taken) {
      await releaseGiftCardAmount({ cardId: entry.giftCard, bookingId: booking._id, amountCents: entry.amountCents, attempt, note: "Late payment rollback" });
    }
    await releasePromotionForBooking(booking._id);
    if (booking.pricing?.rewardsPoints > 0) await releaseReservation(booking._id, { reason: "Late payment rollback" });
    return false;
  }
  for (const { entry, attempt } of taken) {
    entry.state = "reserved";
    entry.attempt = attempt;
  }
  if (taken.length) booking.markModified("pricing.giftCards");
  return true;
};

export { Booking };
