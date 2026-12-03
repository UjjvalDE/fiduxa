// Fiduxa Rewards – admin API response shapes (see
// server/src/controllers/admin-rewards.controller.js and
// admin-rewards-reports.controller.js). Kept local to the admin rewards pages.
import type { Pagination } from '@/lib/types';

export type { Pagination };

export type RewardTxType =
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

export const REWARD_TX_TYPES: RewardTxType[] = [
  'earn',
  'referral_referrer',
  'referral_friend',
  'campaign_bonus',
  'redeem',
  'restore',
  'reverse',
  'expire',
  'adjust_credit',
  'adjust_debit',
];

/** Credit entries ("lots") that an admin may reverse (restore is excluded by the API) */
export const REVERSIBLE_TYPES: RewardTxType[] = ['earn', 'referral_referrer', 'referral_friend', 'campaign_bonus', 'adjust_credit'];

export type RewardTxStatus = 'pending' | 'available' | 'posted' | 'void';
export type HoldReason = 'cash' | 'suspended' | 'review' | null;
export type AccountStatus = 'active' | 'suspended';
export type ReferralStatus = 'registered' | 'verified' | 'booked' | 'completed' | 'rewarded' | 'rejected';
export const REFERRAL_STATUSES: ReferralStatus[] = ['registered', 'verified', 'booked', 'completed', 'rewarded', 'rejected'];
export type ReviewStatus = 'none' | 'open' | 'cleared' | 'rejected';
export type FlagStatus = 'open' | 'investigating' | 'legitimate' | 'rejected' | 'escalated';
export const FLAG_STATUSES: FlagStatus[] = ['open', 'investigating', 'escalated', 'legitimate', 'rejected'];
export type FlagKind =
  | 'self_referral'
  | 'duplicate_identity'
  | 'referral_volume'
  | 'refund_after_reward'
  | 'payment_failures'
  | 'redemption_pattern'
  | 'adjustment';
export const FLAG_KINDS: FlagKind[] = [
  'self_referral',
  'duplicate_identity',
  'referral_volume',
  'refund_after_reward',
  'payment_failures',
  'redemption_pattern',
  'adjustment',
];
export type CampaignType = 'multiplier' | 'bonus' | 'referral';
export const CAMPAIGN_TYPES: CampaignType[] = ['multiplier', 'bonus', 'referral'];
export type CampaignStatus = 'draft' | 'active' | 'paused' | 'ended';

export interface Person {
  id: string;
  name?: string;
  email?: string;
  isActive?: boolean;
  emailVerified?: boolean;
  createdAt?: string;
}

export interface AccountView {
  status: AccountStatus;
  suspendedReason?: string;
  availablePoints: number;
  availableValueCents: number;
  pendingPoints: number;
  reservedPoints: number;
  lifetimeEarnedPoints: number;
  lifetimeRedeemedPoints: number;
  lifetimeExpiredPoints: number;
  lifetimeReversedPoints: number;
  referralCode: string | null;
  lastTransactionAt: string | null;
}

export interface RewardCustomerRow extends AccountView {
  customer: Person;
  successfulReferrals: number;
}

export interface RewardTx {
  id: string;
  customer: Person;
  type: RewardTxType;
  points: number;
  status: RewardTxStatus;
  holdReason: HoldReason;
  booking: string | null;
  bookingRef: string;
  referral: string | null;
  campaign: string | null;
  reversalOf: string | null;
  remainingPoints: number | null;
  shortfallPoints: number;
  expiresAt: string | null;
  description: string;
  reason: string;
  idempotencyKey?: string;
  createdAt: string;
}

export interface RewardFlag {
  _id: string;
  kind: FlagKind;
  customer: string | { _id: string; name?: string; email?: string } | null;
  referral: string | { _id: string; code?: string; status?: ReferralStatus } | null;
  booking: string | { _id: string; reference?: string } | null;
  transaction: string | null;
  details: string;
  status: FlagStatus;
  notes: { text: string; by?: string | { _id: string; name?: string } | null; at: string }[];
  resolvedAt?: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  action: string;
  actor: { id?: string; name?: string; email?: string } | null;
  entityType?: string;
  entityId?: string;
  before: unknown;
  after: unknown;
  at: string;
}

export interface CustomerDetail {
  customer: Person & { phone?: string };
  account: AccountView & { notes: { _id?: string; text: string; by?: string; at: string }[] };
  expirySchedule: { id: string; type: RewardTxType; status: RewardTxStatus; holdReason: HoldReason; points: number; expiresAt: string | null; bookingRef: string }[];
  reservations: { id: string; points: number; discountCents: number; booking: { _id: string; reference?: string; status?: string } | null; createdAt: string }[];
  referrals: { id: string; referred: Person | null; status: ReferralStatus; review?: { status: ReviewStatus }; rewardedAt: string | null; referrerRewardPoints: number }[];
  referredBy: { id: string; referrer: Person | null; status: ReferralStatus } | null;
  flags: RewardFlag[];
  adminHistory: AuditEntry[];
}

export interface ReferralRow {
  id: string;
  code: string;
  source: 'link' | 'code_at_signup' | 'code_in_account';
  referrer: Person | null;
  referred: Person | null;
  status: ReferralStatus;
  review?: { status: ReviewStatus; reasons?: string[]; note?: string; at?: string | null };
  rejectionReason?: string;
  registeredAt: string | null;
  verifiedAt: string | null;
  bookedAt: string | null;
  completedAt: string | null;
  rewardedAt: string | null;
  qualifyingBooking: { id: string; reference?: string; status?: string; paymentStatus?: string } | null;
  referrerRewardPoints: number;
  friendRewardPoints: number;
}

export interface ReferralDetail {
  referral: ReferralRow & {
    history: { status: string; at: string; note?: string; by?: { _id: string; name?: string } | string | null }[];
    notified: string[];
  };
  transactions: RewardTx[];
  flags: RewardFlag[];
  firstBooking: { _id: string; reference?: string; status?: string; payment?: { status?: string }; createdAt: string } | null;
  blockers: string[];
}

export interface Campaign {
  _id: string;
  name: string;
  internalDescription: string;
  publicDescription: { de: string; en: string; pl: string };
  type: CampaignType;
  pointsMultiplier: number;
  bonusPoints: number;
  referrerPoints: number | null;
  friendPoints: number | null;
  eligibleServices: string[];
  minBookingCents: number;
  startAt: string;
  endAt: string;
  budgetPoints: number;
  issuedPoints: number;
  maxPerCustomerPoints: number;
  maxUses: number;
  uses: number;
  stackable: boolean;
  status: CampaignStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignResults {
  pointsIssued: number;
  nominalValueCents: number;
  entries: number;
  customers: number;
  bookings: number;
  referrals: number | null;
  budgetUsedPct: number | null;
}

export interface OverviewSeriesRow {
  period: string;
  pointsIssued: number;
  pointsRedeemed: number;
  pointsExpired: number;
  referralPoints: number;
  eligibleRevenueCents: number;
  referralRegistrations: number;
  successfulReferrals: number;
  discountsGivenCents: number;
  referralRevenueCents: number;
}

export interface RewardsOverview {
  range: { from: string; to: string };
  program: { enabled: boolean; referralsEnabled: boolean; redemptionEnabled: boolean; pointValueCents: number };
  cards: {
    members: number;
    customersEarned: number;
    pointsIssued: number;
    pointsAvailable: number;
    pointsPending: number;
    pointsReserved: number;
    pointsRedeemed: number;
    pointsExpired: number;
    pointsReversed: number;
    outstandingLiabilityCents: number;
    discountsGivenCents: number;
    referralsTotal: number;
    referralsSuccessful: number;
    referralsPending: number;
    referralsRejected: number;
    referralsOnReview: number;
    referralConversionPct: number | null;
    referralRevenueCents: number;
  };
  series: OverviewSeriesRow[];
  unit: 'day' | 'month';
}

export interface RepeatRate {
  customers: number;
  repeatCustomers: number;
  ratePct: number | null;
}

export interface RewardsReport {
  range: { from: string; to: string };
  pointValueCents: number;
  months: (OverviewSeriesRow & { nominalIssuedCents: number; nominalRedeemedCents: number; costToEligibleRevenuePct: number | null })[];
  outstanding: { points: number; liabilityCents: number };
  repeatBooking: { all: RepeatRate; rewardsMembers: RepeatRate };
  campaigns: { id: string; name: string; type: CampaignType; status: CampaignStatus; pointsIssued: number; nominalCents: number; customers: number; budgetPoints: number; uses: number }[];
}

/** Settings section "rewards" – all fields are required by PUT /admin/settings */
export interface RewardsSettings {
  enabled: boolean;
  referralsEnabled: boolean;
  redemptionEnabled: boolean;
  pointsPerEuro: number;
  pointValueCents: number;
  minRedeemPoints: number;
  maxRedeemPct: number;
  validityMonths: number;
  minEligibleSpendCents: number;
  eligibleServices: string[];
  referrerPoints: number;
  friendPoints: number;
  attributionDays: number;
  maxReferralsPerCustomer: number;
  maxPointsPerCustomerPerYear: number;
  expiryReminderDays: number[];
  referralsPerDayReview: number;
  termsUrl: string;
}

/** Service ids that rules can be limited to (server/src/data/catalogue.js) */
export const SERVICE_IDS = ['home-cleaning', 'deep-cleaning', 'end-of-tenancy', 'business-cleaning'] as const;
