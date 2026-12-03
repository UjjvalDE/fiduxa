// E2E: admin "Neuigkeiten" feed
//   – admins only
//   – new bookings, cancellations, customer/cleaner sign-ups, business requests,
//     contact messages, applications, complaints, reviews, chat messages from
//     customers/cleaners (not admins), failed payouts, rewards flags
//   – newest first, filter by kind, "new" count + mark as read per admin
import { ROOT, prepareEnv, createChecker, apiClient } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_admin_updates");

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");

const { default: mongoose } = await import(ROOT + "/node_modules/mongoose/index.js");
const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: BookingMessage } = await import(ROOT + "/src/models/booking-message.model.js");
const { default: ContactMessage } = await import(ROOT + "/src/models/contact-message.model.js");
const { default: BusinessRequest } = await import(ROOT + "/src/models/business-request.model.js");
const { default: WorkerApplication } = await import(ROOT + "/src/models/worker-application.model.js");
const { default: Complaint } = await import(ROOT + "/src/models/complaint.model.js");
const { default: Payout } = await import(ROOT + "/src/models/payout.model.js");
const { default: RewardFlag } = await import(ROOT + "/src/models/reward-flag.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const call = apiClient(`http://127.0.0.1:${server.address().port}/api/v1`);
const { check, summary } = createChecker();

const pw = await bcrypt.hash("Password12345", 12);
const admin = await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
await User.create({ name: "Admin Two", email: "admin2@t.local", password: pw, role: "admin" });
const kim = await User.create({ name: "Kim Kunde", email: "kim@t.local", password: pw, role: "consumer", emailVerified: true });
await User.create({ name: "Wanda Worker", email: "wanda@t.local", password: pw, role: "worker", workerStatus: "pending_review" });
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const adminT = await login("admin@t.local");
const admin2T = await login("admin2@t.local");
const kimT = await login("kim@t.local");

const base = { customer: kim._id, serviceId: "home-cleaning", areaM2: 60, condition: "normal", frequency: "one-time", preferredDate: new Date(), slot: "09:00", customerDetails: { name: "Kim Kunde", email: "kim@t.local", phone: "030", address: "Weg 1", postcode: "10115" }, estimate: { totalCents: 7500, durationMinutes: 180 } };
const confirmed = await Booking.create({ ...base, reference: "FID-U-1", status: "confirmed" });
await Booking.create({ ...base, reference: "FID-U-2", status: "payment_pending" }); // abandoned checkout – not news
await Booking.create({ ...base, reference: "FID-U-3", status: "cancelled", cancellation: { cancelledAt: new Date(), reason: "Plans changed" } });
await BookingMessage.create({ booking: confirmed._id, author: kim._id, authorRole: "consumer", body: "Please bring a ladder" });
await BookingMessage.create({ booking: confirmed._id, author: admin._id, authorRole: "admin", body: "Sure!" }); // own message – not news
await ContactMessage.create({ name: "Ola", email: "ola@t.local", subject: "Question", message: "Hello", privacyAcceptedAt: new Date() });
await BusinessRequest.collection.insertOne({ reference: "BR-1", company: { name: "ACME GmbH" }, status: "new_request", createdAt: new Date(), updatedAt: new Date() });
await WorkerApplication.collection.insertOne({ name: "Bea Bewerberin", email: "bea@t.local", status: "new", createdAt: new Date(), updatedAt: new Date() });
await Complaint.collection.insertOne({ booking: confirmed._id, bookingRef: "FID-U-1", customer: kim._id, category: "quality", description: "x", status: "open", createdAt: new Date(), updatedAt: new Date() });
await Payout.collection.insertOne({ reference: "PO-1", status: "failed", amountCents: 4200, createdAt: new Date(), updatedAt: new Date() });
await RewardFlag.create({ kind: "self_referral", dedupeKey: "t:1" });

// ---------- access ----------
check("customer → 403", (await call("GET", "/admin/updates", null, kimT)).status === 403);
check("anonymous → 401", (await call("GET", "/admin/updates")).status === 401);

// ---------- feed ----------
let r = await call("GET", "/admin/updates", null, adminT);
const kinds = new Set(r.body.items?.map((i) => i.kind));
for (const k of ["booking_new", "booking_cancelled", "customer_new", "cleaner_new", "business_request", "contact_message", "application", "complaint", "message", "payout_failed", "rewards_flag"]) {
  check(`feed contains ${k}`, kinds.has(k), [...kinds]);
}
check("abandoned checkouts and the admin's own messages are not news", !r.body.items.some((i) => i.title === "FID-U-2") && !r.body.items.some((i) => i.kind === "message" && i.detail === "Sure!"));
check("newest first", r.body.items.every((i, n, a) => n === 0 || new Date(a[n - 1].at) >= new Date(i.at)));
check("every item links somewhere in the admin", r.body.items.every((i) => i.href?.startsWith("/admin")));
check("first visit: everything is new, count > 0", r.body.newCount > 0 && r.body.items.every((i) => i.isNew));
r = await call("GET", "/admin/updates?kind=complaint,application", null, adminT);
check("filter by kind", r.body.items.length === 2 && r.body.items.every((i) => ["complaint", "application"].includes(i.kind)));

// ---------- seen ----------
r = await call("POST", "/admin/updates/seen", null, adminT);
check("mark all as read", r.status === 200);
r = await call("GET", "/admin/updates/count", null, adminT);
check("→ 0 new for this admin", r.body.newCount === 0, r.body);
r = await call("GET", "/admin/updates/count", null, admin2T);
check("other admin still sees them as new (read state per admin)", r.body.newCount > 0);
await new Promise((res) => setTimeout(res, 20));
await ContactMessage.create({ name: "Max", email: "max@t.local", message: "New question", privacyAcceptedAt: new Date() });
r = await call("GET", "/admin/updates/count", null, adminT);
check("a new contact message → 1 new", r.body.newCount === 1, r.body);
r = await call("GET", "/admin/updates", null, adminT);
check("only the new item is marked new", r.body.items.filter((i) => i.isNew).length === 1 && r.body.items.find((i) => i.isNew).name === "Max");

const { failures } = summary();
server.close();
await mongoose.disconnect();
process.exit(failures ? 1 : 0);
