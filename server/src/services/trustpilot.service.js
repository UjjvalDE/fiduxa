// Trustpilot: review invitations + the score badge in the website footer.
// Both are active only while the homepage shows REAL reviews (Admin →
// Bewertungen → "real"), so no third-party score sits next to sample reviews.
//   TRUSTPILOT_EMAIL             – invitation address (Automatic Feedback Service, BCC)
//   TRUSTPILOT_BUSINESS_UNIT_ID  – public company id for the TrustBox widget
//   TRUSTPILOT_DOMAIN            – profile domain (default fiduxa-cleaning.com)
import Settings from "../models/settings.model.js";

const ADDRESS = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
let cache = { at: 0, real: false };

/** Homepage shows real reviews? (cached 30 s) */
export const realReviewsActive = async () => {
  if (Date.now() - cache.at < 30_000) return cache.real;
  const doc = await Settings.findOne({ key: "platform" }).select("homeReviewsMode").lean();
  cache = { at: Date.now(), real: doc?.homeReviewsMode === "real" };
  return cache.real;
};
export const clearTrustpilotCache = () => {
  cache = { at: 0, real: false };
};

/** BCC address for review invitations, or null */
export const trustpilotInviteBcc = async () => {
  const address = String(process.env.TRUSTPILOT_EMAIL || "").trim();
  if (!ADDRESS.test(address) || !(await realReviewsActive())) return null;
  return address;
};

const REVIEW_COLLECTOR = "56278e9abfbbba0bdcd568bc";

/** Public widget config for the website, or null */
export const trustpilotWidget = (realMode) => {
  const businessUnitId = String(process.env.TRUSTPILOT_BUSINESS_UNIT_ID || "").trim();
  if (!realMode || !/^[a-f0-9]{24}$/i.test(businessUnitId)) return null;
  const domain = String(process.env.TRUSTPILOT_DOMAIN || "fiduxa-cleaning.com").trim();
  // TrustBox template: free "Review Collector" button by default; a paid widget
  // (e.g. Micro Star 5419b732fbfb950b10de65e5, height 24) via TRUSTPILOT_TEMPLATE_ID / _HEIGHT
  const templateId = /^[a-f0-9]{24}$/i.test(String(process.env.TRUSTPILOT_TEMPLATE_ID || "").trim())
    ? String(process.env.TRUSTPILOT_TEMPLATE_ID).trim()
    : REVIEW_COLLECTOR;
  const height = Number(process.env.TRUSTPILOT_TEMPLATE_HEIGHT) || (templateId === REVIEW_COLLECTOR ? 52 : 24);
  return { businessUnitId, profileUrl: `https://www.trustpilot.com/review/${domain}`, templateId, height };
};
