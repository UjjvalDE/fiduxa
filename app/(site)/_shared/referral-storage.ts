// Fiduxa Rewards: remembers an opened invitation link (/ref/[code]) until the
// visitor signs up – in localStorage ("fiduxa.referral") and a first-party
// cookie ("fx_ref"), never anything about the person who invited.
const STORAGE_KEY = 'fiduxa.referral';
const COOKIE = 'fx_ref';
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_ATTRIBUTION_DAYS = 30;
const CODE = /^[A-Z0-9]{4,20}$/;
const VISIT_ID = /^[a-f\d]{24}$/i;

export interface StoredReferral {
  code: string;
  visitId: string | null;
  savedAt: number;
}

/** Upper-case letters and digits only (same rule as the server) */
export const normalizeReferralCode = (raw: string | null | undefined) =>
  String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 20);

export function saveReferral(code: string, visitId: string | null, days = DEFAULT_ATTRIBUTION_DAYS) {
  const value: StoredReferral = { code, visitId, savedAt: Date.now() };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* storage unavailable – the cookie still works */
  }
  try {
    const cookie = encodeURIComponent(JSON.stringify(value));
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${COOKIE}=${cookie}; path=/; max-age=${Math.round(days * 86400)}; SameSite=Lax${secure}`;
  } catch {
    /* ignore */
  }
}

const parse = (raw: string | null | undefined): StoredReferral | null => {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<StoredReferral>;
    const code = normalizeReferralCode(data.code);
    if (!CODE.test(code) || typeof data.savedAt !== 'number') return null;
    const visitId = typeof data.visitId === 'string' && VISIT_ID.test(data.visitId) ? data.visitId : null;
    return { code, visitId, savedAt: data.savedAt };
  } catch {
    return null;
  }
};

const readCookie = () => {
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE}=`));
  if (!match) return null;
  try {
    return decodeURIComponent(match.slice(COOKIE.length + 1));
  } catch {
    return null;
  }
};

/** The saved invitation, if it was opened within `days` (storage is untrusted input) */
export function readReferral(days = DEFAULT_ATTRIBUTION_DAYS): StoredReferral | null {
  if (typeof window === 'undefined') return null;
  let stored: StoredReferral | null = null;
  try {
    stored = parse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    /* ignore */
  }
  if (!stored) stored = parse(readCookie());
  if (!stored) return null;
  const age = Date.now() - stored.savedAt;
  if (age < 0 || age > days * DAY_MS) {
    clearReferral();
    return null;
  }
  return stored;
}

/** Fields for POST /auth/register and /users/me/complete-profile */
export function referralSignupFields(days = DEFAULT_ATTRIBUTION_DAYS): { referralCode?: string; referralVisitId?: string } {
  const stored = readReferral(days);
  if (!stored) return {};
  return { referralCode: stored.code, ...(stored.visitId ? { referralVisitId: stored.visitId } : {}) };
}

export function clearReferral() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  try {
    document.cookie = `${COOKIE}=; path=/; max-age=0; SameSite=Lax`;
  } catch {
    /* ignore */
  }
}
