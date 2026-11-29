// PayPal mode: "live" (real money) or "sandbox" (demo/test money).
// The admin switch (Admin → Zahlungen, Settings.paypalMode) overrides the
// PAYPAL_MODE env default. Every PayPal payment remembers the mode it was
// created in, so capture/refund always talk to the right PayPal system even
// if the switch is flipped while a customer is paying.
let override = null;

export const setPayPalModeOverride = (mode) => {
  override = mode === "live" || mode === "sandbox" ? mode : null;
};
export const envPayPalMode = () => (process.env.PAYPAL_MODE === "live" ? "live" : "sandbox");
export const paypalMode = () => override ?? envPayPalMode();
export const isDemoMode = () => paypalMode() === "sandbox";
/**
 * A payment made in this mode is DEMO money: sandbox while the platform also
 * has live keys (production). Test/dev setups with sandbox keys only are
 * "normal" – their invoices, gift cards and cleaner pay work as usual.
 */
export const isDemoPaymentMode = (mode) => mode === "sandbox" && keysConfigured("live");
/** Payments are currently in demo mode (production switched to sandbox) */
export const demoModeActive = () => isDemoPaymentMode(paypalMode());

export const keysConfigured = (mode) =>
  mode === "live"
    ? Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_SECRET_KEY)
    : Boolean(process.env.PAYPALAPIKEY && process.env.PAYPALSECRET_KEY);
