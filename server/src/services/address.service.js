// Address suggestions + checks against the official Berlin register
// (models/berlin-address.model.js). Tolerates spelling mistakes
// ("Invalidenstrase 5" → Invalidenstraße 5), asks for the house number, and
// prefers the postcode the customer already gave.
import BerlinAddress from "../models/berlin-address.model.js";

/** "Karl-Marx-Allee" → "karlmarxallee", "Invalidenstr." → "invalidenstrasse" */
export const streetKeyOf = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\bstr\b\.?/g, "strasse")
    .replace(/str\.(?=\s|$)/g, "strasse")
    .replace(/[^a-z0-9]/g, "");

/** "Invalidenstr. 5a" → { street: "Invalidenstr.", number: 5, suffix: "A" } */
export const parseAddressInput = (input) => {
  const text = String(input || "").trim().replace(/\s+/g, " ");
  const m = text.match(/^(.*?\D)[\s,]*(\d{1,4})\s*([a-zA-Z])?\s*$/);
  if (m && m[1].trim().length >= 2) return { street: m[1].replace(/[\s,]+$/, ""), number: Number(m[2]), suffix: (m[3] || "").toUpperCase() };
  return { street: text, number: null, suffix: "" };
};

/** Damerau-Levenshtein distance, stops early above `max` */
const distance = (a, b, max) => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
};

// All streets (≈ 10 000) in memory: key → { name, postcodes:Set }
let streets = null;
let loadedAt = 0;
const STREETS_TTL = 24 * 3600 * 1000;
export const resetStreetCache = () => {
  streets = null;
};
const loadStreets = async () => {
  if (streets && Date.now() - loadedAt < STREETS_TTL) return streets;
  const rows = await BerlinAddress.aggregate([{ $group: { _id: "$streetKey", name: { $first: "$street" }, postcodes: { $addToSet: "$postcode" } } }]);
  const list = rows.map((r) => ({ key: r._id, name: r.name, postcodes: r.postcodes.sort() }));
  // An empty register (not imported yet) is never cached – the import fills it later
  if (list.length) {
    streets = list;
    loadedAt = Date.now();
  }
  return list;
};

/**
 * Best street matches for a typed street name. Exact/prefix first, then
 * "contains", then spelling-tolerant matches. Streets in `postcode` rank higher.
 */
export const matchStreets = async (typed, { postcode = null, limit = 6 } = {}) => {
  const q = streetKeyOf(typed);
  if (q.length < 3) return [];
  const all = await loadStreets();
  const maxDist = q.length <= 5 ? 1 : q.length <= 10 ? 2 : 3;
  const scored = [];
  for (const s of all) {
    let score = 0;
    let corrected = false;
    if (s.key === q) score = 100;
    else if (s.key.startsWith(q)) score = 90 - Math.min(20, s.key.length - q.length);
    else if (q.length >= 4 && s.key.includes(q)) score = 70;
    else {
      // spelling mistakes: compare with the same-length start of the street name …
      const head = s.key.slice(0, q.length);
      const dHead = distance(q, head, maxDist);
      // … and with the whole name (typed fully but misspelt)
      const dFull = distance(q, s.key, maxDist);
      const d = Math.min(dHead, dFull);
      if (d <= maxDist) {
        score = 60 - d * 12 - (dFull <= maxDist ? 0 : 5);
        corrected = true;
      }
    }
    if (!score) continue;
    if (postcode && s.postcodes.includes(postcode)) score += 15;
    scored.push({ ...s, score, corrected });
  }
  return scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "de")).slice(0, limit);
};

const labelOf = (a) => `${a.street} ${a.number}${a.suffix}`;
const present = (a) => ({
  type: "address",
  label: `${labelOf(a)}, ${a.postcode} Berlin`,
  address: labelOf(a),
  street: a.street,
  houseNumber: `${a.number}${a.suffix}`,
  postcode: a.postcode,
  district: a.district,
});

/**
 * Suggestions for what the customer typed.
 * → { suggestions: [{ type: "address" | "street", … }], needsNumber, corrected }
 */
export const suggestAddresses = async (input, { postcode = null, limit = 8 } = {}) => {
  const parsed = parseAddressInput(input);
  const matches = await matchStreets(parsed.street, { postcode, limit: parsed.number ? 3 : 6 });
  if (!matches.length) return { suggestions: [], needsNumber: false, corrected: false };
  const corrected = matches[0].corrected;

  if (parsed.number == null) {
    // No house number yet → offer the streets, ask for the number
    return {
      needsNumber: true,
      corrected,
      suggestions: matches.map((s) => ({ type: "street", label: s.name, street: s.name, postcodes: s.postcodes.slice(0, 6) })),
    };
  }

  const findRows = (withSuffix) =>
    BerlinAddress.find({
      streetKey: { $in: matches.map((s) => s.key) },
      number: parsed.number,
      ...(withSuffix && parsed.suffix && { suffix: parsed.suffix }),
    })
      .limit(60)
      .lean();
  let rows = await findRows(true);
  // "10a" does not exist → offer 10, 10B … of that street
  if (!rows.length && parsed.suffix) rows = await findRows(false);
  const rank = new Map(matches.map((s, i) => [s.key, i]));
  rows.sort(
    (a, b) =>
      (postcode && b.postcode === postcode ? 1 : 0) - (postcode && a.postcode === postcode ? 1 : 0) ||
      rank.get(a.streetKey) - rank.get(b.streetKey) ||
      a.suffix.localeCompare(b.suffix)
  );
  if (rows.length) return { needsNumber: false, corrected, suggestions: rows.slice(0, limit).map(present) };
  // Street found, but not this house number
  return {
    needsNumber: false,
    corrected,
    numberNotFound: true,
    suggestions: matches.map((s) => ({ type: "street", label: s.name, street: s.name, postcodes: s.postcodes.slice(0, 6) })),
  };
};

/**
 * Is this an existing Berlin address (exact street + house number)?
 * → { verified, postcodeMatches, address, postcode } – used on booking creation.
 */
export const verifyAddress = async (input, postcode) => {
  const parsed = parseAddressInput(input);
  if (parsed.number == null) return { verified: false, reason: "no_number" };
  const key = streetKeyOf(parsed.street);
  const rows = await BerlinAddress.find({ streetKey: key, number: parsed.number, ...(parsed.suffix && { suffix: parsed.suffix }) }).limit(20).lean();
  if (!rows.length) return { verified: false, reason: "not_found" };
  const inPostcode = rows.find((r) => r.postcode === postcode);
  const hit = inPostcode ?? rows[0];
  return { verified: true, postcodeMatches: Boolean(inPostcode), address: labelOf(hit), postcode: hit.postcode, district: hit.district };
};

export const addressRegisterSize = () => BerlinAddress.estimatedDocumentCount();

/** Load the street list in the background (server start) – the first customer never waits */
export const warmAddressCache = () =>
  loadStreets()
    .then((s) => s.length)
    .catch(() => 0);
