// Shared harness for the API end-to-end tests.
// Uses a SEPARATE test database (MONGODB_TEST_URI) – never the real one.
import { fileURLToPath } from "node:url";
import path from "node:path";
import http from "node:http";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const prepareEnv = (dbName) => {
  const url = new URL(process.env.MONGODB_TEST_URI || "mongodb://127.0.0.1:27999");
  // E2E_DB_SUFFIX: separate databases per parallel run (e.g. several worktrees)
  url.pathname = `/${dbName}${process.env.E2E_DB_SUFFIX ? `_${process.env.E2E_DB_SUFFIX}` : ""}`;
  const uri = url.toString();
  if (!/test|e2e|load/i.test(dbName)) throw new Error("Test database name must contain test/e2e/load");
  if (process.env.MONGODB_URI && process.env.MONGODB_URI === uri) throw new Error("Refusing to run against MONGODB_URI");
  process.env.MONGODB_URI = uri;
  process.env.JWT_SECRET = `test-secret-${Math.random()}`;
  process.env.NODE_ENV = "test";
  process.env.CLIENT_URL = "http://localhost:3000";
  process.env.PUBLIC_SITE_URL = "http://localhost:3000";
  process.env.BANK_DETAILS_ENCRYPTION_KEY = "a".repeat(64);
  // Never send real emails or touch real payment accounts
  for (const k of [
    "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS",
    "SMTP_COMMON", "SMTP_COMMON_LOGIN", "SMTP_FIN", "SMTP_PASSWORD", "SMTP_FIN_PASSWORD", "SMTP_COMMON_FROM", "SMTP_FIN_FROM",
    "ADMIN_NOTIFICATION_EMAIL", "PAYPALAPIKEY", "PAYPALSECRET_KEY", "PAYPAL_API_BASE", "HOURLY_RATE_CENTS",
    // never let tests touch the LIVE PayPal account
    "PAYPAL_MODE", "PAYPAL_CLIENT_ID", "PAYPAL_SECRET_KEY",
    // social login: suites configure local mocks explicitly
    "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY",
    // object storage: never the real R2 bucket (suites opt into STORAGE_DRIVER=memory)
    "S3_ENDPOINT", "ACCESS_KEY_ID_S3", "ACCESS_SECRET_KEY_S3", "R2_BUCKET_NAME", "STORAGE_DRIVER",
    "OAUTH_CALLBACK_BASE_URL", "GOOGLE_AUTH_URL", "GOOGLE_TOKEN_URL", "GOOGLE_JWKS_URL", "APPLE_AUTH_URL", "APPLE_TOKEN_URL", "APPLE_JWKS_URL",
  ]) delete process.env[k];
};

/**
 * Pin the process clock to TODAY `hhmm` Berlin time (the clock then runs on
 * normally from there). For suites whose scenarios depend on the time of day
 * (late start "20 minutes ago", extensions near the end of the day): the
 * results no longer depend on when the suite runs (late evening = jobs
 * crossing midnight). Call before the app handles requests; the app runs
 * in-process, so server and test share the pinned clock. Timers are unaffected.
 */
export const pinBerlinClock = (hhmm = "11:00") => {
  const Real = globalThis.Date;
  if (Real.__pinned) return;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Real());
  const berlinWall = (ms) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(new Real(ms))
        .map((x) => [x.type, x.value])
    );
    return Real.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  };
  const wanted = Real.parse(`${today}T${hhmm}:00Z`); // wall time expressed as UTC
  let target = wanted;
  for (let i = 0; i < 3; i++) target += wanted - berlinWall(target); // apply the Berlin offset (DST-safe)
  const offsetMs = target - Real.now();
  function PinnedDate(...args) {
    if (!new.target) return new Real(Real.now() + offsetMs).toString();
    return Reflect.construct(Real, args.length ? args : [Real.now() + offsetMs], new.target);
  }
  PinnedDate.prototype = Real.prototype;
  Object.setPrototypeOf(PinnedDate, Real);
  PinnedDate.now = () => Real.now() + offsetMs;
  PinnedDate.__pinned = true;
  Object.defineProperty(PinnedDate, "name", { value: "Date" }); // mongoose resolves `type: Date` by name
  globalThis.Date = PinnedDate;
};

export const createChecker = () => {
  let failures = 0;
  let passes = 0;
  const check = (name, cond, extra) => {
    if (cond) passes++;
    else failures++;
    console.log(`${cond ? "PASS" : "FAIL"}  ${name}${!cond && extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 500) : ""}`);
  };
  return { check, summary: () => ({ failures, passes }) };
};

export const apiClient = (base) => {
  const call = async (method, p, body, token) => {
    const res = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  return call;
};

/**
 * Minimal PayPal Orders v2 mock (no real money). Behaviour per order can be
 * set with mock.nextCapture = "COMPLETED" | "DECLINED" | "PENDING".
 */
export const startPayPalMock = async () => {
  const orders = new Map();
  const payoutBatches = new Map();
  // nextPayout: "SUCCESS" (default) | "DENIED" | "PENDING" | "ERROR" (HTTP 422)
  const mock = { orders, payoutBatches, nextCapture: "COMPLETED", nextPayout: "SUCCESS", captures: 0, refunds: 0, created: 0, payouts: 0 };
  let seq = 0;
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? (raw.startsWith("{") ? JSON.parse(raw) : raw) : {};
    const send = (status, json) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(json));
    };
    if (req.url === "/v1/oauth2/token") return send(200, { access_token: "mock-token", expires_in: 3600 });
    // Webhook signature verification (mock.nextWebhookVerification = "FAILURE" to reject once)
    if (req.method === "POST" && req.url === "/v1/notifications/verify-webhook-signature") {
      const status = mock.nextWebhookVerification ?? "SUCCESS";
      mock.nextWebhookVerification = "SUCCESS";
      mock.webhookVerifications = (mock.webhookVerifications ?? 0) + 1;
      mock.lastWebhookVerification = body;
      return send(200, { verification_status: status });
    }
    if (req.method === "POST" && req.url === "/v2/checkout/orders") {
      // Opt-in (mock.idempotent = true): like real PayPal, the same PayPal-Request-Id returns the same order
      const rid = req.headers["paypal-request-id"];
      const same = mock.idempotent && rid && [...orders.values()].find((o) => o.requestId === rid);
      if (same) return send(200, { id: same.id, status: "PAYER_ACTION_REQUIRED", links: [{ rel: "payer-action", href: `https://www.sandbox.paypal.com/checkoutnow?token=${same.id}` }] });
      const id = `MOCK${String(++seq).padStart(6, "0")}`;
      const unit = body.purchase_units[0];
      orders.set(id, { id, amount: unit.amount, status: "CREATED", requestId: req.headers["paypal-request-id"] });
      mock.created++;
      return send(201, { id, status: "PAYER_ACTION_REQUIRED", links: [{ rel: "payer-action", href: `https://www.sandbox.paypal.com/checkoutnow?token=${id}` }] });
    }
    const capture = req.url.match(/^\/v2\/checkout\/orders\/([^/]+)\/capture$/);
    if (req.method === "POST" && capture) {
      const order = orders.get(capture[1]);
      if (!order) return send(404, { name: "RESOURCE_NOT_FOUND" });
      if (order.status === "COMPLETED") return send(422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ORDER_ALREADY_CAPTURED" }] });
      if (mock.nextCapture === "DECLINED") {
        mock.nextCapture = "COMPLETED";
        return send(422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "INSTRUMENT_DECLINED" }] });
      }
      const status = mock.nextCapture;
      mock.nextCapture = "COMPLETED";
      order.status = status === "COMPLETED" ? "COMPLETED" : "PENDING";
      order.captureId = `CAP${order.id}`;
      mock.captures++;
      return send(201, orderBody(order, status));
    }
    const get = req.url.match(/^\/v2\/checkout\/orders\/([^/]+)$/);
    if (req.method === "GET" && get) {
      const order = orders.get(get[1]);
      return order ? send(200, orderBody(order, order.status)) : send(404, {});
    }
    // ---- Payouts API (cleaner settlements) ----
    if (req.method === "POST" && req.url === "/v1/payments/payouts") {
      const senderId = body.sender_batch_header?.sender_batch_id;
      if ([...payoutBatches.values()].some((b) => b.senderId === senderId)) {
        return send(400, { name: "USER_BUSINESS_ERROR", message: "sender_batch_id already submitted" });
      }
      if (mock.nextPayout === "ERROR") {
        mock.nextPayout = "SUCCESS";
        return send(422, { name: "VALIDATION_ERROR", message: "Payout refused by mock" });
      }
      const batchId = `PB${String(++seq).padStart(6, "0")}`;
      const behaviour = mock.nextPayout;
      mock.nextPayout = "SUCCESS";
      mock.payouts++;
      payoutBatches.set(batchId, { batchId, senderId, item: body.items[0], behaviour, polls: 0 });
      return send(201, { batch_header: { payout_batch_id: batchId, batch_status: "PENDING" } });
    }
    const payoutGet = req.url.match(/^\/v1\/payments\/payouts\/([^/?]+)/);
    if (req.method === "GET" && payoutGet) {
      const batch = payoutBatches.get(payoutGet[1]);
      if (!batch) return send(404, { name: "RESOURCE_NOT_FOUND" });
      batch.polls++;
      const status = batch.behaviour === "PENDING" && batch.polls < 7 ? "PENDING" : batch.behaviour === "DENIED" ? "DENIED" : "SUCCESS";
      return send(200, {
        batch_header: { payout_batch_id: batch.batchId, batch_status: status },
        items: [
          {
            payout_item_id: `PI${batch.batchId}`,
            transaction_id: status === "SUCCESS" ? `TX${batch.batchId}` : null,
            transaction_status: status === "DENIED" ? "DENIED" : status === "SUCCESS" ? "SUCCESS" : "PENDING",
            ...(status === "DENIED" && { errors: { message: "Receiver is unable to receive payouts (mock)" } }),
          },
        ],
      });
    }
    if (req.method === "POST" && /^\/v2\/payments\/captures\/[^/]+\/refund$/.test(req.url)) {
      mock.refunds++;
      return send(201, { id: `REF${mock.refunds}`, status: "COMPLETED" });
    }
    return send(404, { name: "NOT_FOUND", url: req.url });
  });
  const orderBody = (order, status) => ({
    id: order.id,
    status: order.status,
    purchase_units: [{ payments: { captures: [{ id: order.captureId, status, amount: order.amount }] } }],
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  mock.url = `http://127.0.0.1:${server.address().port}`;
  mock.close = () => server.close();
  return mock;
};

/**
 * E-mails are only ENQUEUED during requests (EMAIL_DELIVERY=background, the
 * default); the outbox job delivers them. Suites that assert delivery
 * (status "sent") call this to run the outbox once, like the worker would.
 */
export const flushEmails = async () => {
  const { processEmailOutbox } = await import(ROOT + "/src/services/email.service.js");
  return processEmailOutbox({ limit: 1000 });
};

// Automatic assignment (round 3): a cleaner needs a weekly pattern and a home
// postcode to be suitable. Test cleaners work every day 00:00–23:59 and cover
// all of Berlin (40 km from Mitte) unless a suite sets something else.
export const ALWAYS_AVAILABLE = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: "00:00", end: "23:59" }));
export const BERLIN_WIDE = { homePostcode: "10115", maxTravelKm: 40 };

/**
 * Cleaner confirmation (direct assignments are OFFERS until the cleaner
 * accepts): suites that only need "this cleaner has the job" as a fixture
 * confirm the pending offer like the cleaner would (same service and checks
 * as POST /worker/jobs/:id/offer/accept). Returns the accept result, or null
 * when nothing was pending.
 */
export const confirmOffer = async (bookingId) => {
  const { default: Booking } = await import(ROOT + "/src/models/booking.model.js");
  const { default: User } = await import(ROOT + "/src/models/user.model.js");
  const { acceptOffer } = await import(ROOT + "/src/services/auto-assign.service.js");
  const booking = await Booking.findById(bookingId).select("assignment.offer");
  const workerId = booking?.assignment?.offer?.worker;
  if (!workerId) return null;
  return acceptOffer(bookingId, await User.findById(workerId));
};
