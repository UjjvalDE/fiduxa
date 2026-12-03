// Shared API types – mirror server/src models & responses (see server/API.md).

export type Role = 'consumer' | 'worker' | 'admin';

export type WorkerStatus =
  | 'not_applicable'
  | 'invited'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'suspended';

export type Locale = 'de' | 'en' | 'pl';

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  /** Customers confirm their email (unlocks the welcome discount) */
  emailVerified?: boolean;
  preferredLanguage?: Locale;
  workerStatus?: WorkerStatus;
  createdAt?: string;
  /** Social sign-up without phone/address/AGB consent yet (→ /konto/profil-vervollstaendigen) */
  profileIncomplete?: boolean;
}

export type ServiceId = 'home-cleaning' | 'deep-cleaning' | 'end-of-tenancy' | 'business-cleaning';
export type Condition = 'basic' | 'normal' | 'moderate' | 'heavy';
export type Frequency = 'one-time' | 'weekly' | 'biweekly' | 'monthly';
/** Admin setting "Buchungsarten": which frequencies new bookings may use */
export type BookingTypes = 'both' | 'one-time' | 'recurring';
/** Slot start time "HH:MM" (legacy bookings: "morning" | "afternoon") */
export type SlotId = string;

export interface Service {
  id: ServiceId;
  slug: string;
  name: string;
  nameEn: string;
  bookingMode: 'request' | 'business-request';
  /** Duration multiplier per m² (deep cleaning 1.4, end-of-tenancy 1.6) */
  timeFactor?: number;
  frequencies: Frequency[];
  included: string[];
  excluded: string[];
}

export interface Extra {
  id: string;
  label: string;
  labelEn: string;
  description: string;
  minutes: number;
  priceCents: number;
  icon: string; // Lucide icon name (kebab-case)
}

export interface PublicPricing {
  currency: 'EUR';
  hourlyRateCents: number;
  minimumMinutes: number;
  maximumMinutes: number;
  durationStepMinutes: number;
  minimumChargeCents: number;
  areaM2PerHour: number;
  bathroomMinutes?: number;
  conditionFactor: Record<Condition, number>;
  frequencyDiscount: Record<Frequency, number>;
  pricesIncludeVat: boolean;
  /** Minutes a slot stays reserved while the customer pays */
  holdMinutes: number;
  cancellationCutoffHours: number;
  maxBookingDaysAhead: number;
  /** Start times are offered every N minutes inside the availability windows */
  startStepMinutes?: number;
  /** Admin setting "Buchungsarten" (missing on older servers = both) */
  bookingTypes?: BookingTypes;
  /** Frequencies new bookings may use (the server refuses others: 422 FREQUENCY_NOT_OFFERED) */
  offeredFrequencies?: Frequency[];
  /** Customers may pay the cleaner in cash after the job */
  cashEnabled?: boolean;
  /** Mollie mode: live = real money (live key), sandbox = Mollie test mode (test key) */
  paymentMode?: PaymentMode;
  /** true only in production when payments are switched to demo (Mollie test mode) */
  paymentDemo?: boolean;
}

/** live = Mollie live key (real money) · sandbox = Mollie test mode (no real money) */
export type PaymentMode = 'live' | 'sandbox';

export interface Estimate {
  /** Booked duration (customer choice, or the recommendation by default) */
  durationMinutes: number;
  /** Server recommendation from area, condition and extras */
  recommendedMinutes: number;
  minimumMinutes: number;
  maximumMinutes: number;
  durationStepMinutes: number;
  belowRecommendation: boolean;
  hourlyRateCents: number;
  labourCents: number;
  extraFeesCents: number;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  currency: 'EUR';
  pricesIncludeVat: boolean;
  conditionFactor: number;
  extras: { id: string; label: string; minutes: number; priceCents: number }[];
  calculatedAt: string;
  disclaimer: string;
}

/** Public availability slot (GET /bookings/availability?date=) */
/** A start time that fits the job's total duration (GET /bookings/availability?date=&duration=) */
export interface Slot {
  /** Availability window id – send as `slotId` together with `startTime` */
  id: string;
  windowId?: string;
  startTime: string; // "08:00"
  endTime: string; // start + duration, e.g. "11:30"
  available: boolean;
  remaining: number;
}

/** GET /bookings/availability/days */
export interface AvailableDay {
  date: string; // YYYY-MM-DD
  freeSlots: number;
}

/** Admin view of a slot (GET /admin/slots) */
export interface AdminSlot {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  capacity: number;
  booked: number;
  /** Team-minutes still free (windows) or free places (legacy fixed slots) */
  remaining: number;
  /** Window length in minutes (null = legacy fixed start) */
  windowMinutes?: number | null;
  capacityMinutes?: number | null;
  bookedMinutes?: number;
  utilisationPct?: number | null;
  active: boolean;
  note: string;
  bookings: {
    id: string;
    reference: string;
    status: BookingStatus;
    customerName: string;
    workerName: string | null;
    startTime?: string;
    endTime?: string;
    durationMinutes?: number | null;
  }[];
}

/** Admin → Einstellungen (GET/PUT /admin/settings) */
export interface PlatformSettings {
  pricing: {
    hourlyRateCents: number;
    minimumMinutes: number;
    maximumMinutes: number;
    roundingMinutes: 15 | 30 | 60;
    areaM2PerHour: number;
    /** 0.19 = 19 % (0 for Kleinunternehmer) */
    vatRate?: number;
    frequencyDiscount: { weekly: number; biweekly: number; monthly: number };
    /** Time multiplier per home condition; "normal" is the fixed ×1 reference */
    conditionFactor: { basic: number; normal: number; moderate: number; heavy: number };
  };
  extras: {
    id: string;
    label: string;
    labelEn: string;
    minutes: number;
    priceCents: number;
    active: boolean;
    defaultMinutes?: number;
  }[];
  booking: {
    startStepMinutes: 15 | 30 | 60;
    maxBookingDaysAhead: number;
    cancellationCutoffHours: number;
    teamBufferMinutes: number;
    travelBufferMinutes?: number;
    /** Which bookings customers may start: both (default) / one-time only / recurring only */
    bookingTypes?: BookingTypes;
  };
  payments: {
    cashEnabled: boolean;
    mollieEnabled?: boolean;
    mollieConfigured?: boolean;
    /** legacy flags (older servers) */
    paypalEnabled?: boolean;
    stripeEnabled?: boolean;
    paypalConfigured?: boolean;
    stripeConfigured?: boolean;
  };
  workerPay: {
    hourlyRateCents: number;
    payoutDelayDays: number;
    payModel: 'commission' | 'hourly';
    commissionTiers: CommissionTiersConfig;
  };
  finance?: FinanceAssumptions;
  giftCards?: {
    enabled: boolean;
    presetAmountsCents: number[];
    minCustomCents: number;
    maxCustomCents: number;
    validityYears: number;
    maxPerBooking: number;
  };
}

/** GET /admin/admins */
export interface AdminAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  isActive: boolean;
  preferredLanguage: Locale;
  invitationPending: boolean;
  isMe: boolean;
  createdAt: string;
}

/** Cash to collect for a cash booking (worker job views) */
export interface JobCash {
  amountCents: number;
  collectedCents: number | null;
  collected: boolean;
}

export type BookingStatus =
  | 'payment_pending'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'expired'
  // legacy (earlier quotation flow)
  | 'pending_quotation'
  | 'quotation_sent'
  | 'accepted'
  | 'rejected';

export interface Quotation {
  amountCents: number;
  currency: 'EUR';
  message?: string;
  validUntil: string;
  sentAt: string;
  sentBy?: string | { _id: string; name: string };
  emailStatus?: 'not_sent' | 'sent' | 'failed';
  respondedAt?: string;
}

export type BookingPaymentStatus = 'unpaid' | 'pending' | 'paid' | 'failed' | 'refund_pending' | 'refunded';

export interface BookingPayment {
  status: BookingPaymentStatus;
  amountCents?: number;
  currency?: 'EUR';
  paidAt?: string;
  refundedAt?: string;
  checkoutSessionId?: string | null;
  /** stripe / paypal only on legacy records */
  method?: 'mollie' | 'stripe' | 'paypal' | 'cash' | 'invoice' | 'gift_card';
  /** Mode the payment was made in (sandbox = test mode, no real money) */
  mode?: PaymentMode | null;
  cashCollectedCents?: number;
  cashCollectedAt?: string;
}

export interface PaymentSummary {
  bookingId: string;
  reference: string;
  bookingStatus: BookingStatus;
  amountCents: number | null;
  currency: 'EUR';
  payment: BookingPayment;
  holdExpiresAt: string | null;
  onlinePaymentAvailable: boolean;
  /** Online methods the customer can choose */
  methods?: PaymentMethod[];
}

export interface AdminPayment {
  _id: string;
  booking: { _id: string; reference: string; status: BookingStatus; preferredDate: string } | null;
  customer: { _id: string; name: string; email: string } | null;
  /** stripe / paypal only on legacy records */
  provider: 'mollie' | 'stripe' | 'paypal' | 'cash';
  checkoutSessionId: string;
  paymentIntentId: string | null;
  amountCents: number;
  currency: 'EUR';
  status: 'created' | 'processing' | 'paid' | 'failed' | 'expired' | 'refunded';
  paidAt?: string;
  refundedAt?: string;
  failureReason?: string;
  createdAt: string;
}

export interface PersonRef {
  _id: string;
  name: string;
  email?: string;
  phone?: string;
}

export interface StatusHistoryEntry {
  status: string;
  changedAt: string;
  changedBy?: string | { _id: string; name: string; role: Role };
  note?: string;
}

export interface Booking {
  /** Invoice issued once paid; demo payments get "TEST-YYYY-NNNNNN" numbers */
  invoice?: { number?: string; issuedAt?: string };
  /** Automatic assignment (round 3) – customer-visible part (+ the pending offer for admins) */
  assignment?: {
    state?: 'assigned' | 'offered' | 'needs_attention' | null;
    reason?: string;
    customerChoice?: 'wait' | 'rescheduled' | 'cancelled' | null;
    alternatives?: BookingAlternative[];
    /** Admin only: direct assignment waiting for the cleaner's confirmation */
    offer?: { worker?: PersonRef | string | null; offeredAt?: string; expiresAt?: string; source?: string; byRole?: string };
  };
  _id: string;
  /** my-bookings: date is past, cleaner has not confirmed the job yet */
  awaitingConfirmation?: boolean;
  reference: string;
  customer: string | PersonRef;
  serviceId: ServiceId;
  areaM2: number;
  bathrooms?: number;
  condition: Condition;
  frequency: Frequency;
  extras: string[];
  customerDetails: {
    name: string;
    email?: string;
    phone: string;
    postcode: string;
    address: string;
    accessNotes?: string;
    /** true = found in the official Berlin address register, false = not found (check), null = not checked */
    addressVerified?: boolean | null;
    district?: string;
  };
  preferredDate: string; // ISO, UTC midnight of the calendar day
  slot: SlotId;
  slotEnd?: string;
  availabilitySlot?: string | null;
  /** Reservation expiry while payment is pending */
  holdExpiresAt?: string | null;
  locale?: Locale;
  notes?: string;
  /** Pets in the home */
  pets?: boolean;
  estimate: Estimate;
  status: BookingStatus;
  statusHistory?: StatusHistoryEntry[];
  emailStatus?: 'not_sent' | 'sent' | 'failed';
  quotation?: Quotation;
  quotationHistory?: (Quotation & { version: number })[];
  assignedWorker?: PersonRef | null;
  assignedAt?: string;
  job?: {
    onTheWayAt?: string;
    startedAt?: string;
    completedAt?: string;
    workerNote?: string;
    issueReported?: string;
    /** Checklist task keys ticked by the cleaner on completion */
    checklistDone?: string[];
  };
  /** Open-job marketplace info (admin view; hidden from customers) */
  jobOffer?: {
    notifiedAt?: string;
    declinedBy?: (string | { _id: string; name: string })[];
    releasedBy?: (string | { _id: string; name: string })[];
    unassignedAlertSentAt?: string;
  };
  cancellation?: { cancelledAt?: string; reason?: string };
  payment?: BookingPayment;
  consents?: { earlyStartRequestedAt?: string };
  adminNotes?: string;
  /** Final price snapshot (promotion, VAT, gift cards, payable) – newer bookings only */
  pricing?: BookingPricing;
  /** Cleaner pay for this job (admin/worker views) */
  workerPayout?: {
    amountCents: number;
    rateCents: number;
    minutes: number;
    grossCents?: number;
    commissionCents?: number;
    /** immutable snapshot of how the pay was calculated at completion */
    basis?: 'commission' | 'hourly';
    commissionPct?: number;
    tierKey?: CommissionTierKey;
    earnedAt: string;
    dueAt: string;
    status: 'pending' | 'on_hold' | 'processing' | 'paid';
    paidAt?: string;
    /** Cash the cleaner kept from the customer (deducted from the pay) */
    cashHeldCents?: number;
  };
  createdAt: string;
  updatedAt: string;
}

/** An open job offered to cleaners (GET /worker/jobs/open) – no customer identity before accepting */
export interface OpenJob {
  _id: string;
  reference: string;
  serviceId: ServiceId;
  areaM2: number;
  condition: Condition;
  frequency: Frequency;
  extras: string[];
  estimate: { durationMinutes: number; extras: Estimate['extras'] };
  postcode: string;
  preferredDate: string;
  slot: string;
  slotEnd?: string;
  pets?: boolean;
  /** Customer pays the cleaner in cash */
  cash?: boolean;
  /** What YOU earn for this job (current tier % or hourly rate) */
  pay?: JobPayPreview | null;
  /** Job is offered to you first (exclusive = reserved for you) until `until` */
  priority?: { until: string; exclusive: boolean } | null;
}

export interface JobPayPreview {
  amountCents: number;
  basis: 'commission' | 'hourly';
  commissionPct?: number;
  /** true once the amount is the immutable completion record */
  final?: boolean;
}

/** Booking as seen by a worker (no prices, no customer email) */
export type WorkerJob = Pick<
  Booking,
  '_id' | 'reference' | 'serviceId' | 'areaM2' | 'condition' | 'extras' | 'notes' | 'preferredDate' | 'slot' | 'status' | 'job' | 'pets' | 'workerPayout'
> & {
  estimate: { durationMinutes: number; extras: Estimate['extras'] };
  customerDetails: { name: string; phone: string; address: string; postcode: string; accessNotes?: string };
  /** Only for cash bookings */
  cash?: JobCash | null;
  /** Cleaner pay: final record after completion, preview before */
  pay?: JobPayPreview | null;
  /** In progress: "complete" unlocks at this time (end of the shift); null = now */
  finishFrom?: string | null;
  frequency?: Frequency;
  /** Recurring plan (job detail only) */
  recurring?: WorkerRecurring | null;
};

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface BankSummary {
  accountHolder: string;
  iban: string;
  status?: 'saved' | 'missing';
}

export interface WorkerProfile {
  address: string;
  serviceAreas: string[];
  experienceYears: number;
  bio?: string;
  languages?: string[];
  specialties?: string[];
  petsOk?: boolean;
  bringsSupplies?: boolean;
  publicVisible?: boolean;
}

export interface AdminWorker {
  id: string;
  name: string;
  email: string;
  phone: string;
  isActive?: boolean;
  emailVerified: boolean;
  workerStatus: WorkerStatus;
  workerProfile: WorkerProfile;
  bankDetails: BankSummary;
  workerReview?: { reviewedAt: string | null; reviewedBy: string | null; note: string };
  createdAt?: string;
  submittedAt?: string;
}

export interface WeeklyWindow {
  /** 1 = Monday … 7 = Sunday */
  weekday: number;
  start: string;
  end: string;
}

export interface Holiday {
  id: string;
  from: string; // YYYY-MM-DD
  to: string;
  note: string;
}

export interface WorkerStats {
  ratingAvg: number | null;
  ratingCount: number;
  ratingDetails: { punctuality: number | null; quality: number | null; friendliness: number | null } | null;
  jobsCompleted: number;
  /** Cancelled by the cleaner: handed back, emergency, no-show */
  jobsHandedBack: number;
  /** Jobs with an upheld (resolved) complaint */
  complaintsUpheld?: number;
  /** Jobs without a cancellation by the cleaner and without an upheld complaint */
  reliabilityPct: number | null;
  repeatCustomers: number;
}

export interface EarningsSummary {
  thisMonthCents: number;
  /** Cash kept from customers (already deducted from pending/due/paid, which are net) */
  cashHeldCents?: number;
  pendingCents: number;
  dueCents: number;
  onHoldCents: number;
  /** currently being sent via the payout provider */
  processingCents?: number;
  paidCents: number;
  totalCents: number;
  nextDueAt: string | null;
  /** earnings of a month are paid on this day of the next month */
  payoutDayOfMonth: number;
  rateCents?: number;
  defaultRateCents?: number;
  /** Tips contained in the open amounts (pending + due + processing) */
  tipsOpenCents?: number;
}

export interface WorkerOverview {
  worker: {
    id: string;
    name: string;
    email: string;
    phone: string;
    workerStatus: WorkerStatus;
    workerProfile: WorkerProfile;
    avatarUrl: string | null;
    availability: WeeklyWindow[];
    holidays: Holiday[];
    payRateCents: number;
    bankDetails: BankSummary;
    payoutMethod: PayoutMethod;
    reviewNote: string;
    memberSince: string;
  };
  /** documentsVerified: every required verification document checked by the office */
  checklist: { emailVerified: boolean; profileComplete: boolean; bankDetailsComplete: boolean; documentsVerified: boolean };
  canAccessJobs: boolean;
  stats: WorkerStats | null;
  earnings: EarningsSummary | null;
  upcomingCount: number;
  options: { specialties: string[]; languages: string[] };
}

/** pending = waiting period · due = ready for transfer · on_hold · paid */
/** pending = waiting · due = eligible · on_hold · processing = payout under way · paid */
export type PayoutStatus = 'pending' | 'due' | 'on_hold' | 'processing' | 'paid';

/** How a cleaner wants to be paid out (bank transfer only; 'paypal' only on legacy records) */
export interface PayoutMethod {
  type: 'bank' | 'paypal';
  /** legacy */
  paypalEmail?: string;
}

export interface EarningJob {
  cashHeldCents?: number;
  /** amountCents − cashHeldCents (can be negative) */
  netCents?: number;
  _id: string;
  reference: string;
  serviceId: ServiceId;
  date: string;
  slot: string;
  slotEnd?: string;
  amountCents: number;
  minutes: number;
  rateCents: number;
  /** How the pay was calculated (snapshot at completion) */
  basis?: 'commission' | 'hourly' | 'cancellation';
  grossCents?: number | null;
  commissionPct?: number | null;
  commissionCents?: number | null;
  earnedAt: string;
  dueAt: string;
  paidAt: string | null;
  status: PayoutStatus;
}

/** Current pay model of the cleaner (same formula as the payout records) */
export interface WorkerPayModel {
  basis: 'commission' | 'hourly';
  commissionPct: number | null;
  sharePct: number | null;
  customerHourlyCents: number;
  perHourCents: number;
}

export interface WorkerPayoutRecord {
  _id: string;
  reference: string;
  /** processing = sent to the provider · paid · failed (earnings released) */
  status: 'processing' | 'paid' | 'failed';
  /** 'paypal' only on legacy records */
  provider?: 'bank' | 'paypal';
  failureReason?: string;
  amountCents: number;
  jobCount: number;
  /** Tips paid out with this payout (part of amountCents) */
  tipsCents?: number;
  tipCount?: number;
  paidAt: string;
  bankAccountLast4: string;
  note: string;
}

export interface WorkerEarningsResponse {
  summary: EarningsSummary & { rateCents: number; defaultRateCents: number; payModel?: WorkerPayModel };
  bank: { accountHolder: string; iban: string | null };
  payoutMethod: PayoutMethod;
  jobs: EarningJob[];
  payouts: WorkerPayoutRecord[];
}

export interface CalendarJob {
  _id: string;
  reference: string;
  serviceId: ServiceId;
  date: string;
  slot: string;
  slotEnd: string;
  status: BookingStatus;
  durationMinutes: number | null;
  postcode: string;
  /** Customer pays in cash */
  cash?: boolean;
}

/** Later date of a recurring plan that has no booking yet (cleaner calendar) */
export interface PlannedShift {
  seriesId: string;
  date: string;
  slot: string;
  slotEnd: string;
  durationMinutes: number;
  serviceId: ServiceId;
  postcode?: string;
  frequency: 'weekly' | 'biweekly' | 'monthly';
  /** Regular cleaner of the plan: the date comes to them directly */
  regular: boolean;
}

/** Recurring plan behind a cleaner's job */
export interface WorkerRecurring {
  frequency: 'weekly' | 'biweekly' | 'monthly';
  status: 'active' | 'paused' | 'ended' | 'pending';
  pausedUntil?: string | null;
  regular: boolean;
  upcoming: { date: string; slot: string; slotEnd: string; kind: 'mine' | 'other' | 'open' | 'planned'; bookingId?: string }[];
}

export interface WorkerCalendarResponse {
  from: string;
  to: string;
  jobs: CalendarJob[];
  planned?: PlannedShift[];
  holidays: Holiday[];
  availability: WeeklyWindow[];
}

/** Short public card of a cleaner (customer booking page, cleaner list) */
export interface CleanerCard {
  id: string;
  firstName: string;
  avatarUrl: string | null;
  experienceYears: number;
  specialties: string[];
  languages: string[];
  petsOk: boolean;
  ratingAvg?: number | null;
  ratingCount?: number;
  jobsCompleted?: number;
  reliabilityPct?: number | null;
  serviceAreas?: string[];
}

export interface PublicReview {
  _id: string;
  rating: number;
  comment: string;
  author: string;
  createdAt: string;
}

export interface CleanerProfile extends CleanerCard {
  bio: string;
  serviceAreas: string[];
  bringsSupplies: boolean;
  memberSince: string;
  stats: WorkerStats;
  reviews: PublicReview[];
}

export interface BookingMessage {
  _id: string;
  body: string;
  authorRole: Role;
  authorName: string;
  mine: boolean;
  createdAt: string;
}

export interface MessagesResponse {
  messages: BookingMessage[];
  canWrite: boolean;
  hasCleaner: boolean;
}

export interface CustomerReview {
  rating: number;
  punctuality?: number;
  quality?: number;
  friendliness?: number;
  comment: string;
  createdAt: string;
}

/** Selectable methods: mollie = hosted Mollie checkout; cash = pay the cleaner after the job */
export type PaymentMethod = 'mollie' | 'cash';

export interface AdminReview {
  _id: string;
  rating: number;
  punctuality?: number;
  quality?: number;
  friendliness?: number;
  comment: string;
  hidden: boolean;
  createdAt: string;
  customer: { _id: string; name: string; email: string } | null;
  worker: { _id: string; name: string } | null;
  booking: { _id: string; reference: string; preferredDate: string } | null;
}

export interface OpenPayoutGroup {
  worker: {
    _id: string;
    name: string;
    email: string;
    bankAccountLast4: string;
    bankAccountHolder: string;
    /** payout route (bank transfer; 'paypal' only on legacy data) */
    payout: { type: 'bank' | 'paypal'; target: string };
  };
  dueCents: number;
  pendingCents: number;
  onHoldCents: number;
  processingCents: number;
  /** what customers paid for these jobs / what stays with the platform */
  grossCents: number;
  commissionCents: number;
  jobs: {
    _id: string;
    reference: string;
    date: string;
    amountCents: number;
    grossCents?: number | null;
    commissionCents?: number | null;
    minutes: number;
    earnedAt: string;
    dueAt: string;
    status: PayoutStatus;
    /** Cash the cleaner kept from the customer (deducted from the pay) */
    cashHeldCents?: number;
    /** amountCents − cashHeldCents (can be negative) */
    netCents?: number;
  }[];
  /** Tips (100 % cleaner money) – included in due/pending/processing, listed separately */
  tipsCents?: number;
  tips?: {
    _id: string;
    reference: string;
    bookingId: string | null;
    amountCents: number;
    paidAt: string;
    dueAt: string | null;
    status: PayoutStatus;
  }[];
}

export interface OpenPayoutsResponse {
  payoutDayOfMonth: number;
  defaultRateCents: number;
  totals: {
    dueCents: number;
    pendingCents: number;
    onHoldCents: number;
    processingCents: number;
    grossCents: number;
    commissionCents: number;
    tipsCents?: number;
  };
  now?: string;
  groups: OpenPayoutGroup[];
}

export interface AdminPayoutRecord {
  _id: string;
  reference: string;
  /** records from before the status field exist only as paid */
  status?: 'processing' | 'paid' | 'failed';
  /** 'paypal' + paypalEmail only on legacy records */
  provider?: 'bank' | 'paypal';
  paypalEmail?: string;
  providerBatchId?: string | null;
  providerItemId?: string | null;
  failureReason?: string;
  initiatedAt?: string | null;
  amountCents: number;
  jobCount: number;
  paidAt: string | null;
  bankAccountLast4: string;
  note: string;
  worker: { _id: string; name: string; email: string } | null;
  createdBy: { _id: string; name: string } | null;
}

export interface AdminCustomer {
  id: string;
  name: string;
  email: string;
  phone: string;
  isActive: boolean;
  createdAt: string;
  bookingCount: number;
  completedCount: number;
  lastBookingAt: string | null;
}

export type BusinessRequestStatus =
  | 'new_request'
  | 'under_review'
  | 'site_visit_required'
  | 'quote_draft'
  | 'sent_to_customer'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'contracted'
  | 'scheduled';

export interface BusinessRequest {
  _id: string;
  reference: string;
  company: { name: string; legalForm?: string; vatId?: string; contactPerson: string; email: string; phone: string };
  site: { address: string; postcode: string; accessInstructions?: string; parkingNotes?: string };
  premises: {
    type: 'office' | 'shop' | 'practice' | 'stairwell' | 'other';
    areaM2: number;
    floors: number;
    rooms: number;
    sanitaryFacilities: number;
    hasKitchenette: boolean;
  };
  service: {
    types: ('maintenance' | 'deep-clean' | 'windows' | 'carpet' | 'disinfection' | 'custom')[];
    frequency: 'one-time' | 'daily' | 'several-weekly' | 'weekly' | 'biweekly' | 'monthly' | 'custom';
    preferredTime?: string;
    description?: string;
  };
  operations?: {
    startDate?: string;
    contractDuration?: string;
    materialsProvidedBy?: 'fiduxa' | 'customer' | 'to-discuss';
    securityRequirements?: string;
  };
  consent: { privacyAcceptedAt: string; marketing: boolean };
  status: BusinessRequestStatus;
  adminNotes?: string;
  createdAt: string;
}

export interface ContactMessage {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  subject?: string;
  message: string;
  status: 'new' | 'in_progress' | 'closed';
  createdAt: string;
}

export interface AuditLog {
  _id: string;
  actor: { _id: string; name: string; email: string } | null;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  createdAt: string;
}

export interface DashboardStats {
  totalBookings: number;
  /** Past jobs the cleaner has not confirmed (or reported as not happened) */
  stuckJobs?: number;
  /** Cleaners holding more customer cash than allowed */
  cashDebtCleaners?: number;
  paymentPending: number;
  confirmedBookings: number;
  inProgressBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  expiredBookings: number;
  todaysJobs: number;
  unassignedUpcoming: number;
  totalCustomers: number;
  refundsPending: number;
  /** Values in MINUTES of team time (window length × teams) */
  nextSevenDays: { slots: number; capacity: number; booked: number; free: number; bookings?: number; unit?: 'minutes' };
  workers: { approved: number; pendingReview: number; invited: number; suspended: number };
  newBusinessRequests: number;
  newContactMessages: number;
  paidRevenueCents: number;
  currency: 'EUR';
}

// ---------------------------------------------------------------------------
// Pricing quote, promotions, gift cards
// ---------------------------------------------------------------------------

/** cleaner = a cleaner's own discount code (bookings go to that cleaner only) */
export type PromotionKind = 'welcome' | 'campaign' | 'coupon' | 'cleaner';
export type DiscountType = 'percent' | 'fixed';
export type LocalizedText = Partial<Record<Locale, string>>;

/** Why a promotion / welcome offer does not apply */
export type PromotionReason =
  | 'not_found'
  | 'inactive'
  | 'not_started'
  | 'expired'
  | 'service'
  | 'min_order'
  | 'limit_reached'
  | 'login_required'
  | 'verify_email'
  | 'first_booking_only'
  | 'already_used'
  /** someone else's personal code */
  | 'not_yours'
  /** verified, personal code not issued yet */
  | 'code_pending'
  /** a cleaner tried their own cleaner code */
  | 'own_code';

export type GiftCardReason = 'invalid' | 'not_found' | 'not_active' | 'disabled' | 'expired' | 'empty' | 'too_many' | 'not_needed'
  /** already linked to another customer account */
  | 'other_account'
  /** bought with demo (test) money – only valid while demo mode is on */
  | 'demo_card';

/** POST /bookings/quote → quote (all amounts in cents, computed on the server) */
export interface Quote {
  estimate: Estimate;
  currency: 'EUR';
  lines: {
    labourCents: number;
    extraFeesCents: number;
    subtotalCents: number;
    recurringDiscountCents: number;
    /** after recurring discount, before promotion */
    priceCents: number;
    promotionDiscountCents: number;
    /** Fiduxa Rewards points discount (0 unless the customer chose points) */
    rewardsDiscountCents?: number;
    /** final price incl. VAT */
    totalCents: number;
    vatRate: number;
    /** VAT contained in totalCents */
    vatCents: number;
    giftCardCents: number;
    /** what is left to pay (online / cash) */
    payableCents: number;
  };
  promotion: {
    id: string;
    kind: PromotionKind;
    name: string;
    code: string | null;
    discountType: DiscountType;
    discountValue: number;
    discountCents: number;
    title?: LocalizedText;
  } | null;
  codeResult: {
    code: string;
    ok: boolean;
    reason: PromotionReason | null;
    discountCents: number;
    name?: string;
    /** valid, but a better automatic offer was applied instead */
    superseded?: boolean;
    /** a personal (single-use, own-account) code */
    personal?: boolean;
    /** a cleaner discount code: the booking goes to this cleaner only */
    cleaner?: { id: string; name: string } | null;
  } | null;
  welcome: {
    eligible: boolean;
    reason: PromotionReason | null;
    discountType: DiscountType;
    discountValue: number;
    discountCents: number;
    /** The customer's own personal welcome code (only returned to its owner) */
    code?: string | null;
    codeExpiresAt?: string | null;
  } | null;
  giftCards: {
    id?: string;
    /** masked, e.g. FIDX-••••-••••-4WXC */
    code: string;
    codeLast4?: string;
    ok: boolean;
    reason: GiftCardReason | null;
    balanceCents?: number;
    appliedCents: number;
    remainingAfterCents?: number;
    expiresAt?: string | null;
  }[];
  /** Fiduxa Rewards: points as an alternative to the promotion (never both) */
  rewards?: QuoteRewards;
}

/** Why points cannot be used for this booking */
export type RewardsReason = 'disabled' | 'login' | 'suspended' | 'service' | 'no_points' | 'below_minimum' | 'price_too_low';

/** Quote → rewards (all values computed by the server) */
export interface QuoteRewards {
  enabled: boolean;
  eligible: boolean;
  reason: RewardsReason | null;
  availablePoints: number;
  minPoints: number;
  maxPct: number;
  pointValueCents: number;
  /** points that would be used */
  points: number;
  /** discount those points give */
  discountCents: number;
  /** usePoints was sent */
  requested: boolean;
  /** points are applied in this quote (promotion dropped) */
  applied: boolean;
  /** the promotion the customer would get instead */
  promotionAlternativeCents: number;
  better: 'points' | 'promotion' | 'equal' | null;
  /** price_too_low: most points this price allows */
  maxPointsForPrice?: number;
}

/** Stored on bookings created with the quote engine */
export interface BookingPricing {
  subtotalCents: number;
  recurringDiscountCents: number;
  priceCents: number;
  promotion: { id: string; kind: PromotionKind; name: string; code: string | null; discountType: DiscountType; discountValue: number; discountCents: number } | null;
  promotionDiscountCents: number;
  /** Fiduxa Rewards points used for this booking */
  rewardsPoints?: number;
  rewardsDiscountCents?: number;
  totalCents: number;
  vatRate: number;
  vatCents: number;
  giftCards?: { giftCard: string; codeLast4: string; amountCents: number; state: 'reserved' | 'captured' | 'released' }[];
  giftCardCents: number;
  payableCents: number;
}

export type PromotionPlacement = 'none' | 'hero' | 'banner' | 'card';
export type PromotionTheme = 'pine' | 'festive' | 'spring' | 'summer' | 'autumn' | 'winter' | 'sale';

export interface PromotionDisplay {
  placement: PromotionPlacement;
  priority: number;
  title: LocalizedText;
  text: LocalizedText;
  ctaText: LocalizedText;
  ctaHref: string;
  imageUrl: string;
  theme: PromotionTheme;
  badge: LocalizedText;
}

/** GET /promotions/active – live banners (display fields are spread in) */
export interface PromotionBanner extends PromotionDisplay {
  id: string;
  kind: PromotionKind;
  code: string | null;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountCents: number | null;
  minOrderCents: number;
  services: string[];
  startsAt: string | null;
  endsAt: string | null;
  firstBookingOnly: boolean;
}

/** Admin promotion (GET /admin/promotions) */
export interface AdminPromotion {
  _id: string;
  name: string;
  kind: PromotionKind;
  code: string | null;
  discountType: DiscountType;
  /** percent: 1–100 · fixed: cents */
  discountValue: number;
  maxDiscountCents: number | null;
  minOrderCents: number;
  services: string[];
  firstBookingOnly: boolean;
  requiresVerifiedEmail: boolean;
  startsAt: string | null;
  endsAt: string | null;
  active: boolean;
  usageLimit: number | null;
  perCustomerLimit: number;
  usedCount: number;
  /** kind "cleaner": the cleaner who owns the code */
  worker?: { _id?: string; name: string; email?: string } | null;
  display: PromotionDisplay;
  state: 'live' | 'scheduled' | 'ended' | 'inactive';
  live: boolean;
  stats: { applied: number; reserved: number; released: number; discountCents: number; orderCents: number };
  createdAt: string;
  updatedAt: string;
}

export interface AdminPromotionRedemption {
  _id: string;
  status: 'reserved' | 'applied' | 'released';
  discountCents: number;
  orderCents: number;
  code: string | null;
  customer: { _id: string; name: string; email: string } | null;
  booking: { _id: string; reference: string; status: BookingStatus; preferredDate: string } | null;
  createdAt: string;
}

export type GiftCardStatus = 'pending_payment' | 'active' | 'redeemed' | 'expired' | 'disabled' | 'cancelled';
export type GiftCardDesign = 'classic' | 'festive' | 'spring' | 'thanks';

/** GET /gift-cards/config */
export interface GiftCardConfig {
  enabled: boolean;
  presetAmountsCents: number[];
  minCustomCents: number;
  maxCustomCents: number;
  validityYears: number;
  maxPerBooking: number;
  designs: GiftCardDesign[];
  methods: PaymentMethod[];
}

/** Customer view of a purchased gift card (code only after payment) */
export interface CustomerGiftCard {
  id: string;
  status: GiftCardStatus;
  amountCents: number;
  balanceCents: number;
  code: string | null;
  recipientName: string;
  recipientEmail: string;
  senderName: string;
  message: string;
  design: GiftCardDesign;
  deliverAt: string | null;
  deliveryStatus: 'pending' | 'sent' | 'failed';
  deliveredAt: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminGiftCard {
  _id: string;
  code: string;
  status: GiftCardStatus;
  initialCents: number;
  balanceCents: number;
  purchaser: { _id: string; name: string; email: string } | null;
  senderName: string;
  senderEmail: string;
  recipientName: string;
  recipientEmail: string;
  message: string;
  design: GiftCardDesign;
  locale: Locale;
  deliverAt: string | null;
  deliveredAt: string | null;
  deliveryStatus: 'pending' | 'sent' | 'failed';
  /** stripe / paypal only on legacy records */
  payment: { method: 'mollie' | 'stripe' | 'paypal' | 'admin' | null; paidAt?: string };
  expiresAt: string | null;
  disabledReason: string;
  issuedBy?: { _id: string; name: string } | string | null;
  createdAt: string;
}

export interface GiftCardTransaction {
  _id: string;
  type: 'purchase' | 'issue' | 'reserve' | 'capture' | 'release' | 'refund' | 'adjust' | 'expire';
  /** signed: negative = taken from the card */
  amountCents: number;
  balanceAfterCents: number;
  booking: { _id: string; reference: string; status: BookingStatus; preferredDate: string } | null;
  actor: { _id: string; name: string; email: string; role: Role } | null;
  note: string;
  createdAt: string;
}

/** GET /admin/analytics */
export interface AnalyticsResponse {
  from: string;
  to: string;
  bookings: { created: number; converted: number; conversionRatePct: number | null; byStatus: Record<string, number> };
  revenue: {
    beforeDiscountCents: number;
    promotionDiscountCents: number;
    afterDiscountCents: number;
    paidWithGiftCardsCents: number;
    collectedCents: number;
  };
  promotions: {
    redemptions: number;
    discountCents: number;
    byPromotion: { promotion: { _id: string; name: string; kind?: PromotionKind; code?: string | null }; redemptions: number; discountCents: number; orderCents: number }[];
  };
  firstTimeCustomers: { newCustomers: number; welcomeApplied: number; welcomeReserved: number; welcomeReleased: number };
  giftCards: { soldCount: number; soldCents: number; allTimeIssuedCents: number; allTimeOpenCents: number; redemptionPct: number | null };
}

/** GET /users/me/welcome-code */
export interface WelcomeCodeInfo {
  code?: string;
  status: 'issued' | 'reserved' | 'used' | 'expired' | 'revoked' | 'verify_email';
  expiresAt?: string | null;
  discountType?: DiscountType;
  discountValue?: number;
  maxDiscountCents?: number | null;
  minOrderCents?: number;
}

/* ---------- Rating-based commission system ---------- */

export type CommissionTierKey = 'new' | 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';

export interface CommissionTierRequirements {
  minJobs: number;
  minReviews: number;
  minRating: number;
  commissionPct: number;
}

export interface CommissionTiersConfig {
  new: { commissionPct: number };
  bronze: CommissionTierRequirements;
  silver: CommissionTierRequirements;
  gold: CommissionTierRequirements;
  platinum: CommissionTierRequirements;
  diamond: CommissionTierRequirements;
}

export interface CommissionCounters {
  jobsCompleted: number;
  verifiedReviews: number;
  /** 1 decimal, null until the first verified review */
  ratingAvg: number | null;
  reliabilityPct: number | null;
}

export interface CommissionTierState {
  key: CommissionTierKey;
  commissionPct: number;
  /** override wins over the tier percentage */
  effectivePct: number;
  overridden: boolean;
}

export interface NextTierInfo {
  key: CommissionTierKey;
  commissionPct: number;
  requirements: { minJobs: number; minReviews: number; minRating: number };
  /** 0 = requirement met; rating is the required average (0 when met) */
  missing: { jobs: number; reviews: number; rating: number };
}

export interface WorkerPerformanceResponse {
  counters: CommissionCounters;
  tier: CommissionTierState;
  trustScore: number;
  nextTier: NextTierInfo | null;
  payModel: 'commission' | 'hourly';
  tierOrder: CommissionTierKey[];
  tiers: CommissionTiersConfig;
  totals: { grossCents: number; earningsCents: number; commissionCents: number };
}

export interface WorkerReviewItem {
  _id: string;
  rating: number;
  comment: string;
  hidden: boolean;
  dispute: { status: 'open' | 'approved' | 'rejected'; message: string; adminNote: string } | null;
  booking: { reference: string; preferredDate: string } | null;
  createdAt: string;
}

export interface AdminCommissionRow {
  worker: { _id: string; name: string; email: string; isActive?: boolean };
  tier: CommissionTierState;
  override: { commissionPct: number; reason: string; at: string } | null;
  counters: CommissionCounters;
  trustScore: number;
  totals: { grossCents: number; earningsCents: number; commissionCents: number };
}

export interface AdminCommissionOverview {
  tiers: CommissionTiersConfig;
  tierOrder: CommissionTierKey[];
  payModel: 'commission' | 'hourly';
  workers: AdminCommissionRow[];
  totals: { workers: number; grossCents: number; earningsCents: number; commissionCents: number };
}

export interface AdminCommissionWorkerDetail {
  worker: { _id: string; name: string };
  tier: CommissionTierState;
  override: { commissionPct: number; reason: string; at: string } | null;
  counters: CommissionCounters;
  trustScore: number;
  nextTier: NextTierInfo | null;
  transactions: {
    _id: string;
    reference: string;
    date: string;
    grossCents: number;
    amountCents: number;
    commissionCents: number;
    commissionPct?: number;
    tierKey?: CommissionTierKey;
    basis?: 'commission' | 'hourly';
    status: string;
  }[];
}

export interface AdminCommissionReport {
  rows: { _id: string; name: string; tierKey: CommissionTierKey | null; jobs: number; grossCents: number; earningsCents: number; commissionCents: number }[];
  totals: { jobs: number; grossCents: number; earningsCents: number; commissionCents: number };
}

/* ---------- Finance dashboard ---------- */

export interface FinanceAssumptions {
  incomeTaxRatePct: number;
  vatBasis: 'full' | 'commission';
  monthlyFixedCostsCents: number;
  /** paypal / stripe: legacy providers (still required by the API); mollie once the server provides it */
  fees: { mollie?: { pct: number; fixedCents: number }; paypal: { pct: number; fixedCents: number }; stripe: { pct: number; fixedCents: number } };
}

export interface FinanceSummary {
  bookings: number;
  grossCents: number;
  vatCents: number;
  netRevenueCents: number;
  cleanerPayCents: number;
  commissionCents: number;
  paymentFeesCents: number;
  fixedCostsCents: number;
  profitBeforeTaxCents: number;
  incomeTaxCents: number;
  profitAfterTaxCents: number;
  marginPct: number | null;
}

export type FinancePeriod = 'today' | 'month' | 'year' | 'all';

export interface FinanceOverview {
  today: string;
  year: number;
  period: FinancePeriod;
  years: number[];
  periods: Record<FinancePeriod, FinanceSummary>;
  monthly: (FinanceSummary & { month: string })[];
  breakdown: FinanceSummary;
  byService: { key: string; grossCents: number; bookings: number; feeCents: number }[];
  byMethod: { key: string; grossCents: number; bookings: number; feeCents: number }[];
  pipeline: { cents: number; bookings: number };
  refunds: { cents: number; count: number };
  /** Tips received in the period – passed through to the cleaners, not revenue */
  tips?: { cents: number; count: number };
  assumptions: FinanceAssumptions & { vatRate: number };
}

/* ---------- Homepage trust facts + cleaner applications ---------- */

export interface HomeTrust {
  rating: { average: number | null; count: number };
  reviews: { _id: string; rating: number; comment: string; author: string; serviceId: string | null; createdAt: string }[];
  /** share of the job price that goes to the cleaner (from the commission ladder) */
  cleanerShare: { minPct: number; maxPct: number } | null;
  cancellationCutoffHours: number;
  /** Trustpilot badge config – only while real reviews are shown and Trustpilot is configured */
  trustpilot?: { businessUnitId: string; profileUrl: string; templateId?: string; height?: number } | null;
}

export type WorkPermit = 'german' | 'eu' | 'settled' | 'residence_work' | 'blue_card' | 'asylum_permit' | 'none';
export type ApplicationHours = '5-15' | '15-30' | '31+';
export type ApplicationExperience = 'none' | 'lt2' | 'gt2' | 'gt5';
export type ExperiencePlace = 'homes' | 'hotels' | 'clinics' | 'offices';
export type ApplicationVehicle = 'car' | 'scooter' | 'bicycle' | 'none';
export type ApplicationSource = 'social' | 'friends' | 'news' | 'event' | 'tv_radio' | 'job_portal' | 'other';
export type ApplicationStatus = 'new' | 'contacted' | 'invited' | 'rejected';

export interface WorkerApplicationInput {
  name: string;
  email: string;
  phone: string;
  postcode: string;
  languages: string[];
  permit: WorkPermit;
  hoursPerWeek: ApplicationHours;
  experience: ApplicationExperience;
  experiencePlaces: ExperiencePlace[];
  vehicle: ApplicationVehicle;
  source: ApplicationSource;
  message?: string;
  locale: Locale;
  privacyAccepted: true;
  cv?: { name: string; dataUrl: string };
  /** honeypot – must stay empty */
  website?: string;
}

export interface AdminApplicationListItem {
  _id: string;
  name: string;
  email: string;
  phone: string;
  postcode: string;
  permit: WorkPermit;
  hoursPerWeek: ApplicationHours;
  experience: ApplicationExperience;
  vehicle: ApplicationVehicle;
  status: ApplicationStatus;
  hasCv: boolean;
  createdAt: string;
}

export interface AdminApplicationDetail extends Omit<WorkerApplicationInput, 'privacyAccepted' | 'cv' | 'website'> {
  _id: string;
  status: ApplicationStatus;
  adminNote: string;
  invitedWorker: string | null;
  cv: { name: string; type: string; size: number } | null;
  privacyAcceptedAt: string;
  createdAt: string;
}

export type AdminEmailStatus = 'queued' | 'sent' | 'failed';

/** Transactional e-mail outbox entry (Admin → E-Mails) */
export interface AdminEmail {
  _id: string;
  to: string;
  subject: string;
  template: string;
  bookingRef: string;
  status: AdminEmailStatus;
  attempts: number;
  lastError: string;
  nextAttemptAt: string | null;
  sentAt?: string | null;
  resentAt?: string | null;
  createdAt: string;
}

export interface AdminEmailListResponse {
  emails: AdminEmail[];
  counts: Partial<Record<AdminEmailStatus, number>>;
  pagination: Pagination;
}
/* [slot-A-types] */
// Recurring cleaning plans ("Putzplan") – GET /customer/series, GET /admin/series
export type SeriesStatus = 'active' | 'paused' | 'ended';
export type SeriesPaymentMethod = 'cash' | 'invoice' | 'online';
export type SeriesFrequency = Exclude<Frequency, 'one-time'>;
export interface SeriesOccurrence {
  _id: string;
  reference: string;
  preferredDate: string;
  slot: string;
  slotEnd?: string;
  status: BookingStatus;
  paymentStatus: BookingPaymentStatus;
  paymentMethod?: string;
  totalCents: number | null;
  holdExpiresAt?: string | null;
  cleaner: { _id: string; name: string } | null;
  /** Still free to skip (before the cancellation cutoff) */
  cancellable: boolean;
}
export interface BookingSeries {
  _id: string;
  status: SeriesStatus;
  frequency: SeriesFrequency;
  intervalDays: number;
  serviceId: ServiceId;
  areaM2: number;
  condition: Condition;
  extras: string[];
  durationMinutes: number;
  startTime: string;
  weekday: number;
  paymentMethod: SeriesPaymentMethod;
  pets: boolean;
  address: { postcode: string; address: string };
  preferredWorker: { _id: string; name: string | null } | null;
  nextDate: string;
  pausedUntil: string | null;
  counters: { generated: number; completed: number };
  createdFrom: string;
  lastGeneratedDate: string | null;
  upcoming: SeriesOccurrence[];
  endedAt: string | null;
  endedReason: 'customer' | 'admin' | 'system' | null;
  createdAt: string;
  updatedAt: string;
}
export interface AdminBookingSeries extends BookingSeries {
  customer: PersonRef | string;
  customerDetails: Booking['customerDetails'];
  notes: string;
  lastProblem: { date: string; reason: 'no_window' | 'no_capacity' | 'pricing' | 'error'; message: string; at: string } | null;
}
/** Booking fields of a plan occurrence (series = plan id, seriesIndex = position; 0 = first booking) */
export type BookingWithSeries = Booking & { series?: string | null; seriesIndex?: number };
export type SeriesAction = 'pause' | 'resume' | 'end';
/* [slot-B-types] */
/* [slot-C-types] */
/** Money policies (admin settings → policies): cancellation fees, cash rules, payouts */
export interface PoliciesSettings {
  cancellation: { freeHours: number; lateFeePct: number; cleanerSharePct: number; refundWorkingDays?: number };
  cash: { maxTotalCents: number; minTier: CommissionTierKey; suspendBelowCents: number };
  payouts: { payoutDayOfMonth: number };
  /** Selectable customer payment methods (owner decision: Mollie, optionally cash) */
  paymentMethods?: { enabled: PaymentMethodKey[] };
}
export type CancelFeeTier = 'free' | 'late';
/** GET /customer/bookings/:id/cancel-preview */
export interface CancelPreview {
  cancellable?: boolean;
  tier: CancelFeeTier;
  feePct: number;
  feeCents: number;
  priceCents: number;
  paidCents: number;
  chargedCents: number;
  refundCents: number;
  outstandingCents: number;
  cleanerCents: number;
  cutoffs: { start: string; freeUntil: string };
  policy: PoliciesSettings['cancellation'];
}
export type PriceAdjustmentStatus = 'proposed' | 'open' | 'paid' | 'refunded' | 'waived' | 'declined' | 'expired' | 'withdrawn';
/** booking.priceAdjustments[] – price deltas after edits / duration reviews */
export interface PriceAdjustment {
  _id: string;
  deltaCents: number;
  reason: string;
  kind: 'edit' | 'duration';
  minutes?: number;
  status: PriceAdjustmentStatus;
  at: string;
  decidedAt?: string;
  resolvedAt?: string;
  paidVia?: 'online' | 'cash' | 'invoice';
  checkoutUrl?: string;
  /** cleaner = extra-time request during the job · customer = extension asked by the customer */
  origin?: 'admin' | 'cleaner' | 'customer' | 'system';
  expiresAt?: string;
  previousDurationMinutes?: number;
  newSlotEnd?: string;
  /** extension paid and active */
  appliedAt?: string;
}
export interface PaymentRefundEntry {
  amountCents: number;
  reason: string;
  refundId: string | null;
  at: string;
}
/** Booking fields added by the money policies (cancellation fee, adjustments, cash feedback) */
export type BookingWithMoney = Booking & {
  priceAdjustments?: PriceAdjustment[];
  cancellation?: Booking['cancellation'] & { feeCents?: number; feePct?: number; cleanerCents?: number; refundCents?: number; charged?: boolean };
  feedback?: { durationMismatch?: boolean; cashMismatch?: boolean; customer?: { actualCashCents?: number } };
};
/** Payment record fields added by partial refunds / adjustment pay links */
export type AdminPaymentWithRefunds = Omit<AdminPayment, 'status'> & {
  status: AdminPayment['status'] | 'partially_refunded';
  purpose?: 'booking' | 'gift_card' | 'adjustment' | 'tip';
  refundedCents?: number;
  refunds?: PaymentRefundEntry[];
};
/* [slot-D-types] */
/* [slot-E-types] */
/* [slot-F-types] */

// [worker/admin feedback / extra time]
export type PaymentMethodKey = 'mollie' | 'cash';
export type ExtraTimeRequestStatus = PriceAdjustmentStatus;
/** worker job: own extra-time requests (no prices) */
export interface WorkerExtraTimeRequest {
  id: string;
  /** cleaner = own request · customer = the customer asks, the cleaner answers */
  origin?: 'cleaner' | 'customer';
  appliedAt?: string | null;
  needsMyAnswer?: boolean;
  minutes: number;
  reason: string;
  status: ExtraTimeRequestStatus;
  expiresAt: string | null;
  newSlotEnd: string;
  at: string;
  decidedAt: string | null;
}
export interface FeedbackPendingItem {
  bookingId: string;
  reference: string;
  serviceId: string;
  preferredDate: string;
  completedAt: string | null;
}
type Avg = number | null;
export interface FeedbackCustomerAverages { key: string; count: number; overallExperience: Avg; cleanerRating: Avg; professionalPunctual: Avg; notAsExpected: number }
export interface FeedbackWorkerAverages { key: string; count: number; experience: Avg; customerRating: Avg; homeCondition: Avg; cooperative: Avg; jobDifficulty: Avg; withDifficulties: number }
export interface FeedbackTagCount { tag: string; count: number }
/** GET /admin/feedback (internal) */
export interface AdminFeedbackSummary {
  overall: { customer: FeedbackCustomerAverages | null; worker: FeedbackWorkerAverages | null };
  dismissed: { customer?: number; worker?: number };
  perCleaner: (FeedbackCustomerAverages & { name: string; email: string })[];
  perCustomer: (FeedbackWorkerAverages & { name: string; email: string })[];
  perDistrict: { postcode: string; customer?: FeedbackCustomerAverages; worker?: FeedbackWorkerAverages }[];
  tags: { customerIssues: FeedbackTagCount[]; workerDifficulties: FeedbackTagCount[]; workerConditions: FeedbackTagCount[] };
}

// [customer feedback / extra time / invoices]
/** Price adjustment incl. cleaner extra-time requests (origin "cleaner") */
export type CustomerPriceAdjustment = Omit<PriceAdjustment, 'status'> & {
  status: PriceAdjustmentStatus | 'expired';
  origin?: 'admin' | 'cleaner' | 'customer' | 'system';
  expiresAt?: string;
  previousDurationMinutes?: number;
  newSlotEnd?: string;
};

// [shift time: late start + paid extensions]
export type ShiftTimeLogType =
  | 'started'
  | 'late_start'
  | 'extension_requested'
  | 'extension_accepted'
  | 'extension_declined'
  | 'extension_active'
  | 'extension_expired'
  | 'extension_withdrawn';
/** Booked vs. actual times of a job (customer booking detail + cleaner job detail) */
export interface ShiftTime {
  scheduledStart: string;
  originalEnd: string;
  originalDurationMinutes: number;
  actualStartAt: string | null;
  lateMinutes: number | null;
  graceMinutes: number;
  /** late start > grace: minutes added to the end (not billable) */
  recoveredMinutes: number;
  /** late minutes that could not be added (next job of the cleaner) */
  unrecoveredMinutes: number;
  /** cleaner view only: reference of the job that limited the recovery */
  cappedBy?: string | null;
  /** paid, active extensions */
  extensionMinutes: number;
  pending: { origin: 'cleaner' | 'customer'; minutes: number; status: 'proposed' | 'open' } | null;
  billableDurationMinutes: number;
  totalDurationMinutes: number;
  expectedEnd: string;
  log: { at: string; type: ShiftTimeLogType; byRole: 'customer' | 'worker' | 'admin' | 'system'; minutes: number | null; fromEnd: string; toEnd: string; note: string }[];
}
/** GET /customer/bookings/:id → extension: what more time would cost */
export interface ExtensionOptions {
  possible: boolean;
  reason?: 'status' | 'no_cleaner' | 'open';
  options: { minutes: number; priceCents: number; newEnd: string; available: boolean }[];
}
/** GET /customer/invoices */
export interface CustomerInvoice {
  bookingId: string;
  reference: string;
  serviceId: string;
  preferredDate: string;
  slot?: string;
  slotEnd?: string;
  durationMinutes: number | null;
  paymentStatus?: 'paid' | 'pending' | 'unpaid' | 'failed' | 'refunded' | 'partially_refunded' | 'refund_pending';
  number: string;
  issuedAt: string;
  totalCents: number;
  paymentMethod?: string;
}
/** GET /customer/bookings/feedback/pending */
export interface PendingFeedback {
  bookingId: string;
  reference: string;
  serviceId: string;
  preferredDate: string;
  completedAt: string | null;
  cleanerName?: string;
}

/* Complaints (customer → office; cleaner sees a neutral view) */
export type ComplaintCategory = 'quality' | 'damage' | 'lateness' | 'no_show' | 'behaviour' | 'other';
export type ComplaintStatus = 'open' | 'in_review' | 'resolved' | 'rejected';
export type ComplaintActionType = 'refund' | 'voucher' | 'warning' | 'suspend' | 'block' | 'reclean' | 'other';
export interface ComplaintCounts {
  total: number;
  open: number;
  in_review: number;
  resolved: number;
  rejected: number;
}
/** GET /customer/bookings/:id/complaints */
export interface CustomerComplaint {
  _id: string;
  bookingRef: string;
  category: ComplaintCategory;
  description: string;
  photoCount: number;
  status: ComplaintStatus;
  createdAt: string;
  remedies: { type: 'refund' | 'voucher' | 'reclean'; amountCents: number | null; giftCardCode?: string; at: string }[];
  resolution: { message: string; at: string | null } | null;
}
/** GET /worker/jobs/complaints */
export interface WorkerComplaint {
  _id: string;
  bookingRef: string;
  category: ComplaintCategory;
  status: ComplaintStatus;
  createdAt: string;
  restriction: { type: 'warning' | 'suspend' | 'block'; days: number | null; until: string | null; at: string } | null;
}
type NamedRef = { _id: string; name: string } | null;
export interface AdminComplaintListItem {
  _id: string;
  bookingRef: string;
  booking: string;
  customer: { _id: string; name: string; email: string } | null;
  worker: { _id: string; name: string; email: string } | null;
  category: ComplaintCategory;
  status: ComplaintStatus;
  createdAt: string;
  photoCount: number;
  actionTypes: ComplaintActionType[];
}
export interface AdminComplaintsResponse {
  complaints: AdminComplaintListItem[];
  counts: ComplaintCounts;
  workers: { _id: string; name: string; n: number }[];
  pagination: Pagination;
}
export interface AdminComplaintDetail {
  _id: string;
  bookingRef: string;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  createdAt: string;
  photos: { _id: string; name: string; type: string; size: number; uploadedAt: string }[];
  customer: { _id: string; name: string; email: string; phone?: string; anonymisedAt?: string | null } | null;
  worker: { _id: string; name: string; email: string; workerStatus: string; isActive: boolean; reliability?: { pausedAt?: string | null; pausedUntil?: string | null } } | null;
  booking: {
    _id: string;
    reference: string;
    serviceId: string;
    preferredDate: string;
    slot: string;
    slotEnd?: string;
    status: BookingStatus;
    payment?: { method?: string; status?: string; amountCents?: number };
    pricing?: { totalCents?: number };
  } | null;
  history: { status: ComplaintStatus; at: string; by: NamedRef; note?: string }[];
  actions: { _id: string; type: ComplaintActionType; amountCents?: number; days?: number; until?: string; giftCardCode?: string; giftCard?: string; note?: string; at: string; by: NamedRef }[];
  internalNotes: { _id: string; body: string; at: string; by: NamedRef }[];
  resolution?: { message?: string; at?: string; by?: NamedRef };
  customerNotifiedAt?: string | null;
  refundableCents: number;
  workerCounts: ComplaintCounts | null;
}

/** A free alternative time when no cleaner is available (GET /customer/bookings/:id/alternatives) */
export interface BookingAlternative {
  date: string;
  slotId: string;
  startTime: string;
  endTime: string;
}

export interface BookingAlternativesResponse {
  state: 'assigned' | 'needs_attention' | null;
  needsChoice: boolean;
  customerChoice: 'wait' | 'rescheduled' | 'cancelled' | null;
  alternatives: BookingAlternative[];
  booking: { id: string; reference: string; status: string; preferredDate: string; slot: string; slotEnd?: string; payment?: { status?: string; method?: string } };
}

// ---------------------------------------------------------------------------
// Cleaner discount codes
// ---------------------------------------------------------------------------

export type CleanerCodeStatus = 'active' | 'inactive' | 'expired';

/** GET /worker/discount-codes → data[] */
export interface CleanerDiscountCode {
  id: string;
  code: string;
  discountPct: number;
  active: boolean;
  status: CleanerCodeStatus;
  usedCount: number;
  createdAt: string;
  expiresAt: string | null;
  shareUrl: string;
}

export interface CleanerCodeRules {
  allowedPct: number[];
  maxActivePerCleaner: number;
  validityDays: number;
  perCustomerLimit: number;
}

/** GET /bookings/cleaner-code/:code → data */
export interface CleanerCodeInfo {
  code: string;
  cleaner: { id: string; name: string };
  discountType: 'percent';
  discountValue: number;
}

// [tips] Customer tip for the cleaner after a completed job (Mollie, 100 % to the cleaner)
export interface TipOptions {
  enabled: boolean;
  presetAmountsCents: number[];
  minCents: number;
  maxCents: number;
}
export interface CustomerTip {
  id: string;
  status: 'pending_payment' | 'paid' | 'refunded';
  amountCents: number;
  paidAt: string | null;
}
/** GET /worker/tips */
export interface WorkerTipMonth {
  /** YYYY-MM (Berlin) */
  month: string;
  cents: number;
  count: number;
  /** distinct customers who tipped */
  customers: number;
}
export interface WorkerTipStats {
  thisMonth: WorkerTipMonth;
  /** last 12 months, oldest first */
  months: WorkerTipMonth[];
  last12MonthsCents: number;
  allTimeCents: number;
  openCents: number;
  paidOutCents: number;
  recent: {
    _id: string;
    amountCents: number;
    paidAt: string;
    reference: string;
    serviceId: ServiceId | '';
    date: string | null;
    dueAt: string | null;
    payoutPaidAt: string | null;
    status: PayoutStatus;
  }[];
}

/* ---------- Fiduxa Rewards (customer) ---------- */

/** GET /rewards/program (public) */
export interface RewardsProgram {
  enabled: boolean;
  referralsEnabled: boolean;
  redemptionEnabled: boolean;
  pointsPerEuro: number;
  pointValueCents: number;
  minRedeemPoints: number;
  maxRedeemPct: number;
  validityMonths: number;
  referrerPoints: number;
  friendPoints: number;
  attributionDays: number;
  termsUrl: string | null;
}

export type RewardTransactionType =
  | 'earn'
  | 'referral_referrer'
  | 'referral_friend'
  | 'campaign_bonus'
  | 'redeem'
  | 'restore'
  | 'reverse'
  | 'expire'
  | 'adjust_credit'
  | 'adjust_debit';

export type RewardTransactionStatus = 'pending' | 'available' | 'posted' | 'void' | (string & {});
export type RewardHoldReason = 'cash' | 'suspended' | 'review' | (string & {});
export type RewardsFilter = 'all' | 'earned' | 'redeemed' | 'pending' | 'expired';

/** One ledger entry as the customer sees it */
export interface RewardTransaction {
  id: string;
  type: RewardTransactionType;
  /** + earned / − used */
  points: number;
  status: RewardTransactionStatus;
  holdReason: RewardHoldReason | null;
  bookingRef: string | null;
  booking: string | null;
  description: string;
  remainingPoints: number | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface RewardAccountSummary {
  status: 'active' | 'suspended' | (string & {});
  availablePoints: number;
  availableValueCents: number;
  pendingPoints: number;
  reservedPoints: number;
  lifetimeEarnedPoints: number;
  lifetimeRedeemedPoints: number;
  lifetimeExpiredPoints: number;
}

/** GET /rewards/me */
export interface MyRewards {
  program: RewardsProgram;
  account: RewardAccountSummary;
  expiringSoon: { points: number; lots: { points: number; expiresAt: string }[] };
  recent: RewardTransaction[];
  referral: { code: string; link: string } | null;
}

/** GET /rewards/me/transactions */
export interface RewardTransactionsPage {
  transactions: RewardTransaction[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export type ReferralStatus = 'registered' | 'verified' | 'booked' | 'completed' | 'rewarded' | 'rejected' | (string & {});

/** GET /rewards/me/referrals */
export interface MyReferrals {
  totals: { invited: number; registered: number; successful: number; pending: number; points: number };
  referrals: {
    id: string;
    /** privacy name, e.g. "Maria K." */
    friend: string;
    registeredAt: string | null;
    status: ReferralStatus;
    /** 0 registered … 4 rewarded, −1 not eligible */
    step: number;
    rewardedAt: string | null;
    pointsEarned: number;
    notEligibleReason: string | null;
  }[];
}

/** POST /rewards/ref/visit */
export interface ReferralVisitResponse {
  valid: boolean;
  visitId?: string;
  code?: string;
  friendPoints?: number;
  attributionDays?: number;
}
