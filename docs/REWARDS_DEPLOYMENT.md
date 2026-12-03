# Fiduxa Rewards — deployment, migration, security and rollback

Branch `feature/fiduxa-rewards-referral` (based on production `55829fa`,
local rollback tag `rollback/prod-before-rewards`). **Not deployed. Deploy only
after explicit approval.**

## 1. What a deploy changes

| Area | Change | Risk control |
|---|---|---|
| New collections | `rewardaccounts`, `rewardtransactions`, `rewardreservations`, `referrals`, `referralvisits`, `rewardcampaigns`, `rewardflags` | Created empty on first use; indexes created by Mongoose on start |
| Existing collections | `bookings`: new optional fields `pricing.rewardsPoints`, `pricing.rewardsDiscountCents`, `payment.cashVerifiedAt/By`, `invoice.rewardsDiscountCents`; `settings`: new section `rewards`; `referrals.notified` | Additive only, defaults 0/empty – old documents unchanged |
| Booking / payment code | Quote engine, discount lifecycle, cash recording, refunds, completion, invoice, cleaner commission base | With the switches OFF every new branch is inert: no points, no reservations, prices identical |
| New job | `rewards` (hourly) | Expiry/reminders do nothing while no points exist |
| New routes | `/api/v1/rewards/*` (customer + 2 public), `/api/v1/admin/rewards/*` | Public routes rate-limited; return "not available" while disabled |

No data migration script is needed. Nothing is deleted or rewritten.

## 2. Feature switches (Admin → Rewards → Einstellungen, settings section `rewards`)

- `enabled` – earning points + customer rewards page
- `referralsEnabled` – referral links and referral rewards
- `redemptionEnabled` – using points at checkout

**All three default to OFF.** A deploy therefore changes nothing for customers.

## 3. Deployment order (after approval)

1. **Backup** the production database (`mongodump` of the bundled Mongo container) and keep it until the programme has run for a few weeks.
2. Merge the approved branch(es) into `main` (UI branches first into the rewards branch).
3. Manual deploy as usual (rsync + `deploy/aws/deploy.sh`).
4. On the server: `node src/scripts/sync-indexes.js --dry-run` → must only show `create:` lines for the seven rewards collections, then run without `--dry-run`. (Mongoose also creates them on start.)
5. **Smoke tests with the switches OFF** (see §5) – the site must behave exactly as before.
6. **Start bonus for past cleanings** (decided 2026-12-03: all past paid, completed cleanings): `node src/scripts/rewards-backfill.js --dry-run` → check cleanings / customers / points / nominal € with the owner → then without `--dry-run`. Demo-mode payments are excluded, cash cleanings only when the cash is proven (else pending), no e-mails, safe to re-run.
7. Enable `enabled` only (earning). Watch for one or two days: admin overview, `rewards` job log, ledger drift check (`Rewards balance differs from ledger` must not appear).
8. Enable `redemptionEnabled` after a test booking with points in Mollie **demo** mode.
9. Enable `referralsEnabled` once the programme terms URL is approved and set.

No environment variables are added.

## 4. Payment & booking regression (run before every enable step)

- Normal online booking (Mollie demo) → paid → confirmed → completed → invoice: unchanged price.
- Welcome offer "Willkommensangebot 2026" still applied for a new verified customer.
- Cash booking → completed with cash amount → invoice.
- Customer cancellation with refund; late cancellation fee.
- Gift card booking; tip.
- Cleaner payout for a completed job: amount unchanged (points never reduce cleaner pay).

## 5. Smoke tests

- Home page, booking quote, booking with Mollie demo, `/konto`, `/worker`, `/admin` load.
- `GET /api/v1/rewards/program` → `enabled:false` while off.
- Admin → Rewards overview loads with zeros.

## 6. Rollback

- **Fastest (no code change):** switch the three rewards switches OFF. Earning, referral rewards and redemption stop at once; checkout returns to promotions only. Existing points and the ledger stay untouched.
- **Open reservations:** bookings already created with points keep their discount (the price the customer saw). Points of bookings that expire/cancel are returned automatically by the existing hold expiry and the hourly job.
- **Code rollback:** redeploy `rollback/prod-before-rewards` (`55829fa`). The old code ignores the new fields and collections, so no database rollback is needed; the rewards collections simply stay (keep them – they are the customers' points history).
- **Database restore** only if data was damaged – from the backup of step 1. Never delete reward collections to "roll back".
- Rolling back code does **not** undo database changes; that is intended (ledger is preserved).

## 7. Security report (implemented)

- Authentication/authorisation: existing `protect` + `authorize("consumer")` for customer endpoints (own data only, owner from the session, never from the request); admin endpoints behind the existing admin router (`authorize("admin")`). Customers/cleaners get 403 (tested).
- All amounts server-side: points, discounts and eligibility are recalculated on the server for quote and booking; the booking is rejected when the price the customer saw changed.
- Double spending: atomic guarded updates on the account + per-lot allocation; unique reservation per booking; unique idempotency key per ledger entry (tested with 6 parallel redemptions → 1 success).
- Replays / duplicate webhooks / repeated completions: capture, earn, referral rewards and e-mails are claimed once (tested).
- Never negative: debits/reversals take only what is available; the rest is recorded as `shortfallPoints` and flagged.
- Referral abuse: random 8-character codes (no PII, unique index), self-referral and existing customers rejected, one owner per customer, 30-day window, same identity / same address / unusual volume → review (admin decides, no automatic bans), rate-limited public endpoints.
- Cash: points of cash cleanings stay pending until the cash is proven (cleaner payout with the cash netted settled, or confirmed by the office) – the cleaner's report alone is not enough.
- Audit: every admin action (`rewards.*`) with actor, before/after, reason; exports are audited; CSV export without e-mail/phone, formula-safe cells.
- Privacy: no IP or user agent stored for link visits; inviters see friends only as "First name + initial"; GDPR export includes rewards data, account deletion suspends rewards and removes the referral code; unused visits auto-deleted after 400 days.
- E-mails: transactional only (own points/invitations), no advertising, no e-mail to inactive/deleted accounts.

## 8. Known limitations

- There is one admin role (no finance sub-role) – all admins can adjust points; every action needs a reason and is audited.
- Refunds made outside the app (Mollie dashboard) are not synced (existing limitation for all refunds); admin can reverse points manually.
- Points used on a cancelled booking return to their original lots with their original expiry (if that date passed, they expire at the next job run, with an e-mail).
- Extra-time payments, tips and gift-card-paid parts earn no points (by design, see plan).
- Programme terms and privacy-policy wording are **not** written – legal review needed before `referralsEnabled` goes on.
