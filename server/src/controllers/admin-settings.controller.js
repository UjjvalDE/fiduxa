import Review from "../models/review.model.js";
import { earnForBooking } from "../services/rewards.service.js";
import Payment from "../models/payment.model.js";
import { clearTrustpilotCache } from "../services/trustpilot.service.js";
import { mollieWebhookUrl } from "../services/mollie.service.js";
import { getSiteUrl } from "../utils/site-url.js";
import { demoModeActive, envPayPalMode, keysConfigured, legacyPayPalTests, paypalMode, setPayPalModeOverride } from "../services/paypal-mode.js";
import Settings from "../models/settings.model.js";
import { clearHomeTrustCache, defaultHomeReviewsMode } from "./worker-application.controller.js";
import mongoose from "mongoose";
import { z } from "zod";

import Booking from "../models/booking.model.js";
import { EXTRA_IDS } from "../data/catalogue.js";
import { saveSettings, settingsView } from "../services/settings.service.js";
import { recordAudit } from "../services/audit.service.js";
import { reconcileCommissionTiers } from "../services/commission.service.js";
import { BOOKING_TYPES, COMMISSION_LIMITS } from "../config/pricing.js";
import { DOCUMENT_KINDS } from "../config/pricing.js"; // [E]
import { recordCashPayment } from "../services/cash.service.js";
import { bumpAvailability } from "../services/availability.service.js";

const rate = z.number().min(0).max(0.5);

const commissionTier = z.object({
  minJobs: z.number().int().min(1).max(100000),
  minReviews: z.number().int().min(0).max(100000),
  minRating: z.number().min(0).max(5),
  commissionPct: z.number().min(COMMISSION_LIMITS.minPct).max(COMMISSION_LIMITS.maxPct),
});

const settingsSchema = z
  .object({
    pricing: z
      .object({
        hourlyRateCents: z.number().int().min(500).max(20000),
        minimumMinutes: z.number().int().min(30).max(720),
        maximumMinutes: z.number().int().min(60).max(720),
        roundingMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]),
        areaM2PerHour: z.number().min(5).max(200),
        vatRate: z.number().min(0).max(0.3).optional(),
        frequencyDiscount: z.object({ weekly: rate, biweekly: rate, monthly: rate }),
        // How strongly the home's condition scales the recommended time.
        // "normal" is the fixed reference (×1); a very clean home may be
        // cheaper (basic < 1), dirtier homes take longer (> 1).
        conditionFactor: z
          .object({
            basic: z.number().min(0.5).max(1),
            moderate: z.number().min(1).max(2),
            heavy: z.number().min(1).max(3),
          })
          .refine((c) => c.moderate <= c.heavy, "Moderate must not exceed heavy.")
          .optional(),
      })
      .refine((p) => p.minimumMinutes < p.maximumMinutes, "Minimum must be below maximum.")
      .refine((p) => p.minimumMinutes % p.roundingMinutes === 0 && p.maximumMinutes % p.roundingMinutes === 0, "Minimum and maximum must fit the time steps.")
      .optional(),
    extras: z
      .array(
        z.object({
          id: z.enum(EXTRA_IDS),
          minutes: z.number().int().min(0).max(480),
          priceCents: z.number().int().min(0).max(100000),
          active: z.boolean(),
        })
      )
      .max(EXTRA_IDS.length)
      .optional(),
    booking: z
      .object({
        startStepMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]),
        maxBookingDaysAhead: z.number().int().min(7).max(365),
        cancellationCutoffHours: z.number().int().min(0).max(168),
        teamBufferMinutes: z.number().int().min(0).max(120),
        travelBufferMinutes: z.number().int().min(0).max(180).optional(),
        // Booking types for NEW bookings (running recurring plans continue)
        bookingTypes: z.enum(BOOKING_TYPES).optional(),
      })
      .optional(),
    payments: z
      .object({ cashEnabled: z.boolean(), mollieEnabled: z.boolean().optional(), paypalEnabled: z.boolean().optional(), stripeEnabled: z.boolean() })
      .optional(),
    finance: z
      .object({
        incomeTaxRatePct: z.number().min(0).max(60),
        vatBasis: z.enum(["full", "commission"]),
        monthlyFixedCostsCents: z.number().int().min(0).max(100000000),
        fees: z.object({
          mollie: z.object({ pct: z.number().min(0).max(10), fixedCents: z.number().int().min(0).max(500) }).optional(),
          paypal: z.object({ pct: z.number().min(0).max(10), fixedCents: z.number().int().min(0).max(500) }),
          stripe: z.object({ pct: z.number().min(0).max(10), fixedCents: z.number().int().min(0).max(500) }),
        }),
      })
      .optional(),
    // [slot-A-settings-schema]
    recurring: z
      .object({
        generateDaysAhead: z.number().int().min(1).max(60),
        priorityHours: z.number().int().min(0).max(168),
        onlineHoldDays: z.number().int().min(1).max(30),
      })
      .optional(),
    // [slot-B-settings-schema]
    invoicing: z
      .object({
        companyName: z.string().trim().min(2).max(120),
        addressLines: z.array(z.string().trim().min(1).max(120)).min(1).max(6),
        taxId: z.string().trim().max(40),
        email: z.union([z.string().trim().email().max(254), z.literal("")]),
        vatNote: z.string().trim().max(300),
        showVat: z.boolean(),
      })
      .optional(),
    // [slot-C-settings-schema]
    // Money policies: cancellation fees, cash limits, payout eligibility
    policies: z
      .object({
        cancellation: z
          .object({
            freeHours: z.number().int().min(0).max(168),
            lateFeePct: z.number().int().min(0).max(100),
            cleanerSharePct: z.number().int().min(0).max(100),
            refundWorkingDays: z.number().int().min(1).max(30).optional(),
          }),
        cash: z.object({
          maxTotalCents: z.number().int().min(0).max(1_000_000),
          minTier: z.enum(["new", "bronze", "silver", "gold", "platinum", "diamond"]),
          suspendBelowCents: z.number().int().min(-1_000_000).max(0),
        }),
        // Monthly settlement: previous month's earnings are paid on this day
        payouts: z.object({
          payoutDayOfMonth: z.number().int().min(1).max(28),
        }),
        // Selectable customer payment methods (owner decision: Mollie only; "paypal" from
        // older admin clients is read as "mollie", PayPal is no longer offered)
        paymentMethods: z
          .object({
            enabled: z.array(z.enum(["mollie", "paypal", "stripe", "cash"])).min(1, "At least one payment method must stay enabled.").max(4)
              .transform((list) => [...new Set(list.map((m) => (m === "paypal" && !legacyPayPalTests() ? "mollie" : m)))]),
          })
          .optional(),
        // Automatic assignment (round 3): mode, matching weights, emergency rule
        assignment: z
          .object({
            mode: z.enum(["auto", "board"]),
            weights: z.object({
              distance: z.number().int().min(0).max(100),
              skills: z.number().int().min(0).max(100),
              rating: z.number().int().min(0).max(100),
              reliability: z.number().int().min(0).max(100),
              preference: z.number().int().min(0).max(100),
              workload: z.number().int().min(0).max(100),
            }).refine((w) => Object.values(w).some((v) => v > 0), "At least one weight must be above 0."),
            emergencyNoStrikeHours: z.number().int().min(0).max(336),
            emergencyStrike: z.boolean(),
            alternativesCount: z.number().int().min(1).max(10),
            retryMinutes: z.number().int().min(1).max(120),
            escalateHours: z.number().int().min(1).max(168),
            // Board mode: top-N cleaners see a new job first for N minutes, then everyone;
            // fallback = automatic assignment this many hours before the start (0 = off)
            priorityTopN: z.number().int().min(0).max(50).optional(),
            priorityMinutes: z.number().int().min(0).max(1440).optional(),
            fallbackHours: z.number().int().min(0).max(168).optional(),
            // Cleaner confirmation of direct assignments (response window)
            confirmHours: z.number().int().min(1).max(72).optional(),
            confirmUrgentWithinHours: z.number().int().min(0).max(168).optional(),
            confirmUrgentMinutes: z.number().int().min(15).max(720).optional(),
            confirmLatestBeforeStartHours: z.number().int().min(0).max(48).optional(),
          })
          .optional(),
      })
      .optional(),
    // [slot-D-settings-schema]
    reliability: z
      .object({
        lateReleaseHours: z.number().int().min(0).max(168),
        strikeLimit: z.number().int().min(1).max(20),
        strikeWindowDays: z.number().int().min(1).max(365),
      })
      .optional(),
    security: z
      .object({
        customerSessionDays: z.number().int().min(1).max(30),
        adminSessionHours: z.number().int().min(1).max(72),
        requireAdmin2fa: z.boolean(),
      })
      .optional(),
    verification: z.object({ requiredDocuments: z.array(z.enum(DOCUMENT_KINDS)).max(DOCUMENT_KINDS.length) }).optional(),
    // [slot-E-settings-schema]
    rewards: z
      .object({
        enabled: z.boolean(),
        referralsEnabled: z.boolean(),
        redemptionEnabled: z.boolean(),
        pointsPerEuro: z.number().min(0).max(20),
        pointValueCents: z.number().int().min(1).max(100),
        minRedeemPoints: z.number().int().min(1).max(100000),
        maxRedeemPct: z.number().int().min(1).max(100),
        validityMonths: z.number().int().min(1).max(60),
        minEligibleSpendCents: z.number().int().min(0).max(1000000),
        eligibleServices: z.array(z.string().trim().min(1).max(60)).max(30),
        referrerPoints: z.number().int().min(0).max(100000),
        friendPoints: z.number().int().min(0).max(100000),
        attributionDays: z.number().int().min(1).max(365),
        maxReferralsPerCustomer: z.number().int().min(0).max(10000),
        maxPointsPerCustomerPerYear: z.number().int().min(0).max(10000000),
        expiryReminderDays: z.array(z.number().int().min(0).max(90)).max(5),
        referralsPerDayReview: z.number().int().min(1).max(1000),
        termsUrl: z.union([z.literal(""), z.string().trim().url().max(300)]),
      })
      .optional(),
    // [slot-F-settings-schema]
    giftCards: z
      .object({
        enabled: z.boolean(),
        presetAmountsCents: z.array(z.number().int().min(500).max(200000)).min(1).max(8),
        minCustomCents: z.number().int().min(500).max(200000),
        maxCustomCents: z.number().int().min(500).max(200000),
        validityYears: z.number().int().min(1).max(10),
        maxPerBooking: z.number().int().min(1).max(5),
      })
      .refine((g) => g.minCustomCents <= g.maxCustomCents, "Minimum must be below maximum.")
      .optional(),
    workerPay: z
      .object({
        hourlyRateCents: z.number().int().min(0).max(10000),
        payoutDelayDays: z.number().int().min(0).max(90),
        payModel: z.enum(["commission", "hourly"]).optional(),
        commissionTiers: z
          .object({
            new: z.object({ commissionPct: z.number().min(COMMISSION_LIMITS.minPct).max(COMMISSION_LIMITS.maxPct) }),
            bronze: commissionTier,
            silver: commissionTier,
            gold: commissionTier,
            platinum: commissionTier,
            diamond: commissionTier,
          })
          .refine((t) => {
            const order = ["bronze", "silver", "gold", "platinum", "diamond"];
            for (let i = 1; i < order.length; i++) {
              const lo = t[order[i - 1]];
              const hi = t[order[i]];
              if (hi.minJobs <= lo.minJobs || hi.minReviews < lo.minReviews || hi.minRating < lo.minRating) return false;
            }
            return true;
          }, "Higher levels must have equal or stricter requirements.")
          .refine((t) => {
            const chain = ["new", "bronze", "silver", "gold", "platinum", "diamond"];
            for (let i = 1; i < chain.length; i++) if (t[chain[i]].commissionPct >= t[chain[i - 1]].commissionPct) return false;
            return true;
          }, "Every higher level must have a lower commission.")
          .optional(),
      })
      .optional(),
  })
  .strict();

// GET /api/v1/admin/settings
export const getSettings = (req, res) => res.json({ success: true, settings: settingsView() });

// PUT /api/v1/admin/settings  (any subset of sections)
export const updateSettings = async (req, res, next) => {
  try {
    const data = settingsSchema.parse(req.body);
    const before = settingsView();
    const settings = await saveSettings(data, req.user._id);
    // New commission rules → every cleaner's tier/rate is recalculated now
    // (future jobs only; recorded earnings stay untouched)
    if (data.workerPay?.commissionTiers) await reconcileCommissionTiers();
    bumpAvailability(); // start interval / buffer / max hours change the offered times
    await recordAudit({
      actor: req.user._id,
      action: "settings.updated",
      entityType: "Settings",
      entityId: req.user._id,
      before: Object.fromEntries(Object.keys(data).map((k) => [k, before[k]])),
      after: data,
    });
    // Fiduxa Rewards: programme changes also appear in the rewards audit log
    if (data.rewards) {
      await recordAudit({ actor: req.user._id, action: "rewards.settings_updated", entityType: "Settings", entityId: req.user._id, before: before.rewards ?? null, after: data.rewards });
    }
    return res.json({ success: true, message: "Settings saved.", settings });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/admin/bookings/:id/cash  { amountCents, collectedBy: "worker" | "office" }
// Record cash for a cash booking (e.g. the cleaner forgot to enter it).
export const recordBookingCash = async (req, res, next) => {
  try {
    const data = z
      .object({
        amountCents: z.number().int().min(0).max(1_000_000),
        collectedBy: z.enum(["worker", "office"]).default("worker"),
      })
      .parse(req.body);
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid booking ID." });
    }
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });
    if (booking.payment?.method !== "cash") {
      return res.status(409).json({ success: false, message: "This booking is not paid in cash." });
    }
    await recordCashPayment(booking, {
      amountCents: data.amountCents,
      actorId: req.user._id,
      byWorker: data.collectedBy === "worker" && Boolean(booking.assignedWorker),
    });
    await booking.save();
    // Fiduxa Rewards: a completed cash cleaning earns points once the cash is recorded
    await earnForBooking(booking.toObject()).catch(() => {});
    await recordAudit({
      actor: req.user._id,
      action: "booking.cash.recorded",
      entityType: "Booking",
      entityId: booking._id,
      after: data,
    });
    return res.json({ success: true, message: "Cash payment recorded.", payment: booking.payment, workerPayout: booking.workerPayout });
  } catch (error) {
    next(error);
  }
};

// Homepage reviews: fixed sample reviews ("showcase") or real customer reviews ("real")
export const getHomeReviewsMode = async (req, res, next) => {
  try {
    const doc = await Settings.findOne({ key: "platform" }).select("homeReviewsMode").lean();
    const realCount = await Review.countDocuments({ hidden: false });
    res.json({ success: true, mode: doc?.homeReviewsMode ?? defaultHomeReviewsMode(), realCount });
  } catch (error) {
    next(error);
  }
};

export const setHomeReviewsMode = async (req, res, next) => {
  try {
    const mode = req.body?.mode;
    if (!["showcase", "real"].includes(mode)) return res.status(400).json({ success: false, message: "mode must be showcase or real" });
    const doc = await Settings.findOneAndUpdate({ key: "platform" }, { $set: { homeReviewsMode: mode } }, { upsert: true, returnDocument: "after" });
    clearHomeTrustCache();
    clearTrustpilotCache();
    await recordAudit({ actor: req.user._id, action: "settings.homeReviewsMode", entityType: "settings", entityId: doc._id, after: { mode } });
    res.json({ success: true, mode });
  } catch (error) {
    next(error);
  }
};

// Payment mode: Mollie "live" (real money, MOLLIE_LIVE_KEY) or "sandbox" (Mollie test mode, MOLLIE_DEMO_KEY).
// GET → { mode, envMode, keys: { live, sandbox }, openOrders }
export const getPaymentMode = async (req, res, next) => {
  try {
    const openOrders = await Payment.countDocuments({ provider: { $in: ["mollie", "paypal"] }, status: "created", expiresAt: { $gt: new Date() } });
    res.json({
      success: true,
      mode: paypalMode(),
      envMode: envPayPalMode(),
      keys: { live: keysConfigured("live"), sandbox: keysConfigured("sandbox") },
      openOrders,
      // Mollie: the webhook URL is sent with every payment (needs a public https site)
      sandboxWebhook: Boolean(mollieWebhookUrl(getSiteUrl())),
      demoActive: demoModeActive(),
    });
  } catch (error) {
    next(error);
  }
};

// PUT { mode } – takes effect at once for new payments; running payments finish in their own mode
export const setPaymentMode = async (req, res, next) => {
  try {
    const mode = req.body?.mode;
    if (!["live", "sandbox"].includes(mode)) return res.status(400).json({ success: false, message: "mode must be live or sandbox" });
    if (!keysConfigured(mode)) {
      return res.status(409).json({ success: false, code: "PAYPAL_KEYS_MISSING", message: `The Mollie ${mode === "live" ? "live" : "test"} key is not configured on the server.` }); // code name kept for older admin clients
    }
    const before = paypalMode();
    const doc = await Settings.findOneAndUpdate({ key: "platform" }, { $set: { paypalMode: mode } }, { upsert: true, returnDocument: "after" });
    setPayPalModeOverride(mode);
    await recordAudit({ actor: req.user._id, action: "settings.paymentMode", entityType: "settings", entityId: doc._id, before: { mode: before }, after: { mode } });
    res.json({ success: true, mode });
  } catch (error) {
    next(error);
  }
};

