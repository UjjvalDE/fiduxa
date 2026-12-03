// Admin "Neuigkeiten": one feed of everything new on the platform (bookings,
// cancellations, sign-ups, requests, messages, applications, complaints,
// reviews, failed payouts, rewards review flags). Read-only over the existing
// collections – nothing is stored except each admin's "seen until" time
// (User.adminUpdatesSeenAt), which drives the "new" badge.
import Booking from "../models/booking.model.js";
import BookingMessage from "../models/booking-message.model.js";
import BusinessRequest from "../models/business-request.model.js";
import Complaint from "../models/complaint.model.js";
import ContactMessage from "../models/contact-message.model.js";
import Payout from "../models/payout.model.js";
import Review from "../models/review.model.js";
import RewardFlag from "../models/reward-flag.model.js";
import User from "../models/user.model.js";
import WorkerApplication from "../models/worker-application.model.js";

export const UPDATE_KINDS = [
  "booking_new",
  "booking_cancelled",
  "customer_new",
  "cleaner_new",
  "business_request",
  "contact_message",
  "application",
  "complaint",
  "review",
  "review_dispute",
  "message",
  "payout_failed",
  "rewards_flag",
];

const PER_SOURCE = 100;
const short = (s, n = 140) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s ?? "");

/**
 * One definition per source: how to find new items since a date and how to
 * present them. `at` is the moment that makes the item "new".
 */
const SOURCES = {
  booking_new: {
    find: (since) =>
      Booking.find({ createdAt: { $gte: since }, status: { $nin: ["payment_pending", "expired"] } })
        .select("reference customerDetails.name serviceId preferredDate slot status createdAt")
        .sort({ createdAt: -1 })
        .limit(PER_SOURCE)
        .lean(),
    count: (since) => Booking.countDocuments({ createdAt: { $gt: since }, status: { $nin: ["payment_pending", "expired"] } }),
    view: (b) => ({ id: b._id, at: b.createdAt, title: b.reference, name: b.customerDetails?.name, detail: b.serviceId, date: b.preferredDate, slot: b.slot, status: b.status, href: `/admin/buchungen/${b._id}` }),
  },
  booking_cancelled: {
    find: (since) =>
      Booking.find({ status: "cancelled", "cancellation.cancelledAt": { $gte: since } })
        .select("reference customerDetails.name preferredDate cancellation.cancelledAt cancellation.reason")
        .sort({ "cancellation.cancelledAt": -1 })
        .limit(PER_SOURCE)
        .lean(),
    count: (since) => Booking.countDocuments({ status: "cancelled", "cancellation.cancelledAt": { $gt: since } }),
    view: (b) => ({ id: b._id, at: b.cancellation?.cancelledAt, title: b.reference, name: b.customerDetails?.name, detail: short(b.cancellation?.reason, 100), date: b.preferredDate, href: `/admin/buchungen/${b._id}` }),
  },
  customer_new: {
    find: (since) => User.find({ role: "consumer", createdAt: { $gte: since }, anonymisedAt: null }).select("name createdAt emailVerified").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => User.countDocuments({ role: "consumer", createdAt: { $gt: since }, anonymisedAt: null }),
    view: (u) => ({ id: u._id, at: u.createdAt, name: u.name, status: u.emailVerified ? "verified" : "unverified", href: `/admin/kunden/${u._id}` }),
  },
  cleaner_new: {
    find: (since) => User.find({ role: "worker", createdAt: { $gte: since } }).select("name createdAt workerStatus").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => User.countDocuments({ role: "worker", createdAt: { $gt: since } }),
    view: (u) => ({ id: u._id, at: u.createdAt, name: u.name, status: u.workerStatus, href: `/admin/reinigungskraefte/${u._id}` }),
  },
  business_request: {
    find: (since) => BusinessRequest.find({ createdAt: { $gte: since } }).select("reference company.name status createdAt").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => BusinessRequest.countDocuments({ createdAt: { $gt: since } }),
    view: (r) => ({ id: r._id, at: r.createdAt, title: r.reference, name: r.company?.name, status: r.status, href: `/admin/anfragen/${r._id}` }),
  },
  contact_message: {
    find: (since) => ContactMessage.find({ createdAt: { $gte: since } }).select("name subject status createdAt").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => ContactMessage.countDocuments({ createdAt: { $gt: since } }),
    view: (m) => ({ id: m._id, at: m.createdAt, name: m.name, detail: short(m.subject, 100), status: m.status, href: "/admin/nachrichten" }),
  },
  application: {
    find: (since) => WorkerApplication.find({ createdAt: { $gte: since } }).select("name status createdAt").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => WorkerApplication.countDocuments({ createdAt: { $gt: since } }),
    view: (a) => ({ id: a._id, at: a.createdAt, name: a.name, status: a.status, href: `/admin/bewerbungen/${a._id}` }),
  },
  complaint: {
    find: (since) => Complaint.find({ createdAt: { $gte: since } }).select("bookingRef category status createdAt").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => Complaint.countDocuments({ createdAt: { $gt: since } }),
    view: (c) => ({ id: c._id, at: c.createdAt, title: c.bookingRef, detail: c.category, status: c.status, href: `/admin/beschwerden/${c._id}` }),
  },
  review: {
    find: (since) => Review.find({ createdAt: { $gte: since } }).select("rating comment createdAt booking").populate("booking", "reference").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => Review.countDocuments({ createdAt: { $gt: since } }),
    view: (r) => ({ id: r._id, at: r.createdAt, title: r.booking?.reference, rating: r.rating, detail: short(r.comment, 120), href: "/admin/bewertungen" }),
  },
  review_dispute: {
    find: (since) => Review.find({ "dispute.openedAt": { $gte: since } }).select("rating dispute.openedAt dispute.status booking").populate("booking", "reference").sort({ "dispute.openedAt": -1 }).limit(PER_SOURCE).lean(),
    count: (since) => Review.countDocuments({ "dispute.openedAt": { $gt: since } }),
    view: (r) => ({ id: r._id, at: r.dispute?.openedAt, title: r.booking?.reference, rating: r.rating, status: r.dispute?.status, href: "/admin/bewertungen" }),
  },
  message: {
    // Customer / cleaner messages in a booking chat (admin's own messages are not "new")
    find: (since) =>
      BookingMessage.find({ createdAt: { $gte: since }, authorRole: { $in: ["consumer", "worker"] } })
        .select("booking authorRole body createdAt")
        .populate("booking", "reference")
        .sort({ createdAt: -1 })
        .limit(PER_SOURCE)
        .lean(),
    count: (since) => BookingMessage.countDocuments({ createdAt: { $gt: since }, authorRole: { $in: ["consumer", "worker"] } }),
    view: (m) => ({ id: m._id, at: m.createdAt, title: m.booking?.reference, role: m.authorRole, detail: short(m.body, 120), href: m.booking ? `/admin/buchungen/${m.booking._id}#nachrichten` : "/admin/buchungen" }),
  },
  payout_failed: {
    find: (since) => Payout.find({ status: "failed", updatedAt: { $gte: since } }).select("reference amountCents updatedAt").sort({ updatedAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => Payout.countDocuments({ status: "failed", updatedAt: { $gt: since } }),
    view: (p) => ({ id: p._id, at: p.updatedAt, title: p.reference, amountCents: p.amountCents, href: "/admin/auszahlungen" }),
  },
  rewards_flag: {
    find: (since) => RewardFlag.find({ createdAt: { $gte: since } }).select("kind status createdAt").sort({ createdAt: -1 }).limit(PER_SOURCE).lean(),
    count: (since) => RewardFlag.countDocuments({ createdAt: { $gt: since } }),
    view: (f) => ({ id: f._id, at: f.createdAt, detail: f.kind, status: f.status, href: "/admin/rewards/pruefung" }),
  },
};

/** Feed of the last `days` days, newest first; `kinds` limits the sources. */
export const listUpdates = async ({ days = 30, kinds = UPDATE_KINDS, seenAt = null, limit = 300 } = {}) => {
  const since = new Date(Date.now() - days * 86400000);
  const lists = await Promise.all(
    kinds.map(async (kind) => (await SOURCES[kind].find(since)).map((doc) => ({ kind, ...SOURCES[kind].view(doc) })))
  );
  const items = lists
    .flat()
    .filter((i) => i.at)
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, limit)
    .map((i) => ({ ...i, isNew: !seenAt || new Date(i.at) > seenAt }));
  return items;
};

/** How many items are newer than the admin's "seen" time (per kind + total) */
export const countNew = async (seenAt) => {
  // First visit: count only the last 7 days, not the whole history
  const since = seenAt ?? new Date(Date.now() - 7 * 86400000);
  const counts = await Promise.all(UPDATE_KINDS.map(async (kind) => [kind, await SOURCES[kind].count(since)]));
  const byKind = Object.fromEntries(counts.filter(([, n]) => n > 0));
  return { total: Object.values(byKind).reduce((a, b) => a + b, 0), byKind };
};
