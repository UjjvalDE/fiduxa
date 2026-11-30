# Fiduxa API v1

Base URL: `http://localhost:3100/api/v1` · Auth: `Authorization: Bearer <token>`
Money is always integer cents (EUR). Dates are `YYYY-MM-DD` (Berlin calendar day).
Validation errors return `422` with `details: [{ field, message }]`.
Auth: HttpOnly session cookie or `Authorization: Bearer <token>`. The complete
route list with guards and rate limits is in the [appendix](#appendix-route-inventory).

## Errors & status codes
Every error is JSON `{ success: false, message, code?, details? }` – never an HTML page or a stack trace.
| Status | When |
|---|---|
| 400 | Invalid JSON body (`Invalid JSON body.`), invalid ObjectId in the path (`Invalid … ID.`), cast errors |
| 401 | No / invalid / expired session token, token issued before the last password change |
| 403 | Logged in with the wrong role; cleaner not approved / email not verified (`workerStatus` in the body) |
| 404 | Record not found **or not yours** (other customers' bookings answer 404, not 403); unknown route (`API endpoint not found.`) |
| 409 | State conflicts (already rated, open complaint exists, slot taken, duplicate code/email …), `PROFILE_INCOMPLETE` |
| 413 | Body larger than the route's limit (JSON 1 MB; CV/documents 8 MB; complaint photos 13 MB) |
| 422 | Validation failed (zod / mongoose) → `details: [{ field, message }]` |
| 429 | Rate limit (per IP, see appendix; general API 1500 / 15 min) |
| 503 | `SERVER_BUSY`, `DB_UNAVAILABLE`, `DB_TIMEOUT`, `MAINTENANCE` (all with `Retry-After`), and intended 503s such as "Booking is busy right now" (a short lock is held – retry) or "PayPal is not configured" – these keep their message |
| 500 | Unexpected bug only: generic `Internal server error.` (details go to the log, never to the client) |

**Duplicate submissions**: a review (unique per booking), a complaint (one open complaint per booking, locked), a cleaner application (one per email within 30 days, locked) answer `409` on a repeat; the contact form and B2B requests answer `201` again but store and forward an identical submission only once within 10 minutes (B2B: same reference).

**Guard test**: `tests/e2e/api-inventory.e2e.mjs` walks every registered route and fails when a new route is neither guarded (`protect` / `authorize`) nor on its explicit public list, when a guard answers anything but 401/403, or when malformed input yields a 5xx.

## Public
| Method | Path | Notes |
|---|---|---|
| GET | `/services` | Service catalogue (incl./excl. lists) |
| GET | `/services/:serviceId` | |
| GET | `/extras?serviceId=` | 15 extras with minutes, price, Lucide icon |
| GET | `/pricing` | Hourly rate, minimum, factors, slots |
| POST | `/service-area/check` | `{ postcode }` → `serviceable` |
| POST | `/bookings/estimate` | `{ serviceId, areaM2, condition, frequency, extras[] }` |
| GET | `/bookings/availability/days?from=&to=` | Days with free admin slots (tomorrow … +90 days) |
| GET | `/bookings/availability?date=` | Admin slots of the day: `{ id, startTime, endTime, available, remaining }` |
| POST | `/business-requests` | B2B quote request (see business-request.controller.js) |
| POST | `/contact` | `{ name, email, phone?, subject?, message, privacyAccepted: true }` |

## Auth & profile
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | Customer account |
| POST | `/auth/login` | Rate limited 20 / 15 min |
| GET | `/auth/me` | |
| POST | `/auth/forgot-password` | `{ email }` – always generic 200 |
| POST | `/auth/reset-password` | `{ token, password }` |
| GET/PATCH | `/users/me` | `{ name?, phone? }` |
| PATCH | `/users/me/password` | `{ currentPassword, newPassword }` → new token, old tokens revoked |

## Customer
| Method | Path | Notes |
|---|---|---|
| POST | `/bookings` | Instant booking: `{ …property, durationMinutes?, slotId (window id), startTime "HH:MM", preferredDate, earlyStartConsent: true, locale, pets?: boolean, paymentMethod?: "stripe"\|"paypal"\|"cash" }`. `cash` → confirmed immediately, the cleaner collects the money after the job → reserves the slot (35 min hold) and returns `checkoutUrl` (Stripe Checkout or PayPal approval page). Without any online method: confirmed immediately (invoice). |
| GET | `/bookings/my-bookings?scope=upcoming\|past` | `{ bookings, unread: { [bookingId]: count } }`; `assignedWorker` = `{ name, avatarUpdatedAt }` |
| GET | `/customer/bookings/:id` | `{ booking, cleaner: CleanerCard\|null, review\|null, canReview, unreadMessages }` |
| GET/POST | `/customer/bookings/:id/messages` | Q&A thread (customer + cleaner + office). POST `{ body }` (max 2000). GET → `{ messages[{_id, body, authorRole, authorName, mine, createdAt}], canWrite, hasCleaner }` and marks as read |
| POST | `/customer/bookings/:id/review` | `{ rating 1-5, punctuality?, quality?, friendliness?, comment? }` – once, completed jobs, within 60 days |
| POST | `/customer/bookings/:id/tip` | `{ amountCents }` (100–20000; UI offers 5/10/15 € or own amount) – optional tip for the cleaner of a completed booking (within 60 days, one tip per booking) → `{ checkoutUrl }` (separate PayPal payment, purpose `tip`). `GET /customer/bookings/:id` returns `tip`, `canTip`, `tipOptions` |
| POST | `/customer/bookings/:id/tip/capture` | `{ orderId }` – PayPal return page (`/konto/buchungen/:id/trinkgeld`); idempotent, a tip is credited once → `{ outcome: paid\|already_paid\|pending, tip }` |
| POST | `/customer/bookings/:id/cancel` | `{ reason? }` – unpaid anytime, confirmed until 24 h before; paid bookings are refunded automatically |

## Payments (Stripe hosted checkout · PayPal)
| Method | Path | Notes |
|---|---|---|
| GET | `/payments/config` | `{ onlinePaymentAvailable, methods: ("stripe"\|"paypal")[], bookingMethods: (…\|"cash")[], cashEnabled }` |
| GET | `/payments/booking/:bookingId` | Customer: payment status of own booking |
| POST | `/payments/checkout` | `{ bookingId, method? }` → `{ url }` – start/retry payment for a `payment_pending` booking while the hold is valid (redirect to `url`) |
| POST | `/payments/paypal/capture` | `{ bookingId, orderId }` – called by `/zahlung/paypal?booking=…&token=<orderId>` after PayPal approval. Verifies the amount with PayPal, confirms the booking → payment summary. 402 = not approved/declined (retry), 409 = reservation expired/cancelled (not charged) |
| POST | `/payments/webhook` | Stripe only – signature verified; marks paid and confirms the booking |

## Worker
| Method | Path | Notes |
|---|---|---|
| POST | `/worker/accept-invitation` | `{ token, password }` (public) |
| GET | `/worker/me` | Checklist, status, profile, `avatarUrl`, `availability`, `holidays`, `payRateCents`, `stats` (approved), `earnings` summary (approved), `upcomingCount`, `options {specialties, languages}` |
| PUT | `/worker/profile` | `{ address, serviceAreas[], experienceYears, bio?, languages[]?, specialties[]?, petsOk?, bringsSupplies?, publicVisible? }` |
| PUT/DELETE | `/worker/avatar` | `{ image: "data:image/jpeg;base64,…" }` (JPG/PNG/WebP ≤ 400 KB, resize in the browser) → `{ avatarUrl }` |
| PUT | `/worker/availability` | `{ weekly: [{ weekday 1-7, start "HH:MM", end "HH:MM" }] }` – empty = always available |
| POST | `/worker/holidays` | `{ from, to, note? }` (YYYY-MM-DD, inclusive; 409 if a job is already accepted in that period) |
| DELETE | `/worker/holidays/:holidayId` | |
| GET | `/worker/calendar?from=&to=` | **Approved.** Own jobs + holidays + weekly hours (max 62 days) |
| GET | `/worker/earnings` | **Approved.** `{ summary, bank, jobs[{… status: pending\|due\|on_hold\|paid}], payouts[] }` |
| GET | `/worker/tips` | **Approved.** Tip statistics (real money only): `{ thisMonth { cents, count, customers }, months[12], last12MonthsCents, openCents, paidOutCents, recent[] }` |
| GET/POST | `/worker/jobs/:id/messages` | Thread of an assigned job |
| PUT | `/worker/bank-details` | `{ accountHolder, iban, bic? }` (encrypted) |
| GET | `/worker/performance` | **Approved.** Commission tier, trust score 0–100, counters (jobs, verified reviews, rating, reliability), next-tier progress (`missing { jobs, reviews, rating }`), lifetime totals and the full tier table |
| GET | `/worker/reviews` | **Approved.** Own reviews incl. hidden flag and dispute state |
| POST | `/worker/reviews/:id/dispute` | **Approved.** `{ message }` – contest a review once; the office resolves it |
| PUT | `/worker/payout-method` | `{ type: "bank"\|"paypal", paypalEmail? }` – how the cleaner wants to be paid (bank needs saved bank details; paypal needs the email). Shown in `/worker/me`, `/worker/earnings` and to the admin |
| GET | `/worker/jobs/open` | Open-job board: confirmed jobs without a cleaner that fit my calendar (no customer identity) |
| POST | `/worker/jobs/:id/accept` | First come, first served (409 if taken or overlapping) → customer email "your cleaner" |
| POST | `/worker/jobs/:id/decline` | Hide an open job for me |
| POST | `/worker/jobs/:id/release` | `{ reason }` – hand an accepted job back (until 24 h before) → re-offered |
| POST | `/worker/jobs/:id/on-the-way` | Day of the job → customer email "cleaner on the way" |
| GET | `/worker/jobs?scope=today\|upcoming\|past` | **Approved workers only** |
| GET | `/worker/jobs/:id` | No prices / customer email exposed |
| POST | `/worker/jobs/:id/start` | Confirmed + scheduled today |
| POST | `/worker/jobs/:id/complete` | `{ note? }` |
| POST | `/worker/jobs/:id/report-issue` | `{ type: damage\|safety\|no-access\|scope-mismatch\|other, message }` |

## Admin (role `admin`)
| Method | Path | Notes |
|---|---|---|
| GET | `/admin/dashboard/stats` | |
| GET | `/admin/bookings` | `status, search, from, to, assigned, workerId, sort=date, page, limit` |
| GET | `/admin/bookings/:id` | Incl. status history |
| PATCH | `/admin/bookings/:id/status` | `{ status, note?, refund? }` – `payment_pending→confirmed` (manual/invoice) \| `cancelled`; `confirmed→in_progress\|cancelled`; `in_progress→completed`. Cancel releases the slot and refunds paid bookings (if `refund`, default true). |
| PATCH | `/admin/bookings/:id/assign` | `{ workerId \| null }` – prevents double-booking |
| PATCH | `/admin/bookings/:id/notes` | `{ adminNotes }` |
| GET/POST | `/admin/bookings/:id/messages` | Thread (office sees full names) |
| PATCH | `/admin/bookings/:id/payout` | `{ status: on_hold\|pending }` – hold/release a cleaner payout |
| GET | `/admin/payouts/open` | Earnings grouped by cleaner: `dueCents` (eligible), `pendingCents`, `onHoldCents`, `processingCents`, `grossCents`, `commissionCents`; `worker.payout { type, target }` = preferred route (paypal target masked); jobs incl. `grossCents`/`commissionCents` |
| POST | `/admin/payouts` | `{ workerId, bookingIds?, includeNotYetDue?, note?, method?: "bank"\|"paypal" }` – settle eligible earnings. Omitted method = cleaner preference. `bank` = admin transferred manually → payout `paid` at once. `paypal` = payout via the PayPal **Payouts API** (sandbox/live): jobs are claimed atomically (pending → processing) under a per-worker lock, then the provider is called; `SUCCESS` → `paid` (+ `providerBatchId`, `providerItemId`), refusal → **502**, payout `failed` + `failureReason`, earnings released for a retry. Slow provider → payout and jobs stay `processing` (duplicate settlement impossible). Negative/zero amounts and cleaners without a PayPal address → 409 (settle as `bank`) |
| POST | `/admin/payouts/:id/refresh` | `{ forceFail? }` – re-check a processing payout against PayPal and finalise it (paid/failed). `forceFail: true` marks a stuck payout failed and releases its earnings |
| GET | `/admin/payouts?worker=` | Payout history |
| GET | `/admin/commission` | Rating-based commission overview: every approved cleaner with tier, effective %, counters, trust score, lifetime gross/earnings/Fiduxa commission; filters `tier, minRating, search, sort` |
| GET | `/admin/commission/workers/:id` | One cleaner in detail incl. the immutable per-booking commission records |
| GET | `/admin/commission/report?from=&to=&format=csv` | Commission totals per cleaner (JSON or CSV export) |
| PATCH | `/admin/workers/:id/commission-override` | `{ commissionPct \| null, reason }` – manual commission override (audited, future bookings only; `null` removes it) |
| PATCH | `/admin/reviews/:id/dispute` | `{ resolution: "approved"\|"rejected", note? }` – resolve a cleaner's review dispute; approved hides the review and recalculates rating + tier |
| GET | `/admin/reviews?worker=` · PATCH `/admin/reviews/:id` | `{ hidden }` – hide abusive reviews |
| PATCH | `/admin/workers/:id/pay-rate` | `{ payRateCents \| null }` (null = default `WORKER_HOURLY_RATE_CENTS`) |
| GET | `/admin/slots?from=&to=` | Published time slots incl. bookings per slot |
| POST | `/admin/slots` | Bulk create `{ from, to, weekdays[1-7], times[{startTime,endTime?}], capacity, note?, updateExisting? }` |
| PATCH | `/admin/slots/:id` | `{ capacity?, active?, endTime?, note? }` (capacity ≥ booked) |
| DELETE | `/admin/slots/:id` | Only without bookings |
| GET | `/admin/customers` · `/admin/customers/:id` | |
| PATCH | `/admin/customers/:id/status` | `{ isActive }` |
| GET | `/admin/workers?status=&search=` | |
| POST | `/admin/workers/invite` | `{ name, email, phone? }` |
| GET | `/admin/workers/pending` | |
| GET/PATCH | `/admin/workers/:id/review` | GET incl. `avatarUrl`, `availability`, `holidays`, `payRateCents`, `customPayRate`, `stats`; PATCH `{ status: approved\|rejected, note? }` |
| PATCH | `/admin/workers/:id/status` | `{ action: suspend\|reactivate, note? }` |
| POST | `/admin/workers/:id/resend-invitation` | |
| GET | `/admin/business-requests` · `/:id` | |
| PATCH | `/admin/business-requests/:id` | `{ status?, adminNotes? }` |
| GET | `/admin/contact-messages` | |
| PATCH | `/admin/contact-messages/:id` | `{ status: new\|in_progress\|closed }` |
| GET | `/admin/payments?status=&bookingId=` | |
| POST | `/admin/payments/:id/refund` | Full refund via Stripe or PayPal |
| GET | `/admin/audit-logs?entityId=&action=` | |

## Prices & availability (admin-managed)
- `GET /admin/settings` · `PUT /admin/settings` with any of these sections (each section complete):
  - `pricing { hourlyRateCents (default 2500 = €25/h), minimumMinutes, maximumMinutes, roundingMinutes 15|30|60, areaM2PerHour, frequencyDiscount { weekly, biweekly, monthly } }`
  - `extras [{ id, minutes, priceCents, active }]`
  - `booking { startStepMinutes, maxBookingDaysAhead, cancellationCutoffHours, teamBufferMinutes }`
  - `payments { cashEnabled, paypalEnabled, stripeEnabled }`
  - `workerPay { hourlyRateCents, payoutDelayDays }`
  Price = hours × hourly rate (+ extra fees) − frequency discount. Recommended hours = area ÷ m²/h × condition + extra minutes, rounded up; the customer can choose more or less within min/max.
- **Availability windows**: `POST /admin/slots { from, to, weekdays, times: [{ startTime, endTime }], capacity, replaceExisting? }`. A window (e.g. 08:00–18:00 = full day) with `capacity` = teams working in parallel. `replaceExisting` swaps all other windows of those days (windows with bookings are deactivated; their bookings still count).
- `GET /bookings/availability?date=&duration=MINUTES` → start times `{ windowId, startTime, endTime, remaining }` every `startStepMinutes` where the whole job fits and fewer than `capacity` jobs overlap that day (incl. `teamBufferMinutes`). `GET /bookings/availability/days?duration=` → days with at least one start time.
- `GET /admin/slots` returns per window `windowMinutes, capacityMinutes, bookedMinutes, utilisationPct` and bookings with `startTime/endTime`.
- Dashboard `nextSevenDays` values are in minutes (team time).

## Price engine, promotions & gift cards
**One function prices everything** (`src/services/quote.service.js`), used by `POST /bookings/quote` and `POST /bookings`:
```
labour (hours × rate) + extra fees                      = subtotal
− recurring (frequency) discount                        = price
− ONE promotional discount (best of: welcome, automatic campaign, entered code)
= total incl. VAT (discounts reduce the taxable amount; VAT shown as contained)
− gift cards (payment method, applied after VAT – Mehrzweck-Gutschein § 3 Abs. 15 UStG)
= payable (online / cash), never < 0
```
| Method | Path | Notes |
|---|---|---|
| POST | `/bookings/quote` | Public, personalised with a Bearer token. `{ …property, promoCode?, giftCardCodes?[], contact? { email, phone, address, postcode } }` → `quote { lines {…, totalCents, vatCents, giftCardCents, payableCents}, promotion, codeResult {ok, reason, superseded}, welcome {eligible, reason}, giftCards[] }` |
| POST | `/bookings` | + `promoCode`, `giftCardCodes`, `expectedPayableCents`. 409 `PRICE_CHANGED` (price differs from what the customer saw), 422 `PROMO_INVALID` / `GIFT_CARD_INVALID` – each with a fresh `quote`. Payable 0 → confirmed at once (`payment.method: gift_card`). Booking stores `pricing` snapshot |
| GET | `/promotions/active` | Live banners (hero / banner / card) with localized texts, theme, image, code, dates |
| POST | `/auth/verify-email` | `{ token }` → confirms the email, sends the welcome-offer email |
| POST | `/auth/resend-verification` | Logged in, rate limited |
| GET | `/gift-cards/config` | Presets, min/max, validity, designs, methods |
| POST | `/gift-cards/check` | `{ code }` → balance (rate limited 20 / 15 min) |
| POST | `/gift-cards` | Customer: `{ amountCents, recipientName, recipientEmail, senderName, message?, design?, deliveryDate?, method? }` → `{ giftCard, checkoutUrl }` |
| GET | `/gift-cards/mine` · `/gift-cards/:id` | Buyer's cards (code only after payment) |
| POST | `/gift-cards/:id/pay` · `/gift-cards/:id/paypal/capture` | Retry payment · capture PayPal (amount verified with PayPal; Stripe via webhook) |
| GET/POST | `/admin/promotions` · GET/PATCH/DELETE `/admin/promotions/:id` · PATCH `/admin/promotions/:id/active` | CRUD, stats, redemptions; delete only when unused |
| GET | `/admin/gift-cards?search=&status=` · `/admin/gift-cards/:id` | List (totals) · detail with ledger + payments |
| POST | `/admin/gift-cards/issue` · `/:id/disable` · `/:id/enable` · `/:id/adjust` · `/:id/resend` | Goodwill card · block · unblock · ± balance with reason (ledger + audit log) · resend email |
| GET | `/admin/analytics?from=&to=` | Conversion, revenue before/after discounts, redemptions, welcome conversions, gift card sales and redemption % |

**Promotion rules**: welcome = 10 % on the first booking, automatic after email verification, once per customer; blocked when another account already used it with the same phone, mailbox (gmail dots/+tags ignored) or address. Redemptions are `reserved` at booking, `applied` when confirmed/paid, `released` when cancelled/expired before the cleaning (offer usable again). Usage limits are counted atomically; per-customer limits run under a customer lock.
**Gift cards**: balance changes are single atomic conditional updates + ledger rows with idempotency keys (reserve → capture on payment; release/refund on cancel or expiry). Valid until 31 Dec of the 3rd year after purchase. Scheduled delivery at 08:00 on the chosen day.

## Cash payment
Customer picks `cash` → booking confirmed. The cleaner sees `job.cash { amountCents, collected }` and must send `cashCollectedCents` with `POST /worker/jobs/:id/complete`. The cash is stored on the booking (+ a Payment record, provider `cash`) and deducted from the cleaner's payout (`workerPayout.cashHeldCents`); payout amounts are net and can be negative (cleaner owes the difference). Admin: `PATCH /admin/bookings/:id/cash { amountCents, collectedBy: worker|office }`.

## Admin accounts
`GET /admin/admins` · `POST /admin/admins { name, email, phone?, locale? }` (emails a 48 h set-password link → `/passwort-zuruecksetzen?token=…&neu=1`) · `PATCH /admin/admins/:id { isActive }` (not yourself, at least one active admin; deactivation logs them out) · `POST /admin/admins/:id/resend-invite`.

## Password reset
`POST /auth/forgot-password { email }` (same answer for unknown emails, link valid 30 min, invited cleaners must use their invitation) → email link `${PUBLIC_SITE_URL or first CLIENT_URL}/passwort-zuruecksetzen?token=…` → `POST /auth/reset-password { token, password }` (single use, logs out all sessions). Works for customers, cleaners and admins.

## Public cleaner profiles
| Method | Path | Notes |
|---|---|---|
| GET | `/cleaners` | Approved, visible cleaners: `CleanerCard[]` (first name, photo, skills, rating, jobs, reliability) |
| GET | `/cleaners/:id` | Profile: bio, areas, languages, pets, supplies, `stats {ratingAvg, ratingCount, ratingDetails, jobsCompleted, jobsHandedBack, reliabilityPct, punctualityPct, repeatCustomers}`, reviews (author "Klara M.") |
| GET | `/cleaners/:id/avatar` | Image (cache-busted with `?v=`) |

Reliability = completed ÷ (completed + handed back). Punctuality = started ≤ 15 min after slot start.

## Cleaner pay & settlements
**Rating-based commission (default pay model).** Each cleaner has a tier – New 25 % → Bronze 22 % → Silver 19 % → Gold 16 % → Platinum 13 % → Diamond 10 % (3-point steps; every rate, incl. manual overrides, is limited to 10–25 % and each higher tier must be cheaper) – that requires completed cleanings AND verified reviews AND a minimum average rating (all thresholds and percentages configurable in Einstellungen → `workerPay.commissionTiers`; `workerPay.payModel: "hourly"` switches back to the legacy hours × rate model). On completion each job gets `workerPayout { amountCents = gross × (100 − commissionPct) / 100, grossCents = customer price (after discounts, incl. VAT, before gift cards), commissionCents = gross − pay, commissionPct, tierKey, basis, dueAt = completedAt + WORKER_PAYOUT_DELAY_DAYS (30, configurable) }` – this record is **immutable**: later tier changes, config changes and overrides only affect future completions. Tier recalculation runs on completion, on every review change (created / hidden / dispute resolved), on override changes and daily as a safety net; tier changes are written to the audit log. The internal **trust score 0–100** (rating 40 · review volume 25 · job volume 20 · reliability 15, log-scaled so a few 5★ reviews cannot max it) ranks cleaners for the admin and never sets the commission. Cancelled bookings never count; refunded completed bookings leave the completed count and their unpaid earnings go on hold.
Job status: `pending` (waiting) → `due` (eligible) → `processing` (payout under way) → `paid`; `on_hold` by the office. **A refund of a completed job's payment automatically puts its unpaid earnings `on_hold`** until the office releases them (`PATCH /admin/bookings/:id/payout`).
Payout records (`AUS-YYYYMM-0001`): `status processing|paid|failed`, `provider bank|paypal`, provider references for reconciliation; a `failed` payout has released its earnings and is safe to retry. Earnings summary for cleaners includes `processingCents`; amounts are net of cash kept (`cashHeldCents`).
**Tips** (`Tip` model, one per booking): 100 % to the cleaner – no commission, no fee deducted (Fiduxa carries the PayPal fee); never Fiduxa revenue (not in finance/analytics revenue or commission; finance shows them as pass-through `tips`). A paid tip gets `payout.status pending` with `dueAt` = the regular payout date of its month and is settled together with the jobs (`Payout.tips`, `tipsCents` listed separately); the earnings summary includes open tips (`tipsOpenCents`). Demo (sandbox) tips never count for payouts or statistics. Admin refund (`POST /admin/payments/:id/refund`) only in full; it takes the tip out of the pending payout (refused while the tip is in a payout under way).
**No real money in development:** PayPal payouts run against the sandbox (or the test mock); `PAYPAL_MODE=live` is required for real transfers, and live Payouts additionally need PayPal's approval on the business account.

## Matching rules (open jobs, emails, accept)
A cleaner only sees/gets a job if: no overlapping job (+30 min travel), not on holiday, `petsOk` when the booking has `pets`, and the job lies within their weekly hours (if set). Admin assignment checks holiday and pets only.

## Booking status flow
`payment_pending` (slot held 35 min) → *Stripe webhook* → `confirmed` → `in_progress` → `completed`
Side exits: `cancelled` (slot released, paid → refunded), `expired` (hold ran out unpaid; a late payment re-takes the slot or is refunded automatically).
Payment status: `unpaid → pending → paid` (or `failed`), cancellation of paid bookings → `refunded` (or `refund_pending` if the automatic refund failed).
Legacy statuses from the earlier quotation flow (`pending_quotation`, `quotation_sent`, `accepted`, `rejected`) remain valid for old records.

## Job dispatch (open-job board)
When a booking becomes `confirmed` (payment or manual), every approved cleaner who is free at that time (no overlapping job incl. 30 min travel buffer) gets an email and sees it under `/worker/jobs/open`. The first to accept is assigned; the customer is emailed the cleaner's first name. Cleaners can decline, or hand an accepted job back until 24 h before (it is offered again). The admin can still assign/unassign manually (assigning emails the cleaner; unassigning re-offers the job). If nobody accepts by 48 h before the start, the admin gets one alert email.
Cleaner day flow: `on-the-way` → `start` (in_progress) → `complete { note, checklistDone[] }`.

## Languages
Customer emails are sent in `de`, `en` or `pl`: booking `locale`, user `preferredLanguage` (register `locale`, `PATCH /users/me { preferredLanguage }`), worker invite `locale`, business request `locale`. API messages are English; the frontend translates them.

## Not built yet
Referrals and B2B quotation PDFs. (Invoices, gift cards, coupons, recurring plans and background jobs exist – see the appendix.)

## Appendix: route inventory
Generated from the Express router stack (`tests/helpers/route-inventory.mjs`) – 262 routes:
39 public, 1 optional auth, 52 any logged-in user (ownership checked in the handler), 170 role-guarded
(114 admin, 51 cleaner, 5 customer). Paths are relative to `/api/v1` unless marked "(root)".
"any logged-in" routes under `/customer`, `/bookings` and `/payments` only ever return the caller's own records.
| Method | Path | Auth | Extra guard · own rate limit |
|---|---|---|---|
| GET | `(root) /health` | public |  |
| GET | `(root) /ready` | public |  |
| GET | `/ready` | public |  |
| POST | `/payments/webhook` | public |  |
| POST | `/payments/paypal/webhook` | public |  |
| GET | `/services` | public |  |
| GET | `/services/:serviceId` | public |  |
| GET | `/extras` | public |  |
| GET | `/pricing` | public |  |
| POST | `/service-area/check` | public |  |
| GET | `/promotions/active` | public |  |
| GET | `/cleaners` | public |  |
| GET | `/home/trust` | public |  |
| GET | `/cleaners/:id` | public |  |
| GET | `/cleaners/:id/avatar` | public |  |
| POST | `/jobs/applications` | public | 5 / h |
| POST | `/business-requests` | public | 10 / h |
| POST | `/contact` | public | 10 / h |
| POST | `/auth/register` | public | 10 / h |
| POST | `/auth/login` | public | 20 / 15 min |
| POST | `/auth/logout` | public |  |
| GET | `/auth/session` | public |  |
| POST | `/auth/forgot-password` | public | 5 / h |
| POST | `/auth/reset-password` | public | 10 / h |
| GET | `/auth/me` | any logged-in |  |
| POST | `/auth/verify-email` | public | 20 / h |
| POST | `/auth/resend-verification` | any logged-in | 5 / h |
| POST | `/auth/2fa/verify` | public | 20 / 15 min |
| GET | `/auth/providers` | public |  |
| GET | `/auth/oauth/:provider/start` | public | 60 / 15 min |
| POST | `/auth/oauth/apple/callback` | public | 60 / 15 min |
| GET | `/auth/oauth/:provider/callback` | public | 60 / 15 min |
| GET | `/users/me` | any logged-in |  |
| GET | `/users/me/welcome-code` | any logged-in |  |
| PATCH | `/users/me` | any logged-in |  |
| PATCH | `/users/me/password` | any logged-in |  |
| GET | `/users/me/2fa` | any logged-in |  |
| POST | `/users/me/2fa/setup` | any logged-in |  |
| POST | `/users/me/2fa/enable` | any logged-in |  |
| POST | `/users/me/2fa/disable` | any logged-in |  |
| GET | `/users/me/household` | any logged-in |  |
| PUT | `/users/me/household` | any logged-in |  |
| GET | `/users/me/address` | any logged-in |  |
| PUT | `/users/me/address` | any logged-in |  |
| GET | `/users/me/complete-profile` | any logged-in |  |
| POST | `/users/me/complete-profile` | any logged-in |  |
| GET | `/users/me/export` | any logged-in |  |
| GET | `/users/me/deletion-check` | any logged-in |  |
| DELETE | `/users/me` | any logged-in |  |
| POST | `/bookings/estimate` | public |  |
| POST | `/bookings/quote` | optional | 200 / 15 min |
| GET | `/bookings/availability` | public |  |
| GET | `/bookings/availability/days` | public |  |
| GET | `/bookings/cleaner-code/:code` | public | 60 / 15 min |
| POST | `/bookings` | any logged-in | complete profile |
| GET | `/bookings/my-bookings` | any logged-in |  |
| GET | `/addresses/suggest` | public | 900 / 15 min |
| GET | `/customer/bookings/feedback/pending` | any logged-in |  |
| GET | `/customer/bookings/:id` | any logged-in |  |
| POST | `/customer/bookings/:id/feedback/dismiss` | any logged-in |  |
| GET | `/customer/bookings/:id/cancel-preview` | any logged-in |  |
| POST | `/customer/bookings/:id/cancel` | any logged-in |  |
| GET | `/customer/bookings/:id/alternatives` | any logged-in |  |
| POST | `/customer/bookings/:id/alternatives` | any logged-in |  |
| POST | `/customer/bookings/:id/adjustments/:adjId` | any logged-in |  |
| POST | `/customer/bookings/:id/adjustments/:adjId/pay` | any logged-in | complete profile |
| POST | `/customer/bookings/:id/extensions` | any logged-in |  |
| POST | `/customer/bookings/:id/extensions/:adjId/withdraw` | any logged-in |  |
| PATCH | `/customer/bookings/:id` | any logged-in |  |
| GET | `/customer/bookings/:id/messages` | any logged-in |  |
| POST | `/customer/bookings/:id/messages` | any logged-in |  |
| POST | `/customer/bookings/:id/review` | any logged-in |  |
| POST | `/customer/bookings/:id/tip` | any logged-in | complete profile |
| POST | `/customer/bookings/:id/tip/capture` | any logged-in |  |
| GET | `/customer/bookings/:id/complaints` | any logged-in | POST 20 / h |
| POST | `/customer/bookings/:id/complaints` | any logged-in | POST 20 / h |
| GET | `/customer/bookings/:id/invoice` | any logged-in |  |
| GET | `/customer/invoices` | any logged-in |  |
| GET | `/customer/tax-statement/summary` | any logged-in |  |
| GET | `/customer/tax-statement` | any logged-in |  |
| GET | `/customer/series` | any logged-in |  |
| GET | `/customer/series/:id` | any logged-in |  |
| PATCH | `/customer/series/:id` | any logged-in |  |
| POST | `/customer/series/:id/skip` | any logged-in |  |
| GET | `/payments/config` | public |  |
| GET | `/payments/booking/:bookingId` | any logged-in |  |
| POST | `/payments/checkout` | any logged-in | complete profile |
| POST | `/payments/paypal/capture` | any logged-in | complete profile |
| POST | `/payments/paypal/simulate-approval` | any logged-in |  |
| GET | `/gift-cards/config` | public |  |
| POST | `/gift-cards/check` | public | 20 / 15 min |
| GET | `/gift-cards/mine` | consumer |  |
| POST | `/gift-cards` | consumer | complete profile |
| GET | `/gift-cards/:id` | consumer |  |
| POST | `/gift-cards/:id/pay` | consumer | complete profile |
| POST | `/gift-cards/:id/paypal/capture` | consumer | complete profile |
| GET | `/admin/dashboard/stats` | admin |  |
| GET | `/admin/dashboard/overview` | admin |  |
| GET | `/admin/workers` | admin |  |
| POST | `/admin/workers/invite` | admin |  |
| GET | `/admin/workers/pending` | admin |  |
| GET | `/admin/workers/:id/review` | admin |  |
| PATCH | `/admin/workers/:id/review` | admin |  |
| PATCH | `/admin/workers/:id/status` | admin |  |
| POST | `/admin/workers/:id/resend-invitation` | admin |  |
| PATCH | `/admin/workers/:id/pay-rate` | admin |  |
| GET | `/admin/bookings` | admin |  |
| GET | `/admin/bookings/stuck` | admin |  |
| GET | `/admin/bookings/:id` | admin |  |
| PATCH | `/admin/bookings/:id/details` | admin |  |
| PATCH | `/admin/bookings/:id/status` | admin |  |
| PATCH | `/admin/bookings/:id/not-happened` | admin |  |
| PATCH | `/admin/bookings/:id/assign` | admin |  |
| GET | `/admin/dispatch` | admin |  |
| GET | `/admin/dispatch/bookings/:id` | admin |  |
| POST | `/admin/dispatch/bookings/:id/assign` | admin |  |
| POST | `/admin/dispatch/bookings/:id/auto` | admin |  |
| POST | `/admin/dispatch/bookings/:id/unassign` | admin |  |
| POST | `/admin/dispatch/bookings/:id/offer/withdraw` | admin |  |
| PATCH | `/admin/bookings/:id/notes` | admin |  |
| PATCH | `/admin/bookings/:id/payout` | admin |  |
| PATCH | `/admin/bookings/:id/cash` | admin |  |
| GET | `/admin/settings` | admin |  |
| PUT | `/admin/settings` | admin |  |
| GET | `/admin/home-reviews` | admin |  |
| PUT | `/admin/home-reviews` | admin |  |
| GET | `/admin/payment-mode` | admin |  |
| PUT | `/admin/payment-mode` | admin |  |
| GET | `/admin/promotions` | admin |  |
| POST | `/admin/promotions` | admin |  |
| GET | `/admin/promotions/:id` | admin |  |
| PATCH | `/admin/promotions/:id` | admin |  |
| PATCH | `/admin/promotions/:id/active` | admin |  |
| DELETE | `/admin/promotions/:id` | admin |  |
| GET | `/admin/gift-cards` | admin |  |
| POST | `/admin/gift-cards/issue` | admin |  |
| GET | `/admin/gift-cards/:id` | admin |  |
| POST | `/admin/gift-cards/:id/disable` | admin |  |
| POST | `/admin/gift-cards/:id/enable` | admin |  |
| POST | `/admin/gift-cards/:id/adjust` | admin |  |
| POST | `/admin/gift-cards/:id/resend` | admin |  |
| GET | `/admin/analytics` | admin |  |
| GET | `/admin/admins` | admin |  |
| POST | `/admin/admins` | admin |  |
| PATCH | `/admin/admins/:id` | admin |  |
| POST | `/admin/admins/:id/resend-invite` | admin |  |
| GET | `/admin/bookings/:id/messages` | admin |  |
| POST | `/admin/bookings/:id/messages` | admin |  |
| GET | `/admin/payouts/open` | admin |  |
| GET | `/admin/payouts` | admin |  |
| POST | `/admin/payouts` | admin |  |
| POST | `/admin/payouts/:id/refresh` | admin |  |
| GET | `/admin/reviews` | admin |  |
| GET | `/admin/feedback` | admin |  |
| GET | `/admin/feedback/export.csv` | admin |  |
| GET | `/admin/complaints` | admin |  |
| GET | `/admin/complaints/:id` | admin |  |
| GET | `/admin/complaints/:id/photos/:photoId` | admin |  |
| POST | `/admin/complaints/:id/review` | admin |  |
| POST | `/admin/complaints/:id/notes` | admin |  |
| POST | `/admin/complaints/:id/actions` | admin |  |
| POST | `/admin/complaints/:id/resolve` | admin |  |
| POST | `/admin/complaints/:id/reject` | admin |  |
| PATCH | `/admin/reviews/:id` | admin |  |
| PATCH | `/admin/reviews/:id/dispute` | admin |  |
| GET | `/admin/commission` | admin |  |
| GET | `/admin/finance` | admin |  |
| GET | `/admin/applications` | admin |  |
| GET | `/admin/applications/:id` | admin |  |
| GET | `/admin/applications/:id/cv` | admin |  |
| PATCH | `/admin/applications/:id` | admin |  |
| POST | `/admin/applications/:id/invite` | admin |  |
| GET | `/admin/commission/report` | admin |  |
| GET | `/admin/commission/workers/:id` | admin |  |
| PATCH | `/admin/workers/:id/commission-override` | admin |  |
| GET | `/admin/slots` | admin |  |
| POST | `/admin/slots` | admin |  |
| PATCH | `/admin/slots/:id` | admin |  |
| DELETE | `/admin/slots/:id` | admin |  |
| GET | `/admin/customers` | admin |  |
| GET | `/admin/customers/:id` | admin |  |
| PATCH | `/admin/customers/:id/status` | admin |  |
| GET | `/admin/business-requests` | admin |  |
| GET | `/admin/business-requests/:id` | admin |  |
| PATCH | `/admin/business-requests/:id` | admin |  |
| GET | `/admin/contact-messages` | admin |  |
| PATCH | `/admin/contact-messages/:id` | admin |  |
| GET | `/admin/payments` | admin |  |
| POST | `/admin/payments/:id/refund` | admin |  |
| GET | `/admin/audit-logs` | admin |  |
| GET | `/admin/emails` | admin |  |
| GET | `/admin/emails/:id` | admin |  |
| POST | `/admin/emails/:id/resend` | admin |  |
| GET | `/admin/series` | admin |  |
| PATCH | `/admin/series/:id` | admin |  |
| GET | `/admin/bookings/:id/invoice` | admin |  |
| POST | `/admin/bookings` | admin |  |
| GET | `/admin/customer-search` | admin |  |
| POST | `/admin/customers` | admin |  |
| DELETE | `/admin/customers/:id` | admin |  |
| POST | `/admin/bookings/:id/duration-adjustment` | admin |  |
| PATCH | `/admin/bookings/:id/adjustments/:adjId` | admin |  |
| GET | `/admin/bookings/:id/cancel-preview` | admin |  |
| GET | `/admin/cash-debt` | admin |  |
| GET | `/admin/documents/queue` | admin |  |
| GET | `/admin/workers/:id/documents/:docId` | admin |  |
| PATCH | `/admin/workers/:id/documents/:docId` | admin |  |
| GET | `/admin/workers/:id/reliability` | admin |  |
| POST | `/admin/workers/:id/unpause` | admin |  |
| POST | `/admin/bookings/:id/no-show` | admin |  |
| GET | `/worker/jobs` | worker (approved) |  |
| GET | `/worker/jobs/open` | worker (approved) |  |
| GET | `/worker/jobs/offers` | worker (approved) |  |
| GET | `/worker/jobs/feedback/pending` | worker (approved) |  |
| GET | `/worker/jobs/complaints` | worker (approved) |  |
| GET | `/worker/jobs/:id` | worker (approved) |  |
| POST | `/worker/jobs/:id/accept` | worker (approved) |  |
| POST | `/worker/jobs/:id/decline` | worker (approved) |  |
| POST | `/worker/jobs/:id/offer/accept` | worker (approved) |  |
| POST | `/worker/jobs/:id/offer/decline` | worker (approved) |  |
| POST | `/worker/jobs/:id/release` | worker (approved) |  |
| POST | `/worker/jobs/:id/emergency` | worker (approved) |  |
| POST | `/worker/jobs/:id/on-the-way` | worker (approved) |  |
| POST | `/worker/jobs/:id/start` | worker (approved) |  |
| POST | `/worker/jobs/:id/complete` | worker (approved) |  |
| POST | `/worker/jobs/:id/confirm-late` | worker (approved) |  |
| POST | `/worker/jobs/:id/not-happened` | worker (approved) |  |
| POST | `/worker/jobs/:id/report-issue` | worker (approved) |  |
| POST | `/worker/jobs/:id/extra-time` | worker (approved) |  |
| POST | `/worker/jobs/:id/extra-time/:reqId` | worker (approved) |  |
| POST | `/worker/jobs/:id/feedback` | worker (approved) |  |
| POST | `/worker/jobs/:id/feedback/dismiss` | worker (approved) |  |
| POST | `/worker/jobs/:id/customer-rating` | worker (approved) |  |
| GET | `/worker/jobs/:id/messages` | worker (approved) |  |
| POST | `/worker/jobs/:id/messages` | worker (approved) |  |
| POST | `/worker/accept-invitation` | public | 10 / h |
| GET | `/worker/me` | worker |  |
| PUT | `/worker/profile` | worker |  |
| PUT | `/worker/bank-details` | worker |  |
| PUT | `/worker/payout-method` | worker |  |
| PUT | `/worker/avatar` | worker |  |
| DELETE | `/worker/avatar` | worker |  |
| GET | `/worker/availability` | worker |  |
| PUT | `/worker/availability` | worker |  |
| PUT | `/worker/matching-profile` | worker |  |
| POST | `/worker/holidays` | worker |  |
| DELETE | `/worker/holidays/:holidayId` | worker |  |
| GET | `/worker/documents` | worker |  |
| POST | `/worker/documents` | worker |  |
| DELETE | `/worker/documents/:id` | worker |  |
| PUT | `/worker/documents/eligibility` | worker |  |
| GET | `/worker/documents/:id/file` | worker |  |
| GET | `/worker/reliability` | worker |  |
| GET | `/worker/calendar` | worker (approved) |  |
| GET | `/worker/earnings` | worker (approved) |  |
| GET | `/worker/tips` | worker (approved) |  |
| GET | `/worker/performance` | worker (approved) |  |
| GET | `/worker/reviews` | worker (approved) |  |
| POST | `/worker/reviews/:id/dispute` | worker (approved) |  |
| GET | `/worker/discount-codes` | worker (approved) |  |
| POST | `/worker/discount-codes` | worker (approved) |  |
| PATCH | `/worker/discount-codes/:id` | worker (approved) |  |
