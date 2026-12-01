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
    // never the real Mollie account (the Mollie suite uses a local mock)
    "MOLLIE_DEMO_KEY", "MOLLIE_LIVE_KEY", "MOLLIE_API_BASE", "MOLLIE_WEBHOOK_URL", "PAYMENT_MODE",
    // social login: suites configure local mocks explicitly
    "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY",
    // object storage: never the real R2 bucket (suites opt into STORAGE_DRIVER=memory)
    "S3_ENDPOINT", "ACCESS_KEY_ID_S3", "ACCESS_SECRET_KEY_S3", "R2_BUCKET_NAME", "STORAGE_DRIVER",
    "OAUTH_CALLBACK_BASE_URL", "GOOGLE_AUTH_URL", "GOOGLE_TOKEN_URL", "GOOGLE_JWKS_URL", "APPLE_AUTH_URL", "APPLE_TOKEN_URL", "APPLE_JWKS_URL",
  ]) delete process.env[k];
  // Older suites pay through the PayPal mock (legacy path, test only – see
  // paypal-mode.js legacyPayPalTests). Mollie suites delete this after prepareEnv.
  process.env.LEGACY_PAYPAL_TESTS = "1";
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

/**
 * Minimal Mollie Payments API v2 mock (no real money). Payments start "open";
 * the test decides what the customer did: mock.setStatus(id, "paid" | "failed"
 * | "canceled" | "expired" | "pending"). mock.byPaymentId(ourPaymentId) finds a
 * payment by the Payment id in its redirect URL. Records the key kind used.
 */
export const startMollieMock = async () => {
  const payments = new Map();
  const idempotency = new Map();
  const mock = { payments, created: 0, refunds: [], keys: [], gets: 0 };
  let seq = 0;
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const send = (status, json) => {
      res.writeHead(status, { "Content-Type": "application/hal+json" });
      res.end(JSON.stringify(json));
    };
    const key = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (!/^(test|live)_/.test(key)) return send(401, { status: 401, title: "Unauthorized Request", detail: "Missing authentication" });
    const kind = key.startsWith("live_") ? "live" : "test";
    mock.keys.push(kind);
    const view = (p) => ({
      resource: "payment",
      id: p.id,
      mode: p.mode,
      status: p.status,
      amount: p.amount,
      ...(p.refunded > 0 && { amountRefunded: { currency: "EUR", value: (p.refunded / 100).toFixed(2) } }),
      description: p.description,
      metadata: p.metadata,
      redirectUrl: p.redirectUrl,
      webhookUrl: p.webhookUrl,
      expiresAt: p.expiresAt,
      method: p.status === "paid" ? "creditcard" : null,
      _links: { checkout: { href: `https://www.mollie.com/checkout/select-method/${p.id}` } },
    });
    if (req.method === "POST" && req.url === "/v2/payments") {
      const ik = req.headers["idempotency-key"];
      if (ik && idempotency.has(ik)) return send(201, view(payments.get(idempotency.get(ik))));
      if (!body.amount?.value || body.amount.currency !== "EUR" || !body.redirectUrl) return send(422, { status: 422, title: "Unprocessable Entity", detail: "Missing amount or redirectUrl", field: "amount" });
      const id = `tr_mock${String(++seq).padStart(5, "0")}`;
      const p = {
        id,
        mode: kind,
        status: "open",
        amount: body.amount,
        cents: Math.round(Number(body.amount.value) * 100),
        refunded: 0,
        description: body.description,
        metadata: body.metadata,
        redirectUrl: body.redirectUrl,
        webhookUrl: body.webhookUrl ?? null,
        locale: body.locale,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      };
      payments.set(id, p);
      if (ik) idempotency.set(ik, id);
      mock.created++;
      return send(201, view(p));
    }
    const refund = req.url.match(/^\/v2\/payments\/([^/]+)\/refunds$/);
    if (req.method === "POST" && refund) {
      const p = payments.get(refund[1]);
      if (!p) return send(404, { status: 404, title: "Not Found" });
      const cents = Math.round(Number(body.amount?.value) * 100);
      if (p.status !== "paid" || cents < 1 || cents > p.cents - p.refunded) return send(422, { status: 422, title: "Unprocessable Entity", detail: "Refund not possible" });
      const ik = req.headers["idempotency-key"];
      const same = ik && mock.refunds.find((r) => r.key === ik);
      if (same) return send(201, { resource: "refund", id: same.id, status: "pending" });
      p.refunded += cents;
      const r = { id: `re_mock${mock.refunds.length + 1}`, payment: p.id, cents, key: ik, mode: kind };
      mock.refunds.push(r);
      return send(201, { resource: "refund", id: r.id, status: "pending", amount: body.amount });
    }
    const get = req.url.match(/^\/v2\/payments\/([^/?]+)$/);
    if (req.method === "GET" && get) {
      mock.gets++;
      const p = payments.get(get[1]);
      if (!p || p.mode !== kind) return send(404, { status: 404, title: "Not Found", detail: "No payment exists with this token." });
      return send(200, view(p));
    }
    return send(404, { status: 404, title: "Not Found", url: req.url });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  mock.url = `http://127.0.0.1:${server.address().port}`;
  mock.setStatus = (id, status, { cents } = {}) => {
    const p = payments.get(id);
    if (!p) throw new Error(`unknown mollie payment ${id}`);
    p.status = status;
    if (cents != null) p.amount = { currency: "EUR", value: (cents / 100).toFixed(2) };
  };
  mock.byPaymentId = (paymentId) => [...payments.values()].find((p) => p.redirectUrl.endsWith(`payment=${paymentId}`));
  mock.close = () => new Promise((resolve) => server.close(resolve));
  return mock;
};
