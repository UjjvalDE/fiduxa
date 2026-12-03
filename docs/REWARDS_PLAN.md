# Fiduxa Rewards — audit summary & implementation plan

Branch `feature/fiduxa-rewards-referral`, based on production `55829fa`
(local rollback tag `rollback/prod-before-rewards`). Nothing here is deployed.

## 1. What already exists (reused, not rebuilt)

| Need | Existing piece reused |
|---|---|
| Price engine | `quote.service.js buildQuote` (one promotion, then VAT, then gift cards) |
| Discount lifecycle | `booking-discounts.service.js` reserve → finalize (on confirm) → release (cancel/expire) → reacquire (late payment) |
| Ledger pattern | `GiftCardTransaction`: signed entries, unique `idempotencyKey`, atomic conditional `$inc` |
| No multi-doc transactions | Production Mongo is a standalone container → atomic updates + `ReservationLock` (`utils/lock.js`) + idempotency keys, same as gift cards/payments |
| Payments | Mollie settle (locked, idempotent) → `confirmBooking`; every refund goes through `refundPaymentRecord` |
| Completion | `completeJob` (atomic claim) — the "completed" moment |
| Cash | `recordCashPayment` (cleaner report) — not proof; payout netting / admin confirmation is |
| New customer checks | `hasPriorBooking`, `fingerprintOf` (welcome-abuse detection) |
| Settings | single `Settings{key:"platform"}` doc, defaults in `config/pricing.js`, admin sections, audited |
| Emails | outbox (`sendRawEmail`, `emailLayout`, de/en/pl dicts), dedupe by stamping the owning doc |
| Audit | `recordAudit`, admin page `/admin/protokoll` |
| Jobs | `jobs/index.js` (locked, idempotent runs) |
| Admin UI | admin shell NAV/GROUPS, `PageHeader/SectionCard/useApi/...`, recharts, CSV download helper |
| Customer UI | account nav, `checkout-discounts.tsx` (promo/gift card/welcome hint) |

No customer referral programme exists. Cleaner discount codes (`rabattcodes`) are cleaner-funded booking codes – not reused.

## 2. Business rules (defaults – all admin-configurable, never retroactive)

- **Earn:** `floor(paid € for the cleaning service)` points. "Paid" = money the customer actually paid for this booking's service (online or cash) after all discounts, minus refunds. Excluded: tips, extra-time/price adjustments (separate payments), gift-card-covered part (prepaid money, often issued free), cancelled/unpaid bookings.
- **When:** at completion of a paid booking. Online → available immediately. Cash → **pending** until the cash is verified (cleaner payout with the cash netted is settled, or an admin confirms it).
- **Value:** 1 point = €0.05 (100 points = €5). Integer points, money in cents only.
- **Redeem:** min 100 points, max 20 % of the cleaning price (after recurring discount), in whole points. Treated like a price discount (before VAT, shown on the invoice) – same as promotions.
- **No stacking:** a booking uses either the best promotion (incl. "Willkommensangebot 2026") **or** points. The quote returns both values and which is better; the customer chooses. The welcome offer itself is untouched.
- **Reserve → capture → release:** points are reserved at booking creation (taken from the oldest lots first), captured when the booking is confirmed/paid, released on expiry/cancel, re-reserved on a late payment.
- **Expiry:** 12 months per earning entry (lots, FIFO). Reminders 30 days, 7 days, on the day.
- **Refunds:** full refund/cancellation → earned points reversed, redeemed points returned. Partial refund → earned points recalculated, difference reversed. Never a negative balance: what was already spent is recorded as a shortfall and flagged for review.
- **Referral:** referrer 200, friend 100, only after the friend's first paid + completed (cash verified) cleaning; friend must be new (no prior booking), email verified, not the referrer. One referral owner per customer, first valid attribution wins, 30-day attribution window.
- **Flags:** `rewards.enabled`, `rewards.referralsEnabled`, `rewards.redemptionEnabled` – all **off** by default.

## 3. Data model (new collections)

- `RewardAccount` – one per customer: cached balances (available, pending, reserved, lifetime earned/redeemed/expired), status (active/suspended), referral code (unique, random, no PII).
- `RewardTransaction` – immutable ledger: type (earn, referral_referrer, referral_friend, redeem, release, reverse, expire, adjust_credit, adjust_debit), signed points, status, booking/referral/campaign refs, `remainingPoints` + `expiresAt` for earning lots, unique `idempotencyKey`, `notifiedAt`.
- `RewardReservation` – per booking: points, discount cents, lot allocations, status (reserved/captured/released), attempt.
- `Referral` – referrer, referred customer, code, status timeline, qualifying booking, rewards, review status, reasons.
- `ReferralVisit` – anonymous click record (code, visit id, time) for the 30-day window (no IP stored).
- `RewardCampaign` – double points / bonus / referral campaigns, dates, budget, limits, status.
- `RewardFlag` – fraud/review items.
- Settings section `rewards` (in the existing settings document). Audit via the existing audit log (`rewards.*` actions).

Key indexes: unique referral code, unique idempotency key, unique (booking, type=earn), unique referral per referred customer, customer+createdAt, expiresAt for open lots, reservation by booking, campaign status+dates.

## 4. Integration points

- `buildQuote`: new `rewards` option → computes points discount and comparison; `pricingSnapshot` stores `rewards{points, discountCents}`.
- `reserve/finalize/release/reacquireBookingDiscounts`: points reservation lifecycle.
- `repriceBooking`: keep reserved points within the 20 % cap, release the rest.
- `completeJob` → earn; cash verification → release pending; `refundPaymentRecord` → reverse; `cancelBooking` → reverse/return.
- Registration (`register`, OAuth): referral attribution; `verifyEmail` → referral step.
- Invoice: "Treuepunkte-Rabatt" row (before VAT).
- GDPR export/anonymise include rewards data.

## 5. Delivery order (small commits)

1. Models, settings, ledger service + tests
2. Checkout redemption (quote, booking lifecycle, invoice) + tests
3. Earning, cash verification, refunds/cancellations + tests
4. Referral engine (codes, /ref links, attribution, qualification, flags) + tests
5. Emails, expiry job, reminders + tests
6. Customer UI (Rewards page, nav, checkout choice, registration code)
7. Admin API + UI (overview, customers, referrals, transactions, campaigns, settings, review, reports/CSV, audit)
8. Regression run, reports, deployment & rollback plan

## 6. Not done without approval

- No legal terms are written or published. The rewards page links to programme terms only once an approved URL is set in settings.
- Privacy-policy wording for referrals is drafted in the final report, not published.
- No admin sub-role system exists (all admins are equal); this is reported, not invented.
