// E2E (service level): Fiduxa Rewards start bonus for cleanings from before the programme
//   – paid + completed cleanings earn floor(€ paid) points (also legacy bookings
//     without a Payment record), refunds deducted, cancelled/unpaid nothing
//   – demo-mode payments (production in test mode) earn nothing
//   – cash: proven → available, not proven → pending
//   – dry run = same totals, nothing written; re-run → no duplicates; no e-mails
//   – works while the programme is still switched off
import { ROOT, prepareEnv, createChecker } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_rewards_backfill");
delete process.env.LEGACY_PAYPAL_TESTS;
process.env.MOLLIE_LIVE_KEY = "live_backfilltestkey"; // makes "sandbox" payments count as demo payments

const { default: mongoose } = await import(ROOT + "/node_modules/mongoose/index.js");
const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: EmailMessage } = await import(ROOT + "/src/models/email.model.js");
const { default: RewardAccount } = await import(ROOT + "/src/models/reward-account.model.js");
const { default: RewardTransaction } = await import(ROOT + "/src/models/reward-transaction.model.js");
const { REWARDS } = await import(ROOT + "/src/config/pricing.js");
const { backfillPastCleanings } = await import(ROOT + "/src/services/rewards.service.js");
const { recalculateAccount } = await import(ROOT + "/src/services/rewards-ledger.service.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
REWARDS.enabled = false; // programme still off
const { check, summary } = createChecker();

const mk = (name, extra = {}) => User.create({ name, email: `${name.toLowerCase()}@t.local`, password: "x".repeat(60), role: "consumer", emailVerified: true, ...extra });
const ana = await mk("Ana");
const ben = await mk("Ben");
const worker = await User.create({ name: "Wolf", email: "wolf@t.local", password: "x".repeat(60), role: "worker" });
let n = 0;
const past = new Date(Date.now() - 200 * 86400000);
const booking = async (customer, cents, { payment = {}, status = "completed", withPayment = true, refundedCents = 0, workerPayout } = {}) => {
  n++;
  const b = await Booking.create({
    reference: `FID-B-${n}`, customer: customer._id, serviceId: "home-cleaning", areaM2: 60, condition: "normal", frequency: "one-time",
    preferredDate: past, slot: "09:00", status, job: { completedAt: past }, customerDetails: { name: customer.name, email: customer.email, phone: "030", address: "Weg 1", postcode: "10115" },
    estimate: { totalCents: cents, durationMinutes: 180 }, pricing: { priceCents: cents, totalCents: cents, payableCents: cents },
    payment: { method: "mollie", status: "paid", amountCents: cents, mode: "live", ...payment }, ...(workerPayout && { workerPayout }),
  });
  if (withPayment) {
    await Payment.create({ booking: b._id, customer: customer._id, purpose: "booking", provider: payment.method === "cash" ? "cash" : "mollie", mode: payment.mode ?? "live", status: refundedCents ? (refundedCents >= cents ? "refunded" : "partially_refunded") : "paid", amountCents: cents, refundedCents, currency: "EUR", checkoutSessionId: `tr_b${n}`, paidAt: past });
  }
  return b;
};

const online = await booking(ana, 7550); // 75 points
const legacy = await booking(ana, 4999, { withPayment: false }); // 49 points (no Payment record)
const partly = await booking(ana, 10000, { payment: { status: "partially_refunded" }, refundedCents: 3000 }); // 70 points
await booking(ana, 9000, { payment: { status: "refunded" }, refundedCents: 9000 }); // refunded → 0
await booking(ana, 6000, { status: "cancelled" }); // cancelled → 0
await booking(ana, 6000, { payment: { status: "unpaid" }, withPayment: false }); // unpaid → 0
const demo = await booking(ben, 8000, { payment: { mode: "sandbox" } }); // demo payment → 0
const cashOk = await booking(ben, 5000, { payment: { method: "cash", cashCollectedCents: 5000 }, workerPayout: { status: "paid", amountCents: 3000 } }); // 50 available
const cashOpen = await booking(ben, 4000, { payment: { method: "cash", cashCollectedCents: 4000 }, workerPayout: { status: "pending", amountCents: 2500 } }); // 40 pending
await booking(worker, 5000); // not a customer → 0

const dry = await backfillPastCleanings({ dryRun: true });
check("dry run: 5 cleanings, 2 customers, 244 points + 40 pending, nothing written", dry.bookings === 5 && dry.customers === 2 && dry.points === 75 + 49 + 70 + 50 && dry.pendingPoints === 40 && (await RewardTransaction.countDocuments()) === 0, dry);
const real = await backfillPastCleanings();
check("real run matches the dry run (works while the programme is off)", real.bookings === dry.bookings && real.points === dry.points && real.pendingPoints === dry.pendingPoints, real);
const pts = async (b) => (await RewardTransaction.findOne({ idempotencyKey: `earn:${b._id}` }).lean())?.points ?? 0;
check("online 75,50 € → 75 points", (await pts(online)) === 75);
check("legacy booking without payment record → 49 points", (await pts(legacy)) === 49);
check("partly refunded 100 € − 30 € → 70 points", (await pts(partly)) === 70);
check("demo-mode payment → no points", (await pts(demo)) === 0);
const cashTx = await RewardTransaction.findOne({ idempotencyKey: `earn:${cashOpen._id}` }).lean();
check("cash not proven → pending; proven cash → available", cashTx.status === "pending" && cashTx.holdReason === "cash" && (await RewardTransaction.findOne({ idempotencyKey: `earn:${cashOk._id}` })).status === "available");
check("marked as start bonus", (await RewardTransaction.findOne({ idempotencyKey: `earn:${online._id}` })).basis.backfill === true);
check("balances: Ana 194 available, Ben 50 available + 40 pending", (await RewardAccount.findOne({ customer: ana._id })).availablePoints === 194 && (await RewardAccount.findOne({ customer: ben._id })).pendingPoints === 40);
const again = await backfillPastCleanings();
check("re-run → nothing credited twice", again.bookings === 0 && (await RewardTransaction.countDocuments({ type: "earn" })) === 5);
check("no e-mails for the start bonus", (await EmailMessage.countDocuments()) === 0);
check("cached balances equal the ledger", !Object.keys(await recalculateAccount(ana._id)).length && !Object.keys(await recalculateAccount(ben._id)).length);

const { failures } = summary();
await mongoose.disconnect();
process.exit(failures ? 1 : 0);
