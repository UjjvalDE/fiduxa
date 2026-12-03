// Central pricing & operations configuration.
// All money values are integer cents. Placeholder values – confirm with
// your accountant / business plan before launch (blueprint §9).
import { BERLIN_POSTCODE_REGEX } from "../data/berlin-postcodes.js";
import { legacyPayPalTests } from "../services/paypal-mode.js";

export const PRICING = {
  currency: "EUR",
  hourlyRateCents: Number(process.env.HOURLY_RATE_CENTS) || 2500, // €25.00 – admin can change it in Einstellungen
  minimumMinutes: 120, // 2-hour minimum
  maximumMinutes: 600, // customers can book up to 10 hours per visit
  roundingMinutes: 30, // round duration up to 30-minute steps
  areaM2PerHour: 30, // benchmark – calibrate with real Berlin jobs

  conditionFactor: {
    basic: 0.9,
    normal: 1,
    moderate: 1.25,
    heavy: 1.5,
  },

  // Recurring discounts are a business decision (blueprint: "do not assume").
  // Set a value to 0 to disable it.
  frequencyDiscount: {
    "one-time": 0,
    weekly: 0.1,
    biweekly: 0,
    monthly: 0, // "monthly" = every 4 weeks (Alle 4 Wochen)
  },

  // Whether displayed consumer prices include VAT – confirm with accountant.
  pricesIncludeVat: true,
  // German standard VAT. Set 0 for Kleinunternehmer (§ 19 UStG).
  vatRate: Number(process.env.VAT_RATE ?? 0.19),
};

export const OPERATIONS = {
  timezone: "Europe/Berlin",
  // [address audit 2026-11-30] Exactly the 193 postcodes of the official Berlin
  // address register (data/berlin-postcodes.js) – /^1[0-4]\d{3}$/ also matched
  // Potsdam, Teltow, Falkensee, Schönefeld …
  servicePostcodeRegex: BERLIN_POSTCODE_REGEX,
  // A booked slot is held this long while the customer pays.
  // Must be longer than the Stripe Checkout lifetime (30 min).
  holdMinutes: Number(process.env.SLOT_HOLD_MINUTES) || 35,
  // Customers can self-cancel a confirmed booking until this many hours before.
  cancellationCutoffHours: Number(process.env.CANCELLATION_CUTOFF_HOURS) || 24,
  // How far ahead customers may book (≈ 4 months)
  maxBookingDaysAhead: 122,
  // Same-day bookings: allowed when the start is at least this many hours away
  // (0 = from tomorrow only)
  minLeadHours: Number(process.env.MIN_LEAD_HOURS ?? 3),
  // Default daily booking window, created automatically for every bookable day
  // without an admin window (availability.service ensureDefaultWindows). The
  // cleaners' own hours, holidays and jobs then decide which times are offered.
  // Admins can still close a day (deactivate its window) or edit it.
  defaultWindow: { startTime: "06:00", endTime: "22:00", capacity: 20 },
  // Minutes kept free between two jobs of the same cleaner (travel)
  travelBufferMinutes: Number(process.env.TRAVEL_BUFFER_MINUTES) || 30,
  // Cleaners can hand back an accepted job until this many hours before start
  workerReleaseCutoffHours: Number(process.env.WORKER_RELEASE_CUTOFF_HOURS) || 24,
  // Start times are offered every N minutes inside an availability window
  startStepMinutes: 30,
  // Minutes kept free between two jobs of the same team (capacity check)
  teamBufferMinutes: 30,
  // Customer slot list / reservation (availability.service.js):
  //   mode "cleaners" – a start time is offered only while an eligible cleaner
  //     is free for the whole job incl. travelBufferMinutes (capped by the
  //     admin window capacity); "window" – admin window capacity only (legacy).
  //   unassignedConsumesCleaner – a held / confirmed booking without a cleaner
  //     still uses up one free cleaner (owner question, default yes).
  //   respectWorkingHours – only cleaners whose weekly hours cover the job count.
  slotCapacity: {
    mode: process.env.SLOT_CAPACITY_MODE === "window" ? "window" : "cleaners",
    unassignedConsumesCleaner: process.env.SLOT_UNASSIGNED_CONSUMES_CLEANER !== "false",
    respectWorkingHours: process.env.SLOT_RESPECT_WORKING_HOURS !== "false",
  },
  // Cleaner extra time may not run into the cleaner's next job (incl. travel
  // buffer): the request is refused with 409 WORKER_SCHEDULE_CONFLICT
  extraTimeBlockedByNextJob: process.env.EXTRA_TIME_BLOCKED_BY_NEXT_JOB !== "false",
  // Warn the admin if a confirmed job has no cleaner this many hours before start
  unassignedAlertHours: Number(process.env.UNASSIGNED_ALERT_HOURS) || 48,
  // Which bookings customers may start (admin: Einstellungen → Buchungsarten):
  // "both" (default), "one-time" (no new recurring plans) or "recurring"
  // (weekly / biweekly / monthly only). Running plans are never affected.
  bookingTypes: "both",
};

export const BOOKING_TYPES = ["both", "one-time", "recurring"];
export const RECURRING_FREQUENCIES = ["weekly", "biweekly", "monthly"];

/** Is this frequency offered for NEW bookings under the current booking-type setting? */
export const frequencyOffered = (frequency) => {
  const mode = OPERATIONS.bookingTypes;
  if (mode === "one-time") return frequency === "one-time";
  if (mode === "recurring") return RECURRING_FREQUENCIES.includes(frequency);
  return true;
};

// Gift cards (Mehrzweck-Gutscheine): sold without VAT, VAT arises on redemption
// Cleaner discount codes: a cleaner creates a code for their own customers.
// The booking then goes to THAT cleaner and the discount comes out of the
// cleaner's share (the platform commission is unchanged).
export const CLEANER_CODES = {
  allowedPct: [5, 10, 15, 20], // discount options a cleaner can choose
  maxActivePerCleaner: 5,
  validityDays: 180,
  perCustomerLimit: 1, // each customer can use a code once
};

export const GIFT_CARDS = {
  enabled: true,
  presetAmountsCents: [2500, 5000, 7500, 10000, 15000, 20000],
  minCustomCents: 2000,
  maxCustomCents: 50000,
  // § 195 BGB: 3 years, counted from the end of the purchase year
  validityYears: 3,
  maxPerBooking: 3,
};

// Fiduxa Rewards – customer loyalty points + referrals. Defaults only: the admin
// changes them under Rewards → Einstellungen (settings section "rewards").
// Issued points keep the values they were issued with (never retroactive).
// All three switches start OFF – production enables them step by step.
export const REWARDS = {
  enabled: false, // earning points + customer rewards page
  referralsEnabled: false, // referral links and referral rewards
  redemptionEnabled: false, // using points at checkout
  pointsPerEuro: 1, // per full € actually paid for the cleaning service
  pointValueCents: 5, // 1 point = €0.05 → 100 points = €5
  minRedeemPoints: 100,
  maxRedeemPct: 20, // of the cleaning price (after the recurring discount)
  validityMonths: 12, // per earning entry, from when the points became available
  minEligibleSpendCents: 0, // bookings paying less earn nothing
  eligibleServices: [], // empty = every service
  referrerPoints: 200,
  friendPoints: 100,
  attributionDays: 30, // referral link → registration window
  maxReferralsPerCustomer: 50, // successful referrals per referrer (0 = unlimited)
  maxPointsPerCustomerPerYear: 0, // cap on earned points per customer and calendar year (0 = none)
  expiryReminderDays: [30, 7, 0],
  referralsPerDayReview: 5, // more registrations per referrer and day → review flag
  termsUrl: "", // approved programme terms – the link is hidden until set
};

// Tips for the cleaner after a completed job (PayPal). 100 % go to the cleaner –
// no commission, no fee deducted (Fiduxa carries the PayPal fee). Not revenue.
export const TIPS = {
  enabled: true,
  presetAmountsCents: [500, 1000, 1500],
  minCents: 100, // 1 €
  maxCents: 20000, // 200 €
  // How long after completion a tip can be given (same as the review window)
  windowDays: 60,
};

// Cleaner pay (placeholder – confirm with your accountant / contracts)
// Payment options that do not depend on API keys
export const PAYMENT_OPTIONS = {
  cashEnabled: true, // pay the cleaner in cash at the end of the job
  mollieEnabled: true, // only effective with a Mollie key for the current mode (mollie.service.js)
  paypalEnabled: true, // legacy – PayPal is no longer offered (policy below)
  stripeEnabled: true, // only effective with STRIPE_SECRET_KEY
};

export const WORKER_PAY = {
  hourlyRateCents: Number(process.env.WORKER_HOURLY_RATE_CENTS) || 1800, // €18.00 / hour
  payoutDelayDays: Number(process.env.WORKER_PAYOUT_DELAY_DAYS) || 30,
  // How cleaner pay is calculated for newly completed jobs:
  // "commission" – cleaner gets (100 % − tier commission) of the job total;
  // "hourly"     – legacy model: hours × hourly rate, platform keeps the rest.
  payModel: process.env.WORKER_PAY_MODEL === "hourly" ? "hourly" : "commission",
  // Rating-based commission ladder. A cleaner must meet ALL requirements of a
  // level; the highest level met applies. Admin-configurable in settings.
  // Commission base = what the customer pays for the job (pricing.totalCents:
  // after promotions/recurring discounts, incl. VAT, before gift-card
  // redemption – gift cards are a payment method, not a discount).
  commissionTiers: {
    new: { commissionPct: 25 },
    bronze: { minJobs: 10, minReviews: 8, minRating: 4.5, commissionPct: 22 },
    silver: { minJobs: 25, minReviews: 20, minRating: 4.6, commissionPct: 19 },
    gold: { minJobs: 50, minReviews: 35, minRating: 4.7, commissionPct: 16 },
    platinum: { minJobs: 100, minReviews: 70, minRating: 4.8, commissionPct: 13 },
    diamond: { minJobs: 200, minReviews: 120, minRating: 4.9, commissionPct: 10 },
  },
};

// Finance dashboard assumptions (admin-configurable). These are ESTIMATES for
// management reporting – not tax advice. Defaults: German GmbH in Berlin
// (Körperschaftsteuer 15 % + Soli 0.825 % + Gewerbesteuer Hebesatz 410 % ≈ 30 %).
export const FINANCE = {
  incomeTaxRatePct: 30,
  // "full": Fiduxa sells the cleaning → VAT on the whole customer price.
  // "commission": Fiduxa only brokers (agent model) → VAT on the commission.
  // Which applies is a legal/tax question – confirm with your tax adviser.
  vatBasis: "full",
  monthlyFixedCostsCents: 0,
  fees: {
    // Estimate for EU cards – check your Mollie contract and adjust in Einstellungen → Finanzen
    mollie: { pct: 1.8, fixedCents: 25 },
    paypal: { pct: 2.49, fixedCents: 35 },
    stripe: { pct: 1.5, fixedCents: 25 },
  },
};

// Hard limits for every commission rate (tiers AND manual overrides).
// Each level up must be cheaper than the one below (default: −3 points).
export const COMMISSION_LIMITS = { minPct: 10, maxPct: 25 };

// [slot-A-config]
// Recurring plans (Putzplan): how far ahead occurrences are created, how long
// the preferred cleaner sees a new occurrence exclusively, pay-link hold (online)
// generateDaysAhead = safety net: customers pick + pay their next appointment themselves
// (after the cleaning); only if nothing is booked this many days before the next
// plan date is that date reserved automatically with a payment link.
export const RECURRING = { generateDaysAhead: 5, priorityHours: 24, onlineHoldDays: 7 };
export const RECURRING_DEFAULTS = Object.freeze({ ...RECURRING });
// Reachable as OPERATIONS.recurring from settings.service.js (non-enumerable:
// never copied by the spreads / Object.assign that apply the admin settings)
Object.defineProperty(OPERATIONS, "recurring", { value: RECURRING, enumerable: false });
Object.defineProperty(RECURRING, "defaults", { value: RECURRING_DEFAULTS, enumerable: false });
// [slot-B-config]
// Invoice issuer data (admin-configurable in Einstellungen → Rechnungen).
// Fiduxa is a sole proprietorship (Einzelunternehmen) – no commercial register
// entry, no VAT ID / tax number yet. Keep in sync with COMPANY in
// app/(site)/_shared/catalogue.ts. The VAT/legal model is settled with the tax
// adviser, so VAT display and the note are configurable too.
export const INVOICING = {
  companyName: process.env.INVOICE_COMPANY_NAME || "Fiduxa",
  // Owner of the sole proprietorship – printed as "Inhaber: …" on invoices
  // (§ 14 Abs. 4 Nr. 1 UStG needs the full name of the entrepreneur).
  // TODO(owner): full legal first + last name
  owner: process.env.INVOICE_OWNER || process.env.INVOICE_MANAGING_DIRECTOR || "Ujjval",
  phone: process.env.INVOICE_PHONE || "+49 155 6607 4974",
  addressLines: (process.env.INVOICE_ADDRESS_LINES || "Putlitzstraße 4|10551 Berlin|Deutschland").split("|").map((l) => l.trim()).filter(Boolean),
  // USt-IdNr. or Steuernummer
  taxId: process.env.INVOICE_TAX_ID || "",
  // Billing address printed on invoices (admin can override in Einstellungen → Rechnungen)
  email: process.env.INVOICE_EMAIL || process.env.SMTP_FIN || "billing@fiduxa-cleaning.com",
  // Shown under the totals, e.g. "Gemäß § 19 UStG wird keine Umsatzsteuer ausgewiesen."
  vatNote: process.env.INVOICE_VAT_NOTE || "",
  // false = Kleinunternehmer: no VAT line on the invoice
  showVat: process.env.INVOICE_SHOW_VAT !== "false",
};
// [slot-C-config]
// Money policies (owner-approved defaults, admin-configurable in Einstellungen):
// cancellation fees, cash limits and payout eligibility. All cents are integers.
export const POLICIES = {
  cancellation: {
    // Owner decision: one tier only – free until 24 h before, 20 % inside 24 h
    // (also when the cleaner cannot get access). No separate "very late" tier.
    freeHours: 24, // free of charge until this many hours before the start
    lateFeePct: 20, // fee (% of the price) inside freeHours
    cleanerSharePct: 80, // share of any fee the assigned cleaner receives
    refundWorkingDays: 7, // promise: refunds reach the customer via PayPal within 7 working days
  },
  cash: {
    maxTotalCents: 15000, // cash only up to this booking total
    minTier: "bronze", // assigned cleaner must have at least this tier
    suspendBelowCents: -10000, // cleaner net balance (pay − cash held) below → no new cash jobs
  },
  payouts: {
    // Owner decision: monthly settlement. Earnings of a calendar month (Berlin)
    // become due on this day of the following month. (The former Silver+ fast
    // partial payout was dropped – it does not fit a monthly cycle.)
    payoutDayOfMonth: 5,
  },
  // Owner decision (Mollie only, 12/2026 – PayPal removed): which customer payment methods can be
  // CHOSEN for new payments (bookings, edits, gift cards, pay links, manual
  // bookings). "stripe" (card) and "cash" stay implemented and can be switched
  // back on in Einstellungen → Richtlinien. Existing bookings that were paid
  // another way keep working (display, refunds, cash collection).
  // Office "invoice" bookings (admin manual / no provider configured) are not
  // governed by this list.
  paymentMethods: {
    enabled: legacyPayPalTests() ? ["paypal"] : ["mollie"], // subset of PAYMENT_METHOD_KEYS (paypal: older test suites only)
  },
  // Cleaner assignment (round 3, services/auto-assign.service.js):
  //   mode "auto"  – after payment the best suitable cleaner gets the job
  //                  as an offer to confirm; "board" – legacy open-job
  //                  board where cleaners accept jobs (kept for rollback).
  //   weights      – relative weight of each matching criterion (0–100 each)
  //   emergencyNoStrikeHours – "can't make it" reported more than this many
  //                  hours before the start never counts as a strike
  //   emergencyStrike – false = emergency reports never give a strike
  //   alternativesCount – alternative times offered when nobody is free
  //   retryMinutes – background re-matching interval for unassigned bookings
  //   escalateHours – urgent admin alert when still unassigned this close to the start
  assignment: {
    mode: process.env.ASSIGNMENT_MODE === "board" ? "board" : "auto",
    weights: { distance: 25, skills: 10, rating: 20, reliability: 20, preference: 15, workload: 10 },
    emergencyNoStrikeHours: 24,
    emergencyStrike: true,
    alternativesCount: 5,
    retryMinutes: 10,
    escalateHours: 24,
    // Board mode ("first cleaner to accept gets the job"):
    // the best-matching cleaners see a new job first, exclusively …
    priorityTopN: 10,
    priorityMinutes: 60,
    // … then every free cleaner. Safety net: still nobody this many hours
    // before the start → the best free cleaner is assigned automatically
    // (0 = off, the office assigns by hand).
    fallbackHours: 24,
    // Direct assignments (admin, auto mode, fallback, replacement, cleaner
    // code) are OFFERS until the cleaner confirms (auto-assign.service.js):
    //   confirmHours – normal response window
    //   confirmUrgentWithinHours / confirmUrgentMinutes – the job starts within
    //     this many hours → shorter window (minutes)
    //   confirmLatestBeforeStartHours – an offer never runs later than this
    //     many hours before the start (time left for a replacement)
    // No answer in time = declined → replacement (board / next candidate).
    confirmHours: 4,
    confirmUrgentWithinHours: 24,
    confirmUrgentMinutes: 60,
    confirmLatestBeforeStartHours: 2,
  },
};
export const PAYMENT_METHOD_KEYS = ["mollie", "paypal", "stripe", "cash"];
// Defaults captured once (settings.service.js merges admin overrides over them).
// settings.service.js reaches the policies through OPERATIONS (shared-slot rule:
// no new imports there); both links are non-enumerable so spreads/JSON never copy them.
Object.defineProperty(POLICIES, "defaults", { value: JSON.parse(JSON.stringify(POLICIES)), enumerable: false });
Object.defineProperty(OPERATIONS, "policies", { value: POLICIES, enumerable: false });
// [slot-D-config]
// --- Package E: trust & security -------------------------------------------
// Cleaner reliability rules (strikes). Admin-configurable in settings.
export const RELIABILITY = {
  lateReleaseHours: 24, // handing a job back closer than this = 1 strike
  strikeLimit: 3, // strikes inside the window → automatic pause
  strikeWindowDays: 90,
  strikesPerLateRelease: 1,
  strikesPerNoShow: 2,
};
export const RELIABILITY_DEFAULTS = Object.freeze({ ...RELIABILITY });

// Session lifetimes + admin two-factor policy
export const SECURITY = {
  customerSessionDays: 7, // customers / cleaners: sliding, renewed when < 1 day remains
  adminSessionHours: 24, // admins: absolute, never extended
  requireAdmin2fa: false,
};
export const SECURITY_DEFAULTS = Object.freeze({ ...SECURITY });

// Documents a cleaner must have verified before the admin can approve them
export const VERIFICATION = {
  requiredDocuments: ["id", "permit"],
};
export const VERIFICATION_DEFAULTS = Object.freeze({ requiredDocuments: [...VERIFICATION.requiredDocuments] });
export const DOCUMENT_KINDS = ["id", "permit", "gewerbe", "other"];
// [slot-E-config]
// Extra time per bathroom beyond the first (owner-approved default)
PRICING.bathroomMinutes = PRICING.bathroomMinutes ?? 20;
// [slot-F-config]
// Tier order from entry level to best (fixed keys; thresholds configurable)
export const COMMISSION_TIER_ORDER = ["new", "bronze", "silver", "gold", "platinum", "diamond"];

// What cleaners can show on their public profile
export const WORKER_SPECIALTIES = [
  "home-cleaning",
  "deep-cleaning",
  "end-of-tenancy",
  "office-cleaning",
  "windows",
  "ironing",
  "laundry",
  "oven-fridge",
  "balcony",
  "eco-products",
];
export const WORKER_LANGUAGES = ["de", "en", "pl", "uk", "ru", "tr", "ar", "es", "it", "fr", "pt", "ro"];

export const SUPPORTED_LOCALES = ["de", "en", "pl"];
export const DEFAULT_LOCALE = "de";

// Booking statuses that occupy a slot.
// (pending_quotation / quotation_sent / accepted are legacy statuses from the
// earlier quotation flow – kept so old records stay valid.)
export const ACTIVE_BOOKING_STATUSES = [
  "payment_pending",
  "confirmed",
  "in_progress",
  "pending_quotation",
  "quotation_sent",
  "accepted",
];

export const ALL_BOOKING_STATUSES = [
  "payment_pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "expired",
  // legacy
  "pending_quotation",
  "quotation_sent",
  "accepted",
  "rejected",
];
