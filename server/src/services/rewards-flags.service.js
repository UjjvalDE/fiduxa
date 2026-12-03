// Fiduxa Rewards – review flags. A flag is a hint for an admin, never an
// automatic ban. The same finding is flagged once (unique dedupeKey).
import RewardFlag from "../models/reward-flag.model.js";
import { logger } from "../utils/logger.js";

export const raiseFlag = async ({ kind, customer = null, referral = null, booking = null, transaction = null, details = "", dedupeKey }) => {
  try {
    return await RewardFlag.create({ kind, customer, referral, booking, transaction, details: String(details).slice(0, 1000), dedupeKey });
  } catch (error) {
    if (error?.code === 11000) return null; // flagged already
    logger.error({ err: error.message, kind }, "Rewards flag failed");
    return null;
  }
};
