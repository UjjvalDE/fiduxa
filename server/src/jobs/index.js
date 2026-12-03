// Background job registry. Both the API process (RUN_JOBS_IN_API !== "false")
// and the worker (worker.js) run these through the scheduler; a MongoDB lock
// per job guarantees that only one process executes a given job at a time.
import { ensureDefaultWindows, expireStaleHolds } from "../services/availability.service.js";
import { runRewardsMaintenance } from "../services/rewards-jobs.service.js";
import { advanceOpenJobs, alertUnassignedJobs } from "../services/job-dispatch.service.js";
import { loadSettings } from "../services/settings.service.js";
import { expireGiftCards } from "../services/gift-card.service.js";
import { deliverDueGiftCards } from "../services/gift-card-purchase.service.js";
import { expirePersonalCodes } from "../services/personal-code.service.js";
import { reconcileCommissionTiers } from "../services/commission.service.js";
import { purgeOldApplications } from "../controllers/worker-application.controller.js";
import { processEmailOutbox } from "../services/email.service.js";
import { processJobConfirmations } from "../services/job-completion.service.js";
import { expireStaleExtraTimeRequests } from "../services/extra-time.service.js";
import { processDocumentExpiries } from "../services/work-eligibility.service.js";
import { purgeSettledPayoutDetails } from "../services/account-privacy.service.js";
import { expireAssignmentOffers, retryUnassignedBookings } from "../services/auto-assign.service.js";
import { processPendingDeletes } from "../services/file-store.service.js";
import { reconcileMolliePayments } from "../controllers/payment.controller.js";
import { logger } from "../utils/logger.js";

const MINUTE = 60_000;

// Run several independent tasks; one failure never stops the others.
const runAll = async (tasks) => {
  const summary = {};
  for (const [name, fn] of Object.entries(tasks)) {
    try {
      summary[name] = await fn();
    } catch (error) {
      summary[name] = `error: ${error.message}`;
      logger.error({ err: error, task: name }, "Job task failed");
    }
  }
  return summary;
};

export const JOBS = [
  {
    // Release unpaid holds, gift card delivery/expiry, personal codes, settings
    // changed by another instance, "still unassigned" alerts, offers nobody
    // confirmed in time
    name: "housekeeping",
    everyMs: MINUTE,
    run: () =>
      runAll({
        expiredHolds: expireStaleHolds,
        giftCardsDelivered: deliverDueGiftCards,
        giftCardsExpired: expireGiftCards,
        personalCodesExpired: expirePersonalCodes,
        settingsReloaded: async () => {
          await loadSettings();
          return true;
        },
        unassignedAlerts: alertUnassignedJobs,
        // Direct assignments nobody confirmed in time → replacement (both modes)
        assignmentOffers: () => expireAssignmentOffers(),
        // Board mode: top-cleaner window over → everyone; fallback assignment
        openJobs: () => advanceOpenJobs(),
        // Cleaner extra-time requests nobody answered within 2 h
        extraTimeExpired: () => expireStaleExtraTimeRequests(),
        // Object-storage deletes that failed earlier (R2 down …)
        pendingFileDeletes: processPendingDeletes,
      }),
  },
  {
    // Auto assignment: retry confirmed bookings without a cleaner every
    // POLICIES.assignment.retryMinutes (each booking), urgent admin alert
    // when still unassigned escalateHours before the start
    name: "assignmentWatch",
    everyMs: MINUTE,
    run: () => retryUnassignedBookings(),
  },
  {
    // Safety net: recompute commission tiers; GDPR purge of old applications
    name: "dailyMaintenance",
    everyMs: 24 * 60 * MINUTE,
    runOnStart: true,
    run: () =>
      runAll({
        tiersReconciled: reconcileCommissionTiers,
        applicationsPurged: purgeOldApplications,
        // Booking calendar: default window for every bookable day (today … +4 months)
        defaultWindows: ensureDefaultWindows,
      }),
  },
  {
    // Fiduxa Rewards: expiry (+ e-mails), reminders, verified cash points,
    // stale reservations, ledger drift check – all idempotent
    name: "rewards",
    everyMs: 60 * MINUTE,
    run: () =>
      runAll({
        maintenance: runRewardsMaintenance,
      }),
  },
  {
    // Deliver queued / retry-due transactional e-mails
    // (all mail is sent from here – requests only enqueue; see email.service.js)
    name: "emailOutbox",
    everyMs: 10_000,
    run: () => processEmailOutbox(),
  },
  {
    // Job-confirmation watch: "shift ended – please complete" to the cleaner right at the
    // end of the shift, admin alert after the grace window (job name kept for the scheduler lock)
    name: "noShowWatch",
    everyMs: MINUTE,
    // (No "cleaner delayed" alert any more: cleaners no longer tap "start" – owner decision 12/2026)
    run: () => runAll({ jobConfirmations: () => processJobConfirmations() }),
  },
  {
    // Mollie safety net: open / processing payments re-read in case a webhook was lost
    name: "mollieReconcile",
    everyMs: 5 * MINUTE,
    run: () => reconcileMolliePayments(),
  },
  {
    // Cleaner ID / work permit: reminders 30 + 7 days before expiry, admin alert on expiry
    // (+ future jobs beyond the expiry listed for reassignment); bank details of
    // deleted cleaners are purged once their last payout has settled
    name: "documentExpiryWatch",
    everyMs: 60 * MINUTE,
    runOnStart: true,
    run: () => runAll({ documentExpiries: processDocumentExpiries, settledPayoutDetailsPurged: purgeSettledPayoutDetails }),
  },
];

// Recurring bookings (owned by another module) – optional until the file exists
try {
  const m = await import("./recurring.js");
  if (m.recurringJob) JOBS.push(m.recurringJob);
} catch {
  /* recurring.js not present yet */
}

export const findJob = (name) => JOBS.find((job) => job.name === name);
