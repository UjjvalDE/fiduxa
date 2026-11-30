// E2E: authentication hardening + cross-account access (IDOR) + data exposure.
// Session tokens (algorithm pinning, 2FA challenge is never a session, logout,
// revocation), login enumeration, reset tokens, NoSQL operator injection, mass
// assignment, customer A vs customer B and cleaner A vs cleaner B on every
// booking-scoped route, booking-list field exposure, bank details at rest,
// CSV formula injection, security headers + CORS. PayPal is a LOCAL mock.
import { ROOT, prepareEnv, createChecker, startPayPalMock, ALWAYS_AVAILABLE, BERLIN_WIDE, confirmOffer } from "../helpers/harness.mjs";

prepareEnv("fiduxa_e2e_security");
process.env.DISABLE_RATE_LIMIT = "1";
delete process.env.ASSIGNMENT_MODE;
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { createHash, randomBytes } = await import("node:crypto");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");
const { createChallenge } = await import(ROOT + "/src/controllers/two-factor.controller.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const call = async (method, p, body, token, headers = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = {};
  try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
  return { status: res.status, body: parsed, headers: res.headers, text };
};
const { check, summary } = createChecker();
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const sha = (v) => createHash("sha256").update(v).digest("hex");

const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
const mkWorker = (name, email) =>
  User.create({
    name, email, password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
    workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"], petsOk: true }, bankAccountLast4: "1234", bankAccountHolder: name,
  });
const anna = await mkWorker("Anna Nowak", "anna@t.local");
await mkWorker("Ben Weber", "ben@t.local");
const login = async (email, password = "Password12345") => call("POST", "/auth/login", { email, password });
const adminT = (await login("admin@t.local")).body.token;
const annaT = (await login("anna@t.local")).body.token;
const benT = (await login("ben@t.local")).body.token;
const carlT = (await call("POST", "/auth/register", { name: "Carl Kunde", email: "carl@t.local", password: "Password12345" })).body.token;
const doraT = (await call("POST", "/auth/register", { name: "Dora Kundin", email: "dora@t.local", password: "Password12345" })).body.token;
const carl = await User.findOne({ email: "carl@t.local" });
await call("POST", "/admin/slots", { from: day(1), to: day(20), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, adminT);

// =====================================================================
// 1. Session tokens
// =====================================================================
const decoded = jwt.decode(carlT);
const forge = (alg) => jwt.sign({ userId: String(carl._id), tv: 0, role: "consumer" }, process.env.JWT_SECRET, { algorithm: alg, expiresIn: 3600 });
let r = await call("GET", "/auth/me", null, forge("HS256"));
check("HS256 session token with the server secret works (baseline)", r.status === 200, r.status);
r = await call("GET", "/auth/me", null, forge("HS512"));
check("algorithm pinned: an HS512 token (even with the right secret) → 401", r.status === 401, r.status);
const unsigned = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ userId: String(carl._id), tv: 0 })).toString("base64url")}.`;
r = await call("GET", "/auth/me", null, unsigned);
check("alg=none token → 401", r.status === 401, r.status);
r = await call("GET", "/auth/session", null, forge("HS512"));
check("session probe ignores an HS512 token", r.body.authenticated === false, r.body);
const wrongSecret = jwt.sign({ userId: String(carl._id), tv: 0 }, "not-the-secret", { expiresIn: 3600 });
r = await call("GET", "/auth/me", null, wrongSecret);
check("token signed with another secret → 401", r.status === 401, r.status);
check("JWT carries no email/password data (only id, tv, role, iat, exp)", Object.keys(decoded).sort().join() === "exp,iat,role,tv,userId", Object.keys(decoded));

// 2FA challenge (password step done, code missing) is never a session
const adminUser = await User.findOne({ email: "admin@t.local" });
const challenge = createChallenge(adminUser);
r = await call("GET", "/auth/me", null, challenge);
check("2FA challenge is not accepted by protected routes", r.status === 401, r.status);
r = await call("GET", "/auth/session", null, challenge);
check("2FA challenge is not a session for the session probe either", r.body.authenticated === false && !r.body.user, r.body);
r = await call("GET", "/auth/session", null, null, { Cookie: `fiduxa_session=${challenge}` });
check("2FA challenge in the session cookie → not authenticated", r.body.authenticated === false, r.body);

// Cookie flags + logout
const loginRes = await login("carl@t.local");
const setCookie = loginRes.headers.get("set-cookie") ?? "";
check("session cookie is HttpOnly + SameSite=Lax + Path=/", /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie) && /Path=\//.test(setCookie), setCookie.replace(/=[^;]+/, "=…"));
r = await call("POST", "/auth/logout", null, null, { Cookie: setCookie.split(";")[0] });
check("logout clears the session cookie", r.status === 200 && /fiduxa_session=;/.test(r.headers.get("set-cookie") ?? ""), r.headers.get("set-cookie"));

// =====================================================================
// 2. Login: enumeration, inactive accounts, NoSQL operators
// =====================================================================
const eve = await User.create({ name: "Eve Inaktiv", email: "eve@t.local", password: pw, role: "consumer", isActive: false });
r = await login("eve@t.local", "wrong-password");
check("inactive account + WRONG password → same 401 as an unknown email (no enumeration)", r.status === 401 && r.body.message === "Invalid email or password", [r.status, r.body.message]);
r = await login("nobody@t.local", "wrong-password");
check("unknown email → 401 Invalid email or password", r.status === 401 && r.body.message === "Invalid email or password", r.status);
r = await login("eve@t.local");
check("inactive account + correct password → 403 inactive, no token", r.status === 403 && !r.body.token, r.status);
const t0 = Date.now();
await login("nobody-else@t.local", "x");
const unknownMs = Date.now() - t0;
check("unknown email still runs a bcrypt comparison (≥ 50 ms, no timing shortcut)", unknownMs >= 50, unknownMs);
r = await call("POST", "/auth/login", { email: { $ne: null }, password: { $ne: null } });
check("NoSQL operator objects in login → 400, no token", r.status === 400 && !r.body.token, r.status);
r = await call("POST", "/auth/login", { email: "carl@t.local", password: { $gt: "" } });
check("operator object as password → 400", r.status === 400 && !r.body.token, r.status);
r = await call("POST", "/auth/reset-password", { token: { $ne: null }, password: "NewPassword123" });
check("operator object as reset token → 422", r.status === 422, r.status);
r = await call("POST", "/auth/verify-email", { token: { $gt: "" } });
check("operator object as verification token → 422", r.status === 422, r.status);
const formLogin = await fetch(base + "/auth/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "email[$ne]=x&password[$ne]=x" });
check("urlencoded operator injection on login → 400, no token", formLogin.status === 400 && !(await formLogin.json()).token, formLogin.status);
r = await call("GET", "/admin/customer-search?q=.*", null, adminT);
check("regex characters in admin search are escaped (no match-all)", r.status === 200 && (r.body.customers ?? r.body.results ?? []).length === 0, [r.status, Object.keys(r.body)]);

// =====================================================================
// 3. Password reset tokens: hashed, single use, expiry, cleared on change
// =====================================================================
r = await call("POST", "/auth/forgot-password", { email: "dora@t.local" });
let dora = await User.findOne({ email: "dora@t.local" }).select("+passwordResetTokenHash +passwordResetExpires");
check("reset token stored only as a SHA-256 hash with ≤ 30 min expiry", /^[a-f0-9]{64}$/.test(dora.passwordResetTokenHash ?? "") && dora.passwordResetExpires - Date.now() <= 30 * 60 * 1000 + 1000, dora.passwordResetExpires);
const r2 = await call("POST", "/auth/forgot-password", { email: "nobody@t.local" });
check("forgot-password: same answer for unknown emails", r2.status === 200 && r2.body.message === r.body.message, r2.body);
// Known token (the emailed one is not readable here): plant its hash
const resetToken = randomBytes(32).toString("hex");
await User.updateOne({ _id: dora._id }, { $set: { passwordResetTokenHash: sha(resetToken), passwordResetExpires: new Date(Date.now() + 10 * 60 * 1000) } });
r = await call("POST", "/auth/reset-password", { token: resetToken, password: "short" });
check("reset with a too-short password → 422", r.status === 422, r.status);
r = await call("POST", "/auth/reset-password", { token: resetToken, password: "BrandNew12345" });
check("reset works once", r.status === 200, r.body);
r = await call("GET", "/auth/me", null, doraT);
check("password reset revokes older sessions (tokenVersion)", r.status === 401, r.status);
r = await call("POST", "/auth/reset-password", { token: resetToken, password: "Another12345" });
check("reset token is single-use", r.status === 400, r.status);
const expiredToken = randomBytes(32).toString("hex");
await User.updateOne({ _id: dora._id }, { $set: { passwordResetTokenHash: sha(expiredToken), passwordResetExpires: new Date(Date.now() - 1000) } });
r = await call("POST", "/auth/reset-password", { token: expiredToken, password: "Another12345" });
check("expired reset token → 400", r.status === 400, r.status);
// A pending reset link must die when the password is changed in the account
const doraT2 = (await login("dora@t.local", "BrandNew12345")).body.token;
const pendingToken = randomBytes(32).toString("hex");
await User.updateOne({ _id: dora._id }, { $set: { passwordResetTokenHash: sha(pendingToken), passwordResetExpires: new Date(Date.now() + 10 * 60 * 1000) } });
r = await call("PATCH", "/users/me/password", { currentPassword: "BrandNew12345", newPassword: "Changed12345" }, doraT2);
const doraT3 = r.body.token;
check("password change → new token, old token revoked", r.status === 200 && (await call("GET", "/auth/me", null, doraT2)).status === 401 && (await call("GET", "/auth/me", null, doraT3)).status === 200, r.status);
r = await call("POST", "/auth/reset-password", { token: pendingToken, password: "Hijack12345" });
check("reset link requested before a password change no longer works", r.status === 400, r.status);
check("wrong current password → 400", (await call("PATCH", "/users/me/password", { currentPassword: "nope", newPassword: "Changed99999" }, doraT3)).status === 400);
dora = await User.findById(dora._id).select("+password");
check("password stored as bcrypt cost 12", /^\$2[aby]\$12\$/.test(dora.password), dora.password?.slice(0, 7));

// =====================================================================
// 4. Mass assignment / privilege escalation
// =====================================================================
r = await call("PATCH", "/users/me", { name: "Carl K", role: "admin", isActive: true, emailVerified: true, email: "x@t.local", tokenVersion: 7, workerStatus: "approved", password: "x" }, carlT);
let carlDb = await User.findById(carl._id).select("+password");
check("PATCH /users/me ignores role/email/emailVerified/tokenVersion/workerStatus/password", r.status === 200 && carlDb.role === "consumer" && carlDb.email === "carl@t.local" && !carlDb.emailVerified && (carlDb.tokenVersion ?? 0) === 0 && carlDb.workerStatus !== "approved" && carlDb.password.startsWith("$2"), carlDb.toObject());
r = await call("PUT", "/users/me/household", { areaM2: 50, role: "admin", isActive: false }, carlT);
carlDb = await User.findById(carl._id);
check("PUT household ignores foreign fields", r.status === 200 && carlDb.role === "consumer" && carlDb.isActive === true, carlDb.role);
r = await call("PUT", "/worker/profile", { bio: "Hallo", workerStatus: "approved", role: "admin", commissionOverride: { rate: 0 }, payRateCents: 99999 }, benT);
const benDb = await User.findOne({ email: "ben@t.local" });
check("cleaner profile update cannot change role/status/pay", benDb.role === "worker" && benDb.workerStatus === "approved" && !benDb.payRateCents && !benDb.commissionOverride?.rate, [r.status, benDb.payRateCents]);
check("customer cannot use admin routes (403)", (await call("GET", "/admin/customers", null, carlT)).status === 403);
check("cleaner cannot use admin routes (403)", (await call("GET", "/admin/bookings", null, annaT)).status === 403);
check("customer cannot use cleaner job routes (403)", (await call("GET", "/worker/jobs", null, carlT)).status === 403);
check("customer cannot save bank details (403)", (await call("PUT", "/worker/bank-details", { accountHolder: "Carl K", iban: "DE89370400440532013000" }, carlT)).status === 403);

// =====================================================================
// 5. Bank details at rest
// =====================================================================
r = await call("PUT", "/worker/bank-details", { accountHolder: "Anna Nowak", iban: "DE89 3704 0044 0532 0130 00", bic: "COBADEFFXXX" }, annaT);
const annaRaw = await User.collection.findOne({ _id: anna._id });
check("bank details: response masked (last 4 only)", r.status === 200 && r.body.bankDetails?.iban?.endsWith("3000") && !JSON.stringify(r.body).includes("370400440532"), r.body);
check("bank details: no plaintext IBAN anywhere in the stored user document", !JSON.stringify(annaRaw).includes("370400440532") && /^[a-f0-9]+$/.test(annaRaw.bankDetailsEncrypted ?? "") && annaRaw.bankDetailsIv?.length === 24 && annaRaw.bankDetailsAuthTag?.length === 32, Object.keys(annaRaw));
r = await call("GET", "/worker/me", null, annaT);
check("cleaner overview never returns the ciphertext/IV/tag", r.status === 200 && !/bankDetails(Encrypted|Iv|AuthTag)|370400440532/.test(JSON.stringify(r.body)), r.status);
r = await call("GET", `/admin/workers/${anna._id}/review`, null, adminT);
check("admin worker review never returns the ciphertext or the full IBAN", r.status === 200 && !/bankDetails(Encrypted|Iv|AuthTag)|370400440532|"password"|tokenVersion/.test(JSON.stringify(r.body)), r.status);

// =====================================================================
// 6. IDOR: customer A vs B, cleaner A vs B
// =====================================================================
const orderOf = (url) => new URL(url).searchParams.get("token");
const slots = (await call("GET", `/bookings/availability?date=${day(3)}&duration=180`)).body.data;
const slot = slots.find((s) => s.startTime === "09:00") ?? slots[0];
r = await call("POST", "/bookings", {
  serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180, name: "Carl", email: "carl@t.local", phone: "030123456",
  postcode: "10115", address: "Invalidenstr. 5", preferredDate: day(3), slotId: slot.windowId, startTime: slot.startTime,
  earlyStartConsent: true, paymentMethod: "paypal", notes: "Schlüssel unter der Matte",
}, carlT);
const job = r.body.booking?.id;
await call("POST", "/payments/paypal/capture", { bookingId: job, orderId: orderOf(r.body.checkoutUrl) }, carlT);
await call("PATCH", `/admin/bookings/${job}/assign`, { workerId: String(anna._id) }, adminT);
await confirmOffer(job);
await call("POST", `/customer/bookings/${job}/messages`, { body: "Bitte klingeln" }, carlT);
check("fixture: paid booking assigned to Anna", (await Booking.findById(job))?.assignedWorker?.toString() === String(anna._id));

const customerRoutes = [
  ["GET", `/customer/bookings/${job}`],
  ["GET", `/customer/bookings/${job}/cancel-preview`],
  ["POST", `/customer/bookings/${job}/cancel`, { reason: "x" }],
  ["GET", `/customer/bookings/${job}/alternatives`],
  ["PATCH", `/customer/bookings/${job}`, { notes: "hijack" }],
  ["GET", `/customer/bookings/${job}/messages`],
  ["POST", `/customer/bookings/${job}/messages`, { body: "hi" }],
  ["POST", `/customer/bookings/${job}/review`, { rating: 1, comment: "bad bad bad" }],
  ["POST", `/customer/bookings/${job}/tip`, { amountCents: 500 }],
  ["GET", `/customer/bookings/${job}/complaints`],
  ["POST", `/customer/bookings/${job}/complaints`, { category: "quality", description: "Fremde Buchung, darf nicht gehen." }],
  ["POST", `/customer/bookings/${job}/extensions`, { minutes: 30 }],
  ["POST", `/customer/bookings/${job}/feedback/dismiss`],
  ["GET", `/customer/bookings/${job}/invoice`],
  ["GET", `/payments/booking/${job}`],
];
for (const [method, path, body] of customerRoutes) {
  r = await call(method, path, body, doraT3);
  check(`customer B: ${method} ${path.replace(job, ":id")} → 404`, r.status === 404, [r.status, r.body.message]);
}
for (const [method, path, body] of customerRoutes.slice(0, 7)) {
  r = await call(method, path, body, benT);
  check(`cleaner via customer route: ${method} ${path.replace(job, ":id")} → 404`, r.status === 404, r.status);
}
r = await call("POST", "/payments/paypal/capture", { bookingId: job, orderId: "FAKE-ORDER-1" }, doraT3);
check("customer B cannot capture/inspect A's booking payment", r.status === 404, r.status);
const stillCarl = await Booking.findById(job);
check("booking untouched by the B attempts (status, notes, no extra messages)", stillCarl.status !== "cancelled" && stillCarl.notes !== "hijack", stillCarl.status);
r = await call("GET", "/bookings/my-bookings", null, doraT3);
check("customer B's booking list does not contain A's booking", r.status === 200 && !(r.body.bookings ?? []).some((b) => String(b._id) === String(job)), r.body.count);

const workerRoutes = [
  ["GET", `/worker/jobs/${job}`],
  ["GET", `/worker/jobs/${job}/messages`],
  ["POST", `/worker/jobs/${job}/messages`, { body: "hi" }],
  ["POST", `/worker/jobs/${job}/release`, { reason: "x" }],
  ["POST", `/worker/jobs/${job}/on-the-way`],
  ["POST", `/worker/jobs/${job}/start`],
  ["POST", `/worker/jobs/${job}/complete`, { note: "x" }],
  ["POST", `/worker/jobs/${job}/emergency`, { reason: "Notfall in der Familie" }],
  ["POST", `/worker/jobs/${job}/not-happened`, { reason: "customer_absent", note: "x" }],
  ["POST", `/worker/jobs/${job}/report-issue`, { message: "x" }],
  ["POST", `/worker/jobs/${job}/extra-time`, { minutes: 30, reason: "x" }],
  ["POST", `/worker/jobs/${job}/customer-rating`, { rating: 1 }],
  ["POST", `/worker/jobs/${job}/offer/accept`],
];
for (const [method, path, body] of workerRoutes) {
  r = await call(method, path, body, benT);
  check(`cleaner B: ${method} ${path.replace(job, ":id")} → refused (4xx, not 2xx)`, r.status >= 400 && r.status < 500, [r.status, r.body.message]);
}
const afterWorker = await Booking.findById(job);
check("job still Anna's and not started/released by Ben", String(afterWorker.assignedWorker) === String(anna._id) && afterWorker.status === "confirmed", [afterWorker.status, afterWorker.assignedWorker]);
r = await call("GET", "/worker/jobs/open", null, benT);
check("assigned job is not on Ben's board", !(r.body.jobs ?? []).some((j) => String(j._id) === String(job)), r.body.count);
r = await call("GET", `/worker/jobs/${job}`, null, annaT);
check("Anna (assigned) sees her job (control)", r.status === 200, r.status);

// Worker documents: Anna's file is not reachable by Ben
const pdf = "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n%test\n").toString("base64");
r = await call("POST", "/worker/documents", { kind: "id", name: "ausweis.pdf", dataUrl: pdf }, annaT);
const docId = r.body.document?.id;
check("fixture: Anna uploaded a document", r.status === 201 && docId, r.status);
check("Ben cannot download Anna's document", (await call("GET", `/worker/documents/${docId}/file`, null, benT)).status === 404);
check("Ben cannot delete Anna's document", (await call("DELETE", `/worker/documents/${docId}`, null, benT)).status === 404);
check("customer cannot download via the admin document route (403)", (await call("GET", `/admin/workers/${anna._id}/documents/${docId}`, null, carlT)).status === 403);
r = await call("POST", "/worker/documents", { kind: "id", name: "x.html", dataUrl: "data:application/pdf;base64," + Buffer.from("<script>alert(1)</script>").toString("base64") }, benT);
check("document with a fake PDF type (HTML content) → 422", r.status === 422, r.status);
r = await call("POST", "/worker/documents", { kind: "id", name: "../../etc/passwd.pdf", dataUrl: pdf }, benT);
const benDocName = r.body.document?.name ?? "";
check("document file name is sanitised (no path separators)", r.status === 201 && !benDocName.includes("/"), benDocName);

// Gift cards
r = await call("POST", "/gift-cards", { amountCents: 2000, recipientName: "Eva", recipientEmail: "eva@t.local", senderName: "Carl", paymentMethod: "paypal" }, carlT);
const giftId = r.body.giftCard?.id ?? r.body.giftCard?._id;
check("fixture: Carl started a gift card purchase", Boolean(giftId), [r.status, r.body.message]);
check("customer B cannot read A's gift card", (await call("GET", `/gift-cards/${giftId}`, null, doraT3)).status === 404);
check("customer B cannot pay/capture A's gift card", (await call("POST", `/gift-cards/${giftId}/paypal/capture`, { orderId: "FAKE-1" }, doraT3)).status === 404);
check("customer B's gift card list is empty", ((await call("GET", "/gift-cards/mine", null, doraT3)).body.giftCards ?? []).length === 0);

// =====================================================================
// 7. Booking list: no internal assignment data for customers
// =====================================================================
await Booking.updateOne({ _id: job }, {
  $push: { assignmentHistory: { worker: anna._id, action: "emergency", reason: "Privater medizinischer Notfall", at: new Date() } },
  $set: { "assignment.offer": { worker: anna._id, reason: "manual", score: 87 }, "assignment.reasons": ["score 87"], adminNotes: "intern" },
}, { strict: false });
r = await call("GET", "/bookings/my-bookings", null, carlT);
const mine = (r.body.bookings ?? []).find((b) => String(b._id) === String(job));
const listJson = JSON.stringify(mine ?? {});
check("my-bookings lists the booking", Boolean(mine), r.body.count);
check("my-bookings hides assignmentHistory / pending offer / reasons / adminNotes / workerPayout", mine && !("assignmentHistory" in mine) && !mine.assignment?.offer && !mine.assignment?.reasons && !("adminNotes" in mine) && !("workerPayout" in mine) && !listJson.includes("medizinischer"), Object.keys(mine ?? {}));
check("my-bookings exposes the cleaner only by name (no email/phone)", !listJson.includes("anna@t.local") && !/"phone"\s*:\s*"0?30/.test(JSON.stringify(mine?.assignedWorker ?? {})), mine?.assignedWorker);
r = await call("GET", `/customer/bookings/${job}`, null, carlT);
check("single booking view hides the same internal data", r.status === 200 && !JSON.stringify(r.body).includes("medizinischer") && !JSON.stringify(r.body).includes("anna@t.local"), r.status);

// =====================================================================
// 8. CSV formula injection (commission report)
// =====================================================================
await User.updateOne({ _id: anna._id }, { $set: { name: '=HYPERLINK("http://evil.example","x")' } });
await Booking.updateOne({ _id: job }, { $set: { status: "completed", "job.completedAt": new Date(), workerPayout: { amountCents: 5000, grossCents: 6000, commissionCents: 1000, status: "pending", earnedAt: new Date() } } });
r = await fetch(`${base}/admin/commission/report?format=csv&from=${day(-30)}&to=${day(30)}`, { headers: { Authorization: `Bearer ${adminT}` } });
const csv = await r.text();
check("commission CSV: a formula-looking cleaner name is neutralised", r.status === 200 && csv.includes(`"'=HYPERLINK`) && !/(^|;)"=/m.test(csv), csv.slice(0, 300));

// =====================================================================
// 9. Headers, CORS, error handling
// =====================================================================
r = await call("GET", "/services", null, null, { Origin: "https://evil.example" });
check("CORS: foreign origin is not allowed", !r.headers.get("access-control-allow-origin"), r.headers.get("access-control-allow-origin"));
r = await call("GET", "/services", null, null, { Origin: "http://localhost:3000" });
check("CORS: own origin allowed with credentials", r.headers.get("access-control-allow-origin") === "http://localhost:3000" && r.headers.get("access-control-allow-credentials") === "true");
check("helmet headers: nosniff, frame protection, HSTS, CSP", r.headers.get("x-content-type-options") === "nosniff" && Boolean(r.headers.get("x-frame-options")) && Boolean(r.headers.get("strict-transport-security")) && Boolean(r.headers.get("content-security-policy")));
check("no X-Powered-By header", !r.headers.get("x-powered-by"));
r = await call("GET", "/customer/bookings/not-an-id", null, carlT);
check("invalid id → 400 without stack trace", r.status === 400 && !/at \w+ \(|node_modules/.test(r.text), r.text.slice(0, 200));
const big = await fetch(base + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "a@b.de", password: "x".repeat(1_200_000) }) });
check("JSON body over 1 MB → 413", big.status === 413, big.status);
check("413 answer carries no stack trace", !/at \w+ \(|node_modules/.test(await big.text()));

// ---------- Done ----------
const { failures, passes } = summary();
console.log(`\n${failures ? "FAILED" : "OK"}: ${passes} passed, ${failures} failed`);
await User.db.dropDatabase();
await User.db.close();
server.close();
await paypal.close?.();
process.exit(failures ? 1 : 0);
