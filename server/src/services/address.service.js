// Address suggestions + checks against the official Berlin register
// (models/berlin-address.model.js). Tolerates spelling mistakes
// ("Invalidenstrase 5" → Invalidenstraße 5), asks for the house number, and
// prefers the postcode the customer already gave.
import BerlinAddress from "../models/berlin-address.model.js";

/** "Karl-Marx-Allee" → "karlmarxallee", "Invalidenstr." → "invalidenstrasse" */
export const streetKeyOf = (value) =>
  String(value || "")
    .normalize("NFC") // "u" + combining diaeresis → "ü" before the umlaut mapping
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\bstr\b\.?/g, "strasse")
    .replace(/str\.?(?=\s|$)/g, "strasse") // "Invalidenstr." and "Oranienstr" (no dot)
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

// ---------------------------------------------------------------------------
// Booking address rule (service area) – used on booking creation.
// The customer's postcode must contain the STREET: that keeps outside-Berlin
// addresses out even when a Berlin postcode is entered, while new buildings
// (house number not yet in the register) on a known street are still
// accepted, flagged addressVerified:false for the office:
//   1. another 5-digit postcode inside the address text      → refused
//   2. no house number                                       → refused
//   3. street + number (+ suffix) in this postcode           → verified
//   4. that number exists only in ANOTHER postcode           → refused (mismatch)
//   5. street in this postcode, number/suffix unknown        → accepted, unverified
//   6. street misspelt but recognisable in THIS postcode     → accepted, unverified
//   7. street not in this postcode at all                    → refused (+ its postcodes)
// Postcodes outside 10xxx–14xxx (15537/15566/15569, shared with Brandenburg
// towns) need an exact register address (step 3).
// → { ok: true, verified, address?, district?, reason? } | { ok: false, code, message, … }
// ---------------------------------------------------------------------------

/** Unicode tricks out: full-width digits → ASCII, zero-width/bidi/control characters removed */
const cleanAddressText = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁤﻿]/g, "")
    .trim()
    .replace(/\s+/g, " ");

// postcode → Set(streetKey), rebuilt whenever the street list is reloaded
let postcodeIndex = null;
let postcodeIndexOf = null;
const streetsByPostcode = async () => {
  const all = await loadStreets();
  if (postcodeIndexOf !== all) {
    postcodeIndex = new Map();
    for (const s of all) {
      for (const pc of s.postcodes) {
        if (!postcodeIndex.has(pc)) postcodeIndex.set(pc, new Set());
        postcodeIndex.get(pc).add(s.key);
      }
    }
    postcodeIndexOf = all;
  }
  return { all, byPc: postcodeIndex };
};

/**
 * Typo of that street? The allowed distance depends on the DISTINCTIVE part
 * only – the shared ending ("…strasse", "…allee") does not count, so
 * "Hohe Straße" is no typo of "Torstraße" while "Invalidenstrase" is one of
 * "Invalidenstraße".
 */
const isSpellingOf = (typed, street) => {
  let common = 0;
  while (common < typed.length && common < street.length && typed[typed.length - 1 - common] === street[street.length - 1 - common]) common++;
  const distinct = Math.max(typed.length, street.length) - common;
  const maxDist = distinct <= 5 ? 1 : distinct <= 10 ? 2 : 3;
  return distance(typed, street, maxDist) <= maxDist;
};

const refuse = (code, message, extra = {}) => ({ ok: false, verified: false, code, message, ...extra });

export const checkBookingAddress = async (input, postcode) => {
  const pc = String(postcode ?? "").trim();
  let text = cleanAddressText(input);

  // 1. "Breite Straße 5, 14467 Potsdam" with postcode 10178 → contradiction
  const mentioned = (text.match(/(?<!\d)\d{5}(?!\d)/g) ?? []).find((p) => p !== pc);
  if (mentioned) {
    return refuse(
      "ADDRESS_POSTCODE_CONFLICT",
      `The address mentions postcode ${mentioned}, but the booking is for ${pc}. Please enter only street and house number and check the postcode.`,
      { mentioned }
    );
  }
  // "Invalidenstraße 5, 10115 Berlin" → "Invalidenstraße 5"
  text = text
    .replace(/[\s,]*(?<!\d)\d{5}(?!\d).*$/, "")
    .replace(/[\s,]+berlin$/i, "")
    .trim();

  // 2. house number
  if (!/\d/.test(text)) return refuse("ADDRESS_NUMBER_MISSING", "Please add the house number.");

  const { all, byPc } = await streetsByPostcode();
  const inPc = byPc.get(pc) ?? new Set();
  const strict = !/^1[0-4]\d{3}$/.test(pc);

  // Street + number from the whole text, else from the part before a comma ("Torstraße 1, Hinterhaus")
  let parsed = parseAddressInput(text);
  let extraText = false;
  if (parsed.number == null) {
    const parts = text.split(",");
    for (let i = parts.length - 1; i >= 1 && parsed.number == null; i--) {
      const p = parseAddressInput(parts.slice(0, i).join(","));
      if (p.number != null) {
        parsed = p;
        extraText = true;
      }
    }
  }
  const key = parsed.number != null ? streetKeyOf(parsed.street) : "";

  if (parsed.number != null) {
    const rows = await BerlinAddress.find({ streetKey: key, number: parsed.number }).limit(60).lean();
    const exact = rows.find((r) => r.postcode === pc && r.suffix === parsed.suffix);
    // 3. exact register address – written the official way (kept as typed when extra text followed)
    if (exact && !extraText) return { ok: true, verified: true, address: labelOf(exact), postcode: pc, district: exact.district };
    if (exact) return { ok: true, verified: false, reason: "extra_text", postcode: pc, district: exact.district };
    // 4. this number exists – but only in another postcode
    const elsewhere = rows.find((r) => r.suffix === parsed.suffix) ?? (parsed.suffix ? null : rows[0]);
    if (!strict && elsewhere && !rows.some((r) => r.postcode === pc)) {
      return refuse("ADDRESS_POSTCODE_MISMATCH", `This address is in postcode ${elsewhere.postcode}, not ${pc}. Please check the postcode.`, {
        postcode: elsewhere.postcode,
        address: labelOf(elsewhere),
      });
    }
    if (!strict) {
      // 5. known street in this postcode – new building, or "1" where only "1A" is registered
      if (inPc.has(key)) {
        return { ok: true, verified: false, reason: rows.some((r) => r.postcode === pc) ? "suffix_not_found" : "number_not_found", postcode: pc };
      }
      // 6. spelling mistake – compared only with the streets of THIS postcode
      if (key.length >= 4) {
        for (const k of inPc) if (isSpellingOf(key, k)) return { ok: true, verified: false, reason: "street_spelling", postcode: pc };
      }
    }
  } else if (!strict) {
    // Number not at the end ("Straße des 17. Juni 135 Hinterhaus"): the text must START
    // with a street of this postcode that is directly followed by a number
    const full = streetKeyOf(text);
    for (const k of inPc) if (full.startsWith(k) && /^\d/.test(full.slice(k.length))) return { ok: true, verified: false, reason: "unparsed", postcode: pc };
  }

  // 7. street not in this postcode (outside Berlin, other district, invented)
  const postcodes = (all.find((s) => s.key === key)?.postcodes ?? []).slice(0, 8);
  return refuse(
    "ADDRESS_NOT_FOUND",
    postcodes.length
      ? `We could not find this street in postcode ${pc}. Please check street and postcode.`
      : `We could not find this address in Berlin. Please check the spelling – we only clean at Berlin addresses.`,
    { postcodes }
  );
};

export const addressRegisterSize = () => BerlinAddress.estimatedDocumentCount();

/** Load the street list in the background (server start) – the first customer never waits */
export const warmAddressCache = () =>
  loadStreets()
    .then((s) => s.length)
    .catch(() => 0);
