// E2E: API inventory. Walks EVERY route registered on the Express app (nested
// routers included) and asserts, for each one:
//   – it is either on the explicit PUBLIC / OPTIONAL list below, or guarded by
//     protect (+ the expected role for /admin and /worker routes) – a new route
//     without a guard fails this suite until it is guarded or listed here;
//   – without a token → 401, with a forged token → 401;
//   – role routes: every other role → 403;
//   – malformed input (invalid ObjectIds, wrong types, operator injection,
//     arrays, invalid JSON, oversized bodies) never yields a 5xx, a stack trace
//     or an internal error message.
import { ROOT, apiClient, createChecker, prepareEnv, startPayPalMock, confirmOffer, ALWAYS_AVAILABLE, BERLIN_WIDE } from "../helpers/harness.mjs";
// Must be imported BEFORE src/app.js: it records the mount paths while routes are defined
import { listRoutes } from "../helpers/route-inventory.mjs";

prepareEnv("fiduxa_e2e_api_inventory");
process.env.EMAIL_TRANSPORT = "json";
process.env.DISABLE_RATE_LIMIT = "1";
process.env.STORAGE_DRIVER = "memory";
process.env.WORKER_INVITATION_URL = "http://localhost:3000/einladung";
delete process.env.ASSIGNMENT_MODE;
const paypal = await startPayPalMock();
process.env.PAYPALAPIKEY = "mock-client";
process.env.PAYPALSECRET_KEY = "mock-secret";
process.env.PAYPAL_API_BASE = paypal.url;

const { createRequire } = await import("node:module");
const require = createRequire(ROOT + "/package.json");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const { default: connectDB } = await import(ROOT + "/src/config/db.js");
const { default: app } = await import(ROOT + "/src/app.js");
const { default: User } = await import(ROOT + "/src/models/user.model.js");
const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
const { default: Payment } = await import(ROOT + "/src/models/payment.model.js");
const { default: Email } = await import(ROOT + "/src/models/email.model.js");
const { default: Review } = await import(ROOT + "/src/models/review.model.js");
const { default: Complaint } = await import(ROOT + "/src/models/complaint.model.js");
const { default: AvailabilitySlot } = await import(ROOT + "/src/models/availability-slot.model.js");
const { default: ContactMessage } = await import(ROOT + "/src/models/contact-message.model.js");
const { default: BusinessRequest } = await import(ROOT + "/src/models/business-request.model.js");
const { default: WorkerApplication } = await import(ROOT + "/src/models/worker-application.model.js");
const { loadSettings } = await import(ROOT + "/src/services/settings.service.js");
const { todayInBerlin, DAY_MS } = await import(ROOT + "/src/utils/helpers.js");

await connectDB();
await User.db.dropDatabase();
for (const M of Object.values(User.db.models)) await M.syncIndexes();
await loadSettings();
const server = app.listen(0);
const origin = `http://127.0.0.1:${server.address().port}`;
const call = apiClient(`${origin}/api/v1`);
const { check: baseCheck, summary } = createChecker();
// Lists are printed in full (the checker truncates its detail to 500 chars)
const check = (name, cond, extra) => {
  baseCheck(name, cond, extra);
  if (!cond && Array.isArray(extra) && extra.length > 3) for (const line of extra) console.log(`      ${line}`);
};

// ---------- accounts ----------
const pw = await bcrypt.hash("Password12345", 12);
await User.create({ name: "Admin", email: "admin@t.local", password: pw, role: "admin" });
await User.create({
  name: "Ben Weber", email: "ben@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  workerProfile: { ...BERLIN_WIDE, address: "Teltower Damm 1, 14163 Berlin", serviceAreas: ["Zehlendorf"] }, bankAccountLast4: "4321", bankAccountHolder: "Ben",
});
const login = async (email) => (await call("POST", "/auth/login", { email, password: "Password12345" })).body.token;
const tokens = { admin: await login("admin@t.local"), worker: await login("ben@t.local") };
let r = await call("POST", "/auth/register", { name: "Kunde Klara", email: "klara@t.local", password: "Password12345" });
tokens.consumer = r.body.token;
check("fixture accounts logged in", Boolean(tokens.admin && tokens.worker && tokens.consumer), Object.keys(tokens));

// ---------- the inventory ----------
const routes = listRoutes(app);
const key = (method, path) => `${method} ${path}`;

// Reachable WITHOUT a session (health probes, webhooks, catalogue, public forms,
// login/registration flows). Adding a public route = adding it here on purpose.
const PUBLIC = new Set([
  "GET /health", "GET /ready", "GET /api/v1/ready",
  "POST /api/v1/payments/webhook", "POST /api/v1/payments/paypal/webhook", "POST /api/v1/payments/mollie/webhook",
  "GET /api/v1/services", "GET /api/v1/services/:serviceId", "GET /api/v1/extras", "GET /api/v1/pricing",
  "POST /api/v1/service-area/check", "GET /api/v1/promotions/active", "GET /api/v1/cleaners", "GET /api/v1/home/trust",
  "GET /api/v1/cleaners/:id", "GET /api/v1/cleaners/:id/avatar",
  "POST /api/v1/jobs/applications", "POST /api/v1/business-requests", "POST /api/v1/contact",
  "POST /api/v1/auth/register", "POST /api/v1/auth/login", "POST /api/v1/auth/logout", "GET /api/v1/auth/session",
  "POST /api/v1/auth/forgot-password", "POST /api/v1/auth/reset-password", "POST /api/v1/auth/verify-email",
  "POST /api/v1/auth/2fa/verify", "GET /api/v1/auth/providers", "GET /api/v1/auth/oauth/:provider/start",
  "POST /api/v1/auth/oauth/apple/callback", "GET /api/v1/auth/oauth/:provider/callback",
  "POST /api/v1/bookings/estimate", "GET /api/v1/bookings/availability", "GET /api/v1/bookings/availability/days",
  "GET /api/v1/bookings/cleaner-code/:code", "GET /api/v1/addresses/suggest",
  "GET /api/v1/payments/config", "GET /api/v1/gift-cards/config", "POST /api/v1/gift-cards/check",
  "POST /api/v1/worker/accept-invitation",
  // Fiduxa Rewards: programme rules + referral link opened (no owner details, rate limited)
  "GET /api/v1/rewards/program", "POST /api/v1/rewards/ref/visit",
]);
// Anonymous allowed, personalised when logged in
const OPTIONAL = new Set(["POST /api/v1/bookings/quote"]);
// Rate-limited public endpoints that accept credentials, codes or messages
const MUST_HAVE_OWN_LIMIT = [
  "POST /api/v1/auth/login", "POST /api/v1/auth/register", "POST /api/v1/auth/forgot-password", "POST /api/v1/auth/reset-password",
  "POST /api/v1/auth/2fa/verify", "POST /api/v1/auth/verify-email", "POST /api/v1/worker/accept-invitation",
  "POST /api/v1/contact", "POST /api/v1/business-requests", "POST /api/v1/jobs/applications",
  "POST /api/v1/gift-cards/check", "GET /api/v1/bookings/cleaner-code/:code", "POST /api/v1/bookings/quote",
];

const counts = routes.reduce((acc, route) => ((acc[route.auth] = (acc[route.auth] ?? 0) + 1), acc), {});
console.log(`inventory: ${routes.length} routes ${JSON.stringify(counts)}`);
check("inventory found the whole API (≥ 250 routes)", routes.length >= 250, routes.length);
const seen = new Set();
const dupes = routes.filter((route) => (seen.has(key(route.method, route.path)) ? true : (seen.add(key(route.method, route.path)), false)));
check("no route is registered twice", dupes.length === 0, dupes.map((d) => key(d.method, d.path)));

const unlisted = routes.filter((route) => route.auth === "public" && !PUBLIC.has(key(route.method, route.path)));
check("every unguarded route is on the explicit PUBLIC list", unlisted.length === 0, unlisted.map((u) => key(u.method, u.path)));
const optionalWrong = routes.filter((route) => (route.auth === "optional") !== OPTIONAL.has(key(route.method, route.path)));
check("optionalAuth only where intended", optionalWrong.length === 0, optionalWrong.map((u) => key(u.method, u.path)));
const stalePublic = [...PUBLIC, ...OPTIONAL].filter((k) => !routes.some((route) => key(route.method, route.path) === k));
check("PUBLIC/OPTIONAL lists contain no stale entries", stalePublic.length === 0, stalePublic);
const publicButGuarded = routes.filter((route) => PUBLIC.has(key(route.method, route.path)) && route.auth !== "public");
check("PUBLIC list matches reality", publicButGuarded.length === 0, publicButGuarded.map((u) => key(u.method, u.path)));

const adminRoutes = routes.filter((route) => route.path.startsWith("/api/v1/admin"));
const adminBad = adminRoutes.filter((route) => route.auth !== "role" || route.roles.join() !== "admin");
check(`all ${adminRoutes.length} /admin routes: protect + authorize(admin) only`, adminRoutes.length > 100 && adminBad.length === 0, adminBad.map((u) => key(u.method, u.path)));
const workerRoutes = routes.filter((route) => route.path.startsWith("/api/v1/worker") && !PUBLIC.has(key(route.method, route.path)));
const workerBad = workerRoutes.filter((route) => route.auth !== "role" || route.roles.join() !== "worker");
check(`all ${workerRoutes.length} /worker routes: protect + authorize(worker) only`, workerRoutes.length > 50 && workerBad.length === 0, workerBad.map((u) => key(u.method, u.path)));
const jobsNotApproved = routes.filter((route) => route.path.startsWith("/api/v1/worker/jobs") && !route.chain.includes("requireApprovedWorker"));
check("worker job routes require an approved cleaner", jobsNotApproved.length === 0, jobsNotApproved.map((u) => key(u.method, u.path)));
// Rate limiters are switched off in this process (DISABLE_RATE_LIMIT), so the
// production wiring is inspected in a child process with the real limiters.
{
  // execFile (async): spawnSync would block this process – and the API server
  // running in it – long enough for keep-alive sockets to be reset under load
  const { execFile } = await import("node:child_process");
  const script = `
    process.env.NODE_ENV = "production"; process.env.JWT_SECRET = "inventory-only";
    delete process.env.DISABLE_RATE_LIMIT; delete process.env.TRUST_PROXY;
    const { listRoutes } = await import(${JSON.stringify(ROOT + "/tests/helpers/route-inventory.mjs")});
    const { default: app } = await import(${JSON.stringify(ROOT + "/src/app.js")});
    console.log(JSON.stringify(listRoutes(app).map((r) => [r.method + " " + r.path, r.chain.filter((c) => c === "rateLimit").length])));
    process.exit(0);`;
  const out = await new Promise((resolve) =>
    execFile(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LOG_LEVEL: "silent" } }, (error, stdout, stderr) =>
      resolve({ stdout: stdout ?? "", stderr: `${stderr ?? ""}${error ? ` ${error.message}` : ""}` })
    )
  );
  const limits = new Map(JSON.parse(out.stdout.trim().split("\n").pop() || "[]"));
  // probes and provider webhooks are registered before the limiter on purpose
  const PRE_LIMIT = new Set(["GET /api/v1/ready", "POST /api/v1/payments/webhook", "POST /api/v1/payments/paypal/webhook"]);
  const generalMissing = routes.filter((route) => route.path.startsWith("/api/") && !PRE_LIMIT.has(key(route.method, route.path))).filter((route) => !(limits.get(key(route.method, route.path)) >= 1));
  check("production wiring: every /api route has the general rate limit", limits.size === routes.length && generalMissing.length === 0, generalMissing.map((u) => key(u.method, u.path)).concat(out.stderr.slice(0, 300)));
  const ownMissing = MUST_HAVE_OWN_LIMIT.filter((k) => !(limits.get(k) >= 2));
  check("production wiring: credential / code / form endpoints have their own stricter limit", ownMissing.length === 0, ownMissing);
}

// ---------- behaviour per route ----------
const OID = "64b7f0c2a1b2c3d4e5f60718"; // valid ObjectId that does not exist
const fill = (path, value) =>
  path
    .replace(":provider", "google")
    .replace(":code", "NOPE42")
    .replace(/:[A-Za-z]+/g, value);

const raw = async (method, path, { token, body, rawBody, contentType = "application/json", headers = {} } = {}) => {
  const send = () =>
    fetch(origin + path, {
      method,
      redirect: "manual",
      headers: { ...(body !== undefined || rawBody !== undefined ? { "Content-Type": contentType } : {}), ...(token && { Authorization: `Bearer ${token}` }), ...headers },
      body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
    });
  // One retry on a client-side socket error (a reused keep-alive connection
  // closed by the server on a busy machine) – a status code is never retried
  const res = await send().catch(send);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, text, json, headers: res.headers };
};

// Response must not leak internals
const leaks = (res) =>
  /\bat [\w.<>]+ \(|node_modules|\/src\/|Cast to ObjectId|E11000|MongoServerError|ReferenceError|TypeError|Cannot read propert/i.test(res.text);

const forged = jwt.sign({ userId: OID, role: "admin" }, "not-the-secret", { expiresIn: "1h" });
const hasBody = (method) => method !== "GET" && method !== "DELETE";
const isApi = (route) => route.path.startsWith("/api/");

// Do not call these with a VALID session in the malformed-input sweep:
// they end the session or touch global state even for a well-formed no-op.
const SKIP_AUTHED_SWEEP = new Set([
  "DELETE /api/v1/users/me", // self-deletion (body needs the password – checked separately below)
]);

const auth401 = [];
const forged401 = [];
const role403 = [];
for (const route of routes.filter((x) => x.auth === "protect" || x.auth === "role")) {
  const path = fill(route.path, OID);
  const body = hasBody(route.method) ? {} : undefined;
  let res = await raw(route.method, path, { body });
  if (res.status !== 401) auth401.push(`${key(route.method, route.path)} → ${res.status}`);
  res = await raw(route.method, path, { body, token: forged });
  if (res.status !== 401) forged401.push(`${key(route.method, route.path)} → ${res.status}`);
  if (route.auth === "role") {
    for (const role of ["consumer", "worker", "admin"].filter((x) => !route.roles.includes(x))) {
      res = await raw(route.method, path, { body, token: tokens[role] });
      if (res.status !== 403) role403.push(`${key(route.method, route.path)} as ${role} → ${res.status}`);
    }
  }
}
const guarded = routes.filter((x) => x.auth === "protect" || x.auth === "role").length;
check(`${guarded} guarded routes: no token → 401`, auth401.length === 0, auth401);
check(`${guarded} guarded routes: forged token → 401`, forged401.length === 0, forged401);
check(`${routes.filter((x) => x.auth === "role").length} role routes: other roles → 403`, role403.length === 0, role403);

// Malformed input as an AUTHORISED caller (the deepest code path)
const roleFor = (route) => (route.auth === "role" ? route.roles[0] : route.auth === "protect" ? "consumer" : null);
const BAD_BODIES = [
  { label: "empty object", body: {} },
  { label: "wrong types", body: { id: 1, email: 12, name: ["x"], amountCents: "abc", status: { $ne: 1 }, date: "never", page: "x", limit: -5, active: "maybe", items: "nope", code: 42, password: 1, rating: "five", reason: { a: 1 } } },
  { label: "operator injection", body: { email: { $gt: "" }, password: { $gt: "" }, code: { $regex: ".*" }, token: { $ne: null }, bookingId: { $gt: "" } } },
  { label: "array body", body: [1, 2, 3] },
  { label: "null body", rawBody: "null" },
  { label: "invalid JSON", rawBody: '{"broken": ' },
];
const BAD_QUERY = "?page=-1&limit=abc&status[$ne]=x&from=not-a-date&to=2025-13-45&q[$regex]=.*&sort=__proto__";
// repeated keys (→ arrays), absurd numbers, overlong strings
const BAD_QUERIES = [
  BAD_QUERY,
  "?page=1e20&limit=1e20&offset=1e20&days=1e20&year=1e20&month=99&period=x&from=2025-01-01&to=1900-01-01",
  "?page=Infinity&limit=-Infinity&skip=NaN",
  "?status=a&status=b&search=a&search=b&q=a&q=b&worker=a&worker=b&from=x&from=y&page=1&page=2&type=a&type=b&date=a&date=b",
  `?search=${"(".repeat(50)}&q=${"a".repeat(5000)}&email=${encodeURIComponent("[$ne]")}`,
];
// 503 "not configured" is the documented answer when a provider secret is missing (test env)
const NOT_CONFIGURED = new Set(["POST /api/v1/payments/webhook", "POST /api/v1/payments/paypal/webhook"]);
const failures5xx = [];
const leaked = [];
let calls = 0;
for (const route of routes.filter(isApi)) {
  const k = key(route.method, route.path);
  if (SKIP_AUTHED_SWEEP.has(k)) continue;
  const role = roleFor(route);
  const token = role ? tokens[role] : undefined;
  for (const idValue of ["not-an-id", OID, "%24where", "a".repeat(300)]) {
    const path = fill(route.path, idValue);
    const variants = hasBody(route.method) ? BAD_BODIES : BAD_QUERIES.map((q, i) => ({ label: `query ${i + 1}`, query: q }));
    // the full body matrix once per route (with an invalid id); other ids with one body
    for (const variant of idValue === "not-an-id" ? variants : variants.slice(0, 2)) {
      const res = await raw(route.method, path + (variant.query ?? ""), { token, body: variant.body, rawBody: variant.rawBody });
      calls++;
      if (res.status >= 500 && !(res.status === 503 && NOT_CONFIGURED.has(k))) failures5xx.push(`${k} [${idValue.slice(0, 12)} / ${variant.label}] → ${res.status} ${res.text.slice(0, 120)}`);
      if (leaks(res)) leaked.push(`${k} [${idValue.slice(0, 12)} / ${variant.label}] → ${res.status} ${res.text.slice(0, 160)}`);
    }
  }
}
console.log(`malformed-input sweep: ${calls} requests`);
check("malformed input never yields a 5xx", failures5xx.length === 0, failures5xx);
check("no error response leaks stack traces / driver errors", leaked.length === 0, leaked);


// ---------- deep sweep: malformed bodies against REAL records ----------
// With nonexistent ids most handlers stop at "404 not found"; the code paths
// behind a successful lookup are where unvalidated input would crash.
const day = (n) => new Date(todayInBerlin().getTime() + n * DAY_MS).toISOString().slice(0, 10);
const vera = await User.create({
  name: "Vera Victim", email: "vera@t.local", password: pw, role: "worker", availability: ALWAYS_AVAILABLE, workerStatus: "approved", emailVerified: true,
  workerProfile: { ...BERLIN_WIDE, address: "Str 1", serviceAreas: ["Mitte"] }, bankAccountLast4: "1111", bankAccountHolder: "Vera",
});
const ben = await User.findOne({ email: "ben@t.local" });
const admin2 = await User.create({ name: "Second Admin", email: "admin2@t.local", password: pw, role: "admin" });
r = await call("POST", "/auth/register", { name: "Otto Victim", email: "otto@t.local", password: "Password12345" });
const otto = await User.findOne({ email: "otto@t.local" });
await call("POST", "/admin/slots", { from: day(1), to: day(20), weekdays: [1, 2, 3, 4, 5, 6, 7], times: [{ startTime: "08:00", endTime: "18:00" }], capacity: 5 }, tokens.admin);
const orderOf = (url) => new URL(url).searchParams.get("token");
const bookPaid = async (d) => {
  const slots = (await call("GET", `/bookings/availability?date=${d}&duration=180`)).body.data;
  const t = slots[0];
  const res = await call("POST", "/bookings", {
    serviceId: "home-cleaning", areaM2: 60, durationMinutes: 180, name: "Kunde Klara", email: "klara@t.local", phone: "030123456",
    postcode: "10115", address: "Invalidenstr. 5", preferredDate: d, slotId: t.windowId, startTime: t.startTime, earlyStartConsent: true, paymentMethod: "paypal",
  }, tokens.consumer);
  await call("POST", "/payments/paypal/capture", { bookingId: res.body.booking.id, orderId: orderOf(res.body.checkoutUrl) }, tokens.consumer);
  await call("PATCH", `/admin/bookings/${res.body.booking.id}/assign`, { workerId: String(ben._id) }, tokens.admin);
  await confirmOffer(res.body.booking.id);
  return res.body.booking.id;
};
const futureId = await bookPaid(day(5));
const doneId = await bookPaid(day(3));
await Booking.updateOne({ _id: doneId }, { preferredDate: todayInBerlin() });
await call("POST", `/worker/jobs/${doneId}/start`, null, tokens.worker);
r = await call("POST", `/worker/jobs/${doneId}/complete`, { note: "ok" }, tokens.worker);
const doneBooking = await Booking.findById(doneId);
check("fixtures: one future and one completed booking", (await Booking.findById(futureId))?.assignedWorker && doneBooking.status === "completed", [r.status, doneBooking.status]);
await call("POST", `/customer/bookings/${doneId}/messages`, { body: "Hallo" }, tokens.consumer);

// ---------- duplicate submissions (double click / retry / two tabs) ----------
const twice = (method, path, body, token) => Promise.all([call(method, path, body, token), call(method, path, body, token)]);
const statuses = (pair) => pair.map((x) => x.status).sort().join(",");
let pair = await twice("POST", `/customer/bookings/${doneId}/review`, { rating: 2, comment: "meh" }, tokens.consumer);
check("review double POST in parallel → one 201, one 409", statuses(pair) === "201,409" && (await Review.countDocuments({ booking: doneId })) === 1, statuses(pair));
const reviewId = pair.find((x) => x.status === 201)?.body.review?._id;
pair = await twice("POST", `/customer/bookings/${doneId}/complaints`, { category: "quality", description: "Kitchen was not cleaned at all." }, tokens.consumer);
check("complaint double POST in parallel → one 201, one 409, ONE open complaint", statuses(pair) === "201,409" && (await Complaint.countDocuments({ booking: doneId })) === 1, [statuses(pair), await Complaint.countDocuments({ booking: doneId })]);
const complaintId = pair.find((x) => x.status === 201)?.body.complaint?._id ?? pair.find((x) => x.status === 201)?.body.complaint?.id;
r = await call("POST", "/admin/promotions", { name: "Inv10", kind: "coupon", code: "INV10", discountType: "percent", discountValue: 10, perCustomerLimit: 5, active: true }, tokens.admin);
const promoId = r.body.promotion?._id ?? r.body.promotion?.id;
r = await call("POST", "/admin/gift-cards/issue", { amountCents: 5000, recipientName: "Klara", recipientEmail: "klara@t.local", reason: "Inventory test", sendEmail: false }, tokens.admin);
const giftId = r.body.giftCard?._id ?? r.body.giftCard?.id;
// Public forms: a double submit is stored (and mailed to the office) once
const contactBody = { name: "Max Muster", email: "Max@t.local", message: "Bitte rufen Sie mich zurück.", privacyAccepted: true };
pair = await twice("POST", "/contact", contactBody);
check("contact double POST → both 201, ONE message stored", statuses(pair) === "201,201" && (await ContactMessage.countDocuments({ email: "max@t.local" })) === 1, [statuses(pair), await ContactMessage.countDocuments({ email: "max@t.local" })]);
r = await call("POST", "/contact", { ...contactBody, message: "Und noch eine zweite, andere Frage." });
check("contact: a DIFFERENT message from the same sender is stored", r.status === 201 && (await ContactMessage.countDocuments({ email: "max@t.local" })) === 2, r.status);
const applicationBody = {
  name: "Marta Kowalska", email: "marta@t.local", phone: "+49 30 23125900", postcode: "10115", languages: ["de"], permit: "eu", hoursPerWeek: "15-30",
  experience: "gt2", experiencePlaces: ["homes"], vehicle: "bicycle", source: "friends", message: "Gern.", locale: "de", privacyAccepted: true,
};
pair = await twice("POST", "/jobs/applications", applicationBody);
check("application double POST in parallel → one 201, one 409, ONE stored", statuses(pair) === "201,409" && (await WorkerApplication.countDocuments({ email: "marta@t.local" })) === 1, [statuses(pair), await WorkerApplication.countDocuments({ email: "marta@t.local" })]);
const businessBody = {
  company: { name: "Muster GmbH", contactPerson: "Max Muster", email: "office@t.local", phone: "030123456" },
  site: { address: "Invalidenstr. 5", postcode: "10115" }, premises: { type: "office", areaM2: 120 },
  service: { types: ["maintenance"], frequency: "weekly" }, consent: { privacyAccepted: true },
};
pair = await twice("POST", "/business-requests", businessBody);
check("business request double POST → both 201 with the SAME reference, ONE stored",
  statuses(pair) === "201,201" && pair[0].body.reference && pair[0].body.reference === pair[1].body.reference && (await BusinessRequest.countDocuments({ "company.email": "office@t.local" })) === 1,
  [statuses(pair), pair.map((x) => x.body.reference)]);
r = await call("POST", "/business-requests", { ...businessBody, site: { address: "Friedrichstr. 100", postcode: "10117" } });
check("business request: another site of the same company is stored", r.status === 201 && r.body.reference !== pair[0].body.reference && (await BusinessRequest.countDocuments({ "company.email": "office@t.local" })) === 2, r.status);
const ids = {
  payment: (await Payment.findOne({ booking: doneId }))?._id,
  email: (await Email.findOne())?._id,
  slot: (await AvailabilitySlot.findOne())?._id,
  contact: (await ContactMessage.findOne())?._id,
  business: (await BusinessRequest.findOne())?._id,
  application: (await WorkerApplication.findOne())?._id,
};
check("fixtures: review, complaint, promotion, gift card, payment, e-mail, slot, forms", [reviewId, complaintId, promoId, giftId, ...Object.values(ids)].every(Boolean), { reviewId, complaintId, promoId, giftId, ...ids });

// ---------- correct requests → documented response shape ----------
const SHAPES = [
  ["GET", "/services", null, (b) => Array.isArray(b.services ?? b.data)],
  ["GET", "/extras", null, (b) => Array.isArray(b.extras ?? b.data)],
  ["GET", "/pricing", null, (b) => b.success === true],
  ["GET", "/promotions/active", null, (b) => Array.isArray(b.promotions)],
  ["GET", "/cleaners", null, (b) => Array.isArray(b.cleaners)],
  ["GET", `/cleaners/${ben._id}`, null, (b) => b.cleaner && !JSON.stringify(b).includes("ben@t.local")],
  ["GET", "/home/trust", null, (b) => b.success === true],
  ["GET", "/users/me", "consumer", (b) => b.user?.email === "klara@t.local" && !("password" in b.user)],
  ["GET", "/users/me/address", "consumer", (b) => b.address && "postcode" in b.address],
  ["GET", `/customer/bookings/${doneId}`, "consumer", (b) => b.booking && b.review && b.success === true],
  ["GET", `/customer/bookings/${doneId}/messages`, "consumer", (b) => Array.isArray(b.messages) && b.messages.length >= 1],
  ["GET", `/customer/bookings/${doneId}/complaints`, "consumer", (b) => b.complaints?.length === 1 && b.canComplain === false],
  ["GET", "/worker/reviews", "worker", (b) => b.reviews?.length === 1 && !JSON.stringify(b.reviews).includes("klara@t.local")],
  ["GET", "/admin/customers", "admin", (b) => Array.isArray(b.customers)],
  ["GET", `/admin/customers/${otto._id}`, "admin", (b) => b.success === true],
  ["GET", "/admin/workers", "admin", (b) => Array.isArray(b.workers)],
  ["GET", "/admin/applications", "admin", (b) => b.applications?.length === 1],
  ["GET", "/admin/contact-messages", "admin", (b) => b.messages?.length === 2 && b.pagination],
  ["GET", "/admin/business-requests", "admin", (b) => b.requests?.length === 2 && b.pagination],
  ["GET", "/admin/reviews", "admin", (b) => b.reviews?.length === 1],
  ["GET", "/admin/complaints", "admin", (b) => Array.isArray(b.complaints) && b.complaints.length === 1],
  ["GET", "/admin/promotions", "admin", (b) => b.promotions?.some((p) => p.code === "INV10")],
  ["GET", "/admin/gift-cards", "admin", (b) => Array.isArray(b.giftCards ?? b.cards)],
  ["GET", "/admin/settings", "admin", (b) => b.success === true && b.settings],
];
for (const [method, path, role, ok] of SHAPES) {
  r = await call(method, path, null, role ? tokens[role] : undefined);
  check(`${method} ${path} → 200 with the expected shape`, r.status === 200 && ok(r.body), [r.status, Object.keys(r.body ?? {})]);
}

// Real id for the FIRST path parameter of a route (others: nonexistent id)
const REAL = [
  [/\/(bookings|jobs|booking)\/:(id|bookingId)/, [futureId, doneId]],
  [/\/admin\/(workers|commission\/workers)\/:id/, [vera._id]],
  [/\/admin\/customers\/:id/, [otto._id]],
  [/\/admin\/admins\/:id/, [admin2._id]],
  [/\/promotions\/:id/, [promoId]],
  [/\/gift-cards\/:id/, [giftId]],
  [/\/complaints\/:id/, [complaintId]],
  [/\/reviews\/:id/, [reviewId]],
  [/\/applications\/:id/, [ids.application]],
  [/\/business-requests\/:id/, [ids.business]],
  [/\/contact-messages\/:id/, [ids.contact]],
  [/\/payments\/:id/, [ids.payment]],
  [/\/emails\/:id/, [ids.email]],
  [/\/slots\/:id/, [ids.slot]],
  [/\/cleaners\/:id/, [ben._id]],
];
const realIdsFor = (path) => REAL.find(([re]) => re.test(path))?.[1].map(String) ?? null;
const fillReal = (path, id) => path.replace(":provider", "google").replace(":code", "NOPE42").replace(/:[A-Za-z]+/, id).replace(/:[A-Za-z]+/g, OID);
const DEEP_BODIES = BAD_BODIES.filter((b) => b.label !== "invalid JSON");
const deep5xx = [];
const deepLeaks = [];
const deep401 = [];
let deepCalls = 0;
// DELETEs last (they remove the fixtures the other routes use)
const deepRoutes = routes.filter((route) => isApi(route) && realIdsFor(route.path) && !SKIP_AUTHED_SWEEP.has(key(route.method, route.path)))
  .sort((a, b) => (a.method === "DELETE") - (b.method === "DELETE"));
for (const route of deepRoutes) {
  const k = key(route.method, route.path);
  const role = roleFor(route);
  for (const id of realIdsFor(route.path)) {
    const path = fillReal(route.path, id);
    for (const variant of hasBody(route.method) ? DEEP_BODIES : BAD_QUERIES.map((q, i) => ({ label: `query ${i + 1}`, query: q }))) {
      const res = await raw(route.method, path + (variant.query ?? ""), { token: role ? tokens[role] : undefined, body: variant.body, rawBody: variant.rawBody });
      deepCalls++;
      if (res.status >= 500) deep5xx.push(`${k} [${id} / ${variant.label}] → ${res.status} ${res.text.slice(0, 120)}`);
      if (leaks(res)) deepLeaks.push(`${k} [${id} / ${variant.label}] → ${res.status} ${res.text.slice(0, 160)}`);
      if (role && res.status === 401) deep401.push(`${k} [${variant.label}]`);
    }
  }
}
console.log(`deep sweep: ${deepCalls} requests on ${deepRoutes.length} routes with real records`);
check("deep sweep covers the record routes (≥ 100)", deepRoutes.length >= 100, deepRoutes.length);
check("deep sweep: malformed input on real records never yields a 5xx", deep5xx.length === 0, deep5xx);
check("deep sweep: no leaked internals", deepLeaks.length === 0, deepLeaks);
check("deep sweep: the sessions stayed valid throughout (no 401)", deep401.length === 0, deep401);

// Oversized bodies → 413, not 500 (JSON limit 1 MB; uploads have larger, own limits)
const big = { message: "x".repeat(1_200_000) };
for (const [method, path, role] of [
  ["POST", "/api/v1/contact", null],
  ["POST", "/api/v1/auth/login", null],
  ["PATCH", "/api/v1/users/me", "consumer"],
  ["PUT", "/api/v1/admin/settings", "admin"],
  ["POST", `/api/v1/customer/bookings/${OID}/messages`, "consumer"],
]) {
  const res = await raw(method, path, { body: big, token: role ? tokens[role] : undefined });
  check(`${method} ${path}: 1.2 MB body → 413`, res.status === 413 && !leaks(res), { status: res.status, body: res.text.slice(0, 120) });
}
const huge = { cv: { name: "x.pdf", dataUrl: "x".repeat(9_000_000) } };
r = await raw("POST", "/api/v1/jobs/applications", { body: huge });
check("POST /jobs/applications: 9 MB body → 413", r.status === 413, r.status);

// Self-deletion with a wrong / malformed password never deletes and never 500s
for (const body of [{}, { password: { $gt: "" } }, { password: "wrong-password" }, [1]]) {
  r = await raw("DELETE", "/api/v1/users/me", { token: tokens.consumer, body });
  check(`DELETE /users/me ${JSON.stringify(body)} → 4xx, account kept`, r.status >= 400 && r.status < 500 && (await User.exists({ email: "klara@t.local", isActive: true })), r.status);
}

// Intentional 503 (lock held by another request) keeps its user-facing message
const { default: ReservationLock } = await import(ROOT + "/src/models/reservation-lock.model.js");
const { Types } = await import("mongoose");
await ReservationLock.create({ key: "contact:busy@t.local", until: new Date(Date.now() + 60_000), token: new Types.ObjectId() });
r = await raw("POST", "/api/v1/contact", { body: { name: "Busy Bee", email: "busy@t.local", message: "Bitte rufen Sie mich zurück.", privacyAccepted: true } });
check("busy lock → 503 with its own message + Retry-After (not 'Internal server error.')",
  r.status === 503 && /busy/i.test(r.json?.message ?? "") && !/internal server error/i.test(r.text) && r.headers.get("retry-after") === "5", [r.status, r.text.slice(0, 120)]);
check("busy lock: nothing stored", (await ContactMessage.countDocuments({ email: "busy@t.local" })) === 0);

// Unknown routes: JSON 404 (no Express HTML page)
r = await raw("GET", "/api/v1/does-not-exist");
check("unknown route → JSON 404", r.status === 404 && r.json?.success === false, r.status);
r = await raw("GET", "/api/v1/admin/does-not-exist", { token: tokens.admin });
check("unknown admin route → JSON 404", r.status === 404 && r.json?.success === false, r.status);

const { failures, passes } = summary();
console.log(`\n${passes} passed, ${failures} failed`);
server.close();
paypal.close();
await User.db.dropDatabase();
await User.db.close();
process.exit(failures ? 1 : 0);
