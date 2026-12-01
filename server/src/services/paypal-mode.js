// Platform payment mode: "live" (real money) or "sandbox" (demo/test money).
// (Historical file name – payments now run through Mollie: live = MOLLIE_LIVE_KEY,
// sandbox = MOLLIE_DEMO_KEY, Mollie test mode.) The admin switch (Admin → Zahlungen,
// Settings.paypalMode) overrides the PAYMENT_MODE env default. Every payment
// remembers the mode it was created in, so status reads and refunds always use
// the right key even if the switch is flipped while a customer is paying.
let override = null;

/**
 * TEST ONLY: the older e2e suites run the shared booking / refund / payout
 * logic through the PayPal mock (LEGACY_PAYPAL_TESTS=1, set by the test
 * harness). Never true outside NODE_ENV=test – production is Mollie only.
 */
export const legacyPayPalTests = () => process.env.NODE_ENV === "test" && process.env.LEGACY_PAYPAL_TESTS === "1";

export const setPayPalModeOverride = (mode) => {
  override = mode === "live" || mode === "sandbox" ? mode : null;
};
export const envPayPalMode = () => ((process.env.PAYMENT_MODE ?? process.env.PAYPAL_MODE) === "live" ? "live" : "sandbox");
export const paypalMode = () => override ?? envPayPalMode();
export const isDemoMode = () => paypalMode() === "sandbox";
/**
 * A payment made in this mode is DEMO money: sandbox while the platform also
 * has live keys, and always in production (a test key there is never real money). Test/dev setups with sandbox keys only are
 * "normal" – their invoices, gift cards and cleaner pay work as usual.
 */
export const isDemoPaymentMode = (mode) => mode === "sandbox" && (keysConfigured("live") || process.env.NODE_ENV === "production");
/** Payments are currently in demo mode (production switched to sandbox) */
export const demoModeActive = () => isDemoPaymentMode(paypalMode());

/** Mollie key of the right kind for the mode (live_… / test_…) */
export const keysConfigured = (mode) => {
  if (legacyPayPalTests()) return paypalKeysConfigured(mode);
  const key = mode === "live" ? process.env.MOLLIE_LIVE_KEY : process.env.MOLLIE_DEMO_KEY;
  return Boolean(key && key.startsWith(mode === "live" ? "live_" : "test_"));
};

/** Legacy PayPal keys (only for refunds / late events of old PayPal payments) */
export const paypalKeysConfigured = (mode) =>
  mode === "live"
    ? Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_SECRET_KEY)
    : Boolean(process.env.PAYPALAPIKEY && process.env.PAYPALSECRET_KEY);
