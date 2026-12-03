// Fiduxa Rewards – one-time start bonus for cleanings from before the programme.
// Points for every paid + completed cleaning (same rules as normal earning).
// Safe to re-run: each booking is credited at most once.
//
//   node src/scripts/rewards-backfill.js --dry-run   → only show what would be credited
//   node src/scripts/rewards-backfill.js             → credit
import "dotenv/config";
import mongoose from "mongoose";

import connectDB from "../config/db.js";
import { REWARDS } from "../config/pricing.js";
import { loadSettings } from "../services/settings.service.js";
import { backfillPastCleanings } from "../services/rewards.service.js";

const dryRun = process.argv.includes("--dry-run");
await connectDB();
await loadSettings();
const result = await backfillPastCleanings({ dryRun });
const euros = (p) => ((p * REWARDS.pointValueCents) / 100).toFixed(2);
console.log(
  `${dryRun ? "[dry run] would credit" : "credited"}: ${result.bookings} cleanings, ${result.customers} customers, ` +
    `${result.points} points available (nominal € ${euros(result.points)}), ${result.pendingPoints} points pending (cash not verified), ${result.skipped} skipped`
);
await mongoose.disconnect();
