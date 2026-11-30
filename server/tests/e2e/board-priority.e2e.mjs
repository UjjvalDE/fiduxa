import { createHash } from "node:crypto";
import { ROOT, prepareEnv, createChecker, apiClient, startPayPalMock, BERLIN_WIDE } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_board_priority");
process.env.ASSIGNMENT_MODE = "board"; // first cleaner to accept gets the job
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: Promotion } = await import(ROOT + "/src/models/promotion.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { confirmBooking } = await import(ROOT + "/src/services/booking-lifecycle.service.js");
const { assignAfterConfirmation } = await import(ROOT + "/src/services/auto-assign.service.js");
const { advanceOpenJobs, jobTimeRange } = await import(ROOT + "/src/services/job-dispatch.service.js");
const { POLICIES } = await import(ROOT + "/src/config/pricing.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const call = apiClient(`http://127.0.0.1:${server.address().port}/api/v1`);
const { check, summary } = createChecker();
const sha = (v) => createHash("sha256").update(v).digest("hex");
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const adminT = await login("admin@t.local");
await call("POST", "/admin/slots", { from: day(1), to: day(20), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);

const mkWorker = (name, email, start, end) =>
  User.create({
    name, email, password: pw, role: "worker", workerStatus: "approved", emailVerified: true,
    availability: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start, end })),
    workerProfile: { address: "Str 1, 10115 Berlin", serviceAreas: ["Berlin"], petsOk: true, ...BERLIN_WIDE },
    bankAccountLast4: "1234", bankAccountHolder: name,
  });
// 12 cleaners free all day, all in Mitte
const workers = [];
for (let i = 1; i <= 12; i++) workers.push(await mkWorker(`Cleaner ${String(i).padStart(2, "0")}`, `c${i}@t.local`, "07:00", "20:00"));

const register = async (name, email) => {
  const r = await call("POST", "/auth/register", { name, email, password: "Password12345", phone: "030 1111111" });
  const token = `verify-${email}`;
  await User.updateOne({ email }, { emailVerificationTokenHash: sha(token), emailVerificationExpires: new Date(Date.now() + 3600e3) });
  await call("POST", "/auth/verify-email", { token });
  return r.body.token;
};
const carlT = await register("Carl Kunde", "carl@t.local");
const doraT = await register("Dora Kundin", "dora@t.local");

const base = { serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180 }; // 3 h × €25 = €75
const contact = (email) => ({ name: "Kunde", email, phone: "030 1111111", postcode: "10115", address: "Invalidenstr. 5" });
const slotsOf = async (d, extra = "") => (await call("GET", `/bookings/availability?date=${d}&duration=180${extra}`)).body.data ?? [];
const book = async (token, d, start, extra = {}) => {
  const all = await slotsOf(d);
  const t = all.find((s) => s.startTime === start);
  return call("POST", "/bookings", { ...base, ...contact("x@t.local"), preferredDate: d, slotId: t.windowId, startTime: start, earlyStartConsent: true, paymentMethod: "paypal", ...extra }, token);
};

// ---------- New job: top 10 cleaners first ----------
const confirmNew = async (token, d, start, extra = {}) => {
  const r = await book(token, d, start, { ...contact("carl@t.local"), ...extra });
  let b = await Booking.findById(r.body.booking?.id ?? r.body.booking?._id);
  await confirmBooking(b, { note: "test paid", paid: true });
  const res = await assignAfterConfirmation(b);
  return { res, b: await Booking.findById(b._id), status: r.status };
};
check("board mode is on", POLICIES.assignment.mode === "board" && POLICIES.assignment.priorityTopN === 10 && POLICIES.assignment.priorityMinutes === 60, POLICIES.assignment);
const { res, b: job } = await confirmNew(carlT, day(4), "09:00");
const top = job.jobOffer.priorityWorkers.map(String);
const mins = (new Date(job.jobOffer.priorityUntil) - Date.now()) / 60000;
check("job offered (not auto-assigned), 10 cleaners in the priority window for ~60 min", res.state === "offered" && !job.assignedWorker && top.length === 10 && mins > 58 && mins <= 60, { res: res.state, n: top.length, mins });
const outsider = workers.find((w) => !top.includes(String(w._id)));
const insider = workers.find((w) => top.includes(String(w._id)));
const outT = await login(outsider.email);
const inT = await login(insider.email);
let r = await call("GET", "/worker/jobs/open", null, inT);
const mine = r.body.jobs?.find((j) => j.reference === job.reference);
check("top cleaner sees the job, marked as priority", Boolean(mine?.priority?.until), mine);
r = await call("GET", "/worker/jobs/open", null, outT);
check("cleaner outside the top 10 does not see it yet", !r.body.jobs?.some((j) => j.reference === job.reference), r.body.jobs?.map((j) => j.reference));
r = await call("POST", `/worker/jobs/${job._id}/accept`, {}, outT);
check("… and cannot accept it (409 priority, opensAt)", r.status === 409 && r.body.reason === "priority" && r.body.opensAt, [r.status, r.body]);

// ---------- After 1 hour: open for everyone, first accept wins ----------
let adv = await advanceOpenJobs(Date.now() + 61 * 60000);
check("window over → job opened for everyone", adv.opened === 1 && (await Booking.findById(job._id)).jobOffer.openedAt, adv);
r = await call("GET", "/worker/jobs/open", null, outT);
check("now the other cleaners see it (no priority badge)", r.body.jobs?.some((j) => j.reference === job.reference && !j.priority), { body: r.body, offer: (await Booking.findById(job._id)).jobOffer });
const race = await Promise.all([outT, inT].map((t) => call("POST", `/worker/jobs/${job._id}/accept`, {}, t)));
check("two cleaners accept at once: exactly one gets it", race.filter((x) => x.status === 200).length === 1 && race.filter((x) => x.status === 409).length === 1, race.map((x) => x.status));
check("job assigned to the winner", (await Booking.findById(job._id)).assignedWorker != null, null);

// ---------- Cancelled shift goes to everyone at once ----------
{
  const { b: shift } = await confirmNew(carlT, day(7), "09:00");
  const tops = shift.jobOffer.priorityWorkers.map(String);
  const inW = workers.find((w) => tops.includes(String(w._id)));
  const outW = workers.find((w) => !tops.includes(String(w._id)));
  const inTok = await login(inW.email);
  const outTok = await login(outW.email);
  let x = await call("POST", `/worker/jobs/${shift._id}/accept`, {}, inTok);
  check("top cleaner accepts during the window", x.status === 200, [x.status, x.body.message]);
  x = await call("POST", `/worker/jobs/${shift._id}/release`, { reason: "Krank" }, inTok);
  check("cleaner cancels the shift", x.status === 200, [x.status, x.body.message]);
  x = await call("GET", "/worker/jobs/open", null, outTok);
  const seen = x.body.jobs?.find((j) => j.reference === shift.reference);
  check("cancelled shift is open to EVERY free cleaner at once (no window), with pay shown", Boolean(seen) && !seen.priority && seen.pay?.amountCents > 0, seen);
  x = await call("POST", `/worker/jobs/${shift._id}/accept`, {}, outTok);
  check("…and another cleaner can take it right away", x.status === 200, [x.status, x.body.message]);
  x = await call("GET", "/worker/jobs", null, outTok);
  const mine = (x.body.jobs ?? []).find((j) => j.reference === shift.reference);
  check("own upcoming shift shows the earnings after commission", mine?.pay?.amountCents > 0 && mine.pay.final === false, mine?.pay);
}

// ---------- Nobody accepts → automatic fallback 24 h before ----------
const { b: lonely } = await confirmNew(doraT, day(6), "10:00", contact("dora@t.local"));
check("second job also offered to the top 10", lonely.jobOffer.priorityWorkers.length === 10 && !lonely.assignedWorker, lonely.jobOffer);
const start = jobTimeRange(lonely).start.getTime();
adv = await advanceOpenJobs(start - 30 * 3600e3); // 30 h before: window long over, still before the fallback point
check("30 h before: opened, no fallback yet", adv.opened === 1 && adv.fallback === 0 && !(await Booking.findById(lonely._id)).assignedWorker, adv);
adv = await advanceOpenJobs(start - 23 * 3600e3); // 23 h before: fallback
let done = await Booking.findById(lonely._id);
// Cleaner confirmation: the fallback is an OFFER to the best free cleaner, not final yet
const fallbackWorker = workers.find((w) => String(w._id) === String(done.assignment?.offer?.worker));
check("23 h before nobody accepted → best free cleaner gets an offer to confirm (not final yet)",
  adv.fallback === 1 && !done.assignedWorker && done.assignment.state === "offered" && fallbackWorker && done.assignment.offer.source === "fallback" && done.jobOffer.fallbackAt,
  { adv, offer: done.assignment?.offer });
r = await call("POST", `/worker/jobs/${lonely._id}/offer/accept`, {}, await login(fallbackWorker.email));
done = await Booking.findById(lonely._id);
check("…the cleaner confirms → assigned", r.status === 200 && String(done.assignedWorker) === String(fallbackWorker._id) && done.assignment.state === "assigned", [r.status, r.body]);
adv = await advanceOpenJobs(start - 22 * 3600e3);
check("fallback runs only once", adv.fallback === 0, adv);

// ---------- Cleaner code in board mode: assigned directly ----------
const c5T = await login("c5@t.local");
const code = (await call("POST", "/worker/discount-codes", { discountPct: 10 }, c5T)).body.data.code;
const evaT = await register("Eva Kundin", "eva@t.local");
const { res: coded, b: codedJob } = await confirmNew(evaT, day(5), "09:00", { ...contact("eva@t.local"), promoCode: code });
// Cleaner confirmation: offered straight to that cleaner (no window, not on the board) – final once they accept
check("cleaner-code booking is offered straight to that cleaner (no window)",
  ["offered"].includes(coded.state) && !codedJob.assignedWorker && String(codedJob.assignment?.offer?.worker) === String(workers[4]._id) && codedJob.assignment.offer.source === "code" && !codedJob.jobOffer?.priorityWorkers?.length,
  { s: coded.state, offer: codedJob.assignment?.offer });
r = await call("GET", "/worker/jobs/open", null, c5T);
check("…it is not on the open board, it is in the cleaner's offers", !r.body.jobs?.some((j) => j.reference === codedJob.reference) && (await call("GET", "/worker/jobs/offers", null, c5T)).body.offers?.some((o) => o.reference === codedJob.reference), r.body.jobs?.map((j) => j.reference));
r = await call("POST", `/worker/jobs/${codedJob._id}/offer/accept`, {}, c5T);
check("…the code's cleaner confirms → assigned", r.status === 200 && String((await Booking.findById(codedJob._id)).assignedWorker) === String(workers[4]._id), [r.status, r.body]);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
await paypal.close?.();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
