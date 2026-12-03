// E2E (service level): Fiduxa Rewards e-mails + hourly job
//   – earned / redeemed / reversed / referral / friend-bonus e-mails: once each,
//     in the customer's language, never for inactive accounts
//   – expiry reminders 30 / 7 / 0 days: one per customer and day, not repeated
//   – expiry: points expire per lot, one "expired" e-mail per customer
//   – stale reservations of expired bookings are released; ledger drift check
// Separate test DB; e-mails are only queued in the outbox (no SMTP).
import { ROOT, prepareEnv, createChecker } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_rewards_notify");

const { default: mongoose } = await import(ROOT + "/node_modules/mongoose/index.js");
const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: EmailMessage } = await import(ROOT + "/src/models/email.model.js");
const { default: RewardTransaction } = await import(ROOT + "/src/models/reward-transaction.model.js");
const { default: RewardReservation } = await import(ROOT + "/src/models/reward-reservation.model.js");
const { REWARDS } = await import(ROOT + "/src/config/pricing.js");
const L = await import(ROOT + "/src/services/rewards-ledger.service.js");
const { notifyRewardEvent, sendExpiryReminders, notifyReferralStep } = await import(ROOT + "/src/services/rewards-notify.service.js");
const { expirePoints, releaseStaleReservations, checkLedgerDrift } = await import(ROOT + "/src/services/rewards-jobs.service.js");
const { default: Referral } = await import(ROOT + "/src/models/referral.model.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
Object.assign(REWARDS, { enabled: true, referralsEnabled: true, redemptionEnabled: true });
const { check, summary } = createChecker();
const mails = (to, template) => EmailMessage.countDocuments({ to, ...(template && { template }) });
const DAY = 86400000;

const de = await User.create({ name: "Dora Deutsch", email: "dora@t.local", password: "x".repeat(60), role: "consumer", preferredLanguage: "de", emailVerified: true });
const en = await User.create({ name: "Evan English", email: "evan@t.local", password: "x".repeat(60), role: "consumer", preferredLanguage: "en", emailVerified: true });
const gone = await User.create({ name: "Gone", email: "gone@t.local", password: "x".repeat(60), role: "consumer", isActive: false });

// ---------- earned ----------
const e1 = await L.creditPoints({ customer: de._id, type: "earn", points: 45, bookingRef: "FX-1", idempotencyKey: "earn:n1" });
await notifyRewardEvent({ customer: de._id, earnTx: e1.tx });
await notifyRewardEvent({ customer: de._id, earnTx: e1.tx });
check("points earned → one e-mail (duplicate event ignored)", (await mails("dora@t.local", "rewards.earned")) === 1);
const deMail = await EmailMessage.findOne({ to: "dora@t.local", template: "rewards.earned" }).lean();
check("German customer gets the German text incl. balance", /Punkte/.test(deMail.subject) && /45 Punkte/.test(deMail.text) && /2,25/.test(deMail.text), deMail.subject);
const e2 = await L.creditPoints({ customer: en._id, type: "earn", points: 120, idempotencyKey: "earn:n2" });
await notifyRewardEvent({ customer: en._id, earnTx: e2.tx });
check("English customer gets the English text", /You've earned/.test((await EmailMessage.findOne({ to: "evan@t.local" }).lean()).subject));
const g1 = await L.creditPoints({ customer: gone._id, type: "earn", points: 10, idempotencyKey: "earn:n3" });
await notifyRewardEvent({ customer: gone._id, earnTx: g1.tx });
check("inactive account → no e-mail", (await mails("gone@t.local")) === 0);
const pend = await L.creditPoints({ customer: de._id, type: "earn", points: 20, status: "pending", holdReason: "cash", idempotencyKey: "earn:n4" });
await notifyRewardEvent({ customer: de._id, earnTx: pend.tx });
check("pending (cash) points → no 'earned' e-mail yet", (await mails("dora@t.local", "rewards.earned")) === 1);

// ---------- redeemed / reversed ----------
const bookingId = new mongoose.Types.ObjectId();
await L.reservePoints({ customer: en._id, booking: bookingId, points: 100, discountCents: 500 });
const resv = await L.captureReservation(bookingId, { bookingRef: "FX-9" });
await notifyRewardEvent({ customer: en._id, redeemed: resv });
await notifyRewardEvent({ customer: en._id, redeemed: resv });
check("points redeemed → one e-mail with the saving", (await mails("evan@t.local", "rewards.redeemed")) === 1 && /€5\.00|5\.00/.test((await EmailMessage.findOne({ template: "rewards.redeemed" }).lean()).text));
const rev = await L.reverseCredit({ original: e1.tx, points: 10, idempotencyKey: "rev:n1", reason: "Refund" });
await notifyRewardEvent({ customer: de._id, reversal: rev });
check("points reversed → e-mail with the reason", (await mails("dora@t.local", "rewards.reversed")) === 1 && /erstattet/.test((await EmailMessage.findOne({ template: "rewards.reversed" }).lean()).text));

// ---------- referral mails ----------
const referral = await Referral.create({ referrer: de._id, referred: en._id, code: "ABCDEFGH" });
await notifyReferralStep(referral._id, "registered");
await notifyReferralStep(referral._id, "registered");
await notifyReferralStep(referral._id, "booked");
check("inviter step e-mails: registered + booked, once each", (await mails("dora@t.local", "rewards.referral_registered")) === 1 && (await mails("dora@t.local", "rewards.referral_booked")) === 1);
const rr = await L.creditPoints({ customer: de._id, type: "referral_referrer", points: 200, referral: referral._id, idempotencyKey: "ref:n:r" });
const rf = await L.creditPoints({ customer: en._id, type: "referral_friend", points: 100, referral: referral._id, idempotencyKey: "ref:n:f" });
await notifyRewardEvent({ customer: en._id, referralResult: { referrer: rr.tx, friend: rf.tx } });
await notifyRewardEvent({ customer: en._id, referralResult: { referrer: rr.tx, friend: rf.tx } });
check("referral reward + friend bonus e-mails, once each", (await mails("dora@t.local", "rewards.referral_rewarded")) === 1 && (await mails("evan@t.local", "rewards.friend_bonus")) === 1);
check("referral e-mails never name the other person", !/Evan|Dora/.test((await EmailMessage.findOne({ template: "rewards.referral_rewarded" }).lean()).text.replace(/Hallo Dora/, "")));

// ---------- reminders ----------
const now = new Date();
const lotSoon = await L.creditPoints({ customer: de._id, type: "adjust_credit", points: 70, idempotencyKey: "lot:soon" });
await RewardTransaction.updateOne({ _id: lotSoon.tx._id }, { $set: { expiresAt: new Date(now.getTime() + 25 * DAY) } });
let sent = await sendExpiryReminders(now, [30, 7, 0]);
check("lot expiring in 25 days → 30-day reminder", sent >= 1 && (await mails("dora@t.local", "rewards.expiring_30")) === 1);
await sendExpiryReminders(now, [30, 7, 0]);
check("job runs again → reminder not repeated", (await mails("dora@t.local", "rewards.expiring_30")) === 1);
await sendExpiryReminders(new Date(now.getTime() + 19 * DAY), [30, 7, 0]);
check("6 days before → 7-day reminder (once)", (await mails("dora@t.local", "rewards.expiring_7")) === 1);

// ---------- expiry ----------
const expiredCount = await expirePoints(new Date(now.getTime() + 26 * DAY));
check("expiry job: the lot expires, one 'expired' e-mail", expiredCount >= 1 && (await mails("dora@t.local", "rewards.expired")) === 1);
await expirePoints(new Date(now.getTime() + 27 * DAY));
check("expiry job again → no second e-mail", (await mails("dora@t.local", "rewards.expired")) === 1);

// ---------- stale reservations ----------
const b = await Booking.collection.insertOne({ status: "expired", reference: "FX-OLD", customer: en._id, createdAt: new Date() });
await L.creditPoints({ customer: en._id, type: "adjust_credit", points: 200, idempotencyKey: "lot:en2" });
await L.reservePoints({ customer: en._id, booking: b.insertedId, points: 150, discountCents: 750 });
await RewardReservation.collection.updateOne({ booking: b.insertedId }, { $set: { updatedAt: new Date(Date.now() - 2 * 3600 * 1000) } });
check("reservation of an expired booking is released by the job", (await releaseStaleReservations()) === 1 && (await RewardReservation.findOne({ booking: b.insertedId })).status === "released");
check("ledger drift check: no differences", (await checkLedgerDrift({ sinceMs: DAY })) === 0);

const { failures } = summary();
await mongoose.disconnect();
process.exit(failures ? 1 : 0);
