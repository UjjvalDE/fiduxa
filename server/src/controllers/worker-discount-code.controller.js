// Cleaner discount codes (worker panel). A cleaner creates a code for their
// own customers: bookings with it go to that cleaner only, and the discount
// is taken from the cleaner's share. Stored as Promotion kind "cleaner", so
// limits, reservations and redemptions reuse the promotion engine.
import { randomInt } from "node:crypto";
import { z } from "zod";

import Promotion from "../models/promotion.model.js";
import PromotionRedemption from "../models/promotion-redemption.model.js";
import { CLEANER_CODES } from "../config/pricing.js";
import { getSiteUrl } from "../utils/site-url.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

/** "Anna-Maria Kowalska" → "ANNA-7K2M" (first name, ASCII, max 8 letters) */
const generateCode = async (name) => {
  const ascii = String(name || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "SS")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .find(Boolean);
  const prefix = (ascii || "FIDUXA").slice(0, 8);
  for (let attempt = 0; attempt < 20; attempt++) {
    const suffix = Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const code = `${prefix}-${suffix}`;
    if (!(await Promotion.exists({ code }))) return code;
  }
  throw new Error("Could not generate a unique cleaner code.");
};

const shareUrl = (code) => `${getSiteUrl()}/buchung?code=${encodeURIComponent(code)}`;

const present = (promo, uses = 0) => {
  const now = new Date();
  const expired = Boolean(promo.endsAt && promo.endsAt <= now);
  return {
    id: String(promo._id),
    code: promo.code,
    discountPct: promo.discountValue,
    active: promo.active && !expired,
    status: !promo.active ? "inactive" : expired ? "expired" : "active",
    usedCount: uses,
    createdAt: promo.createdAt,
    expiresAt: promo.endsAt,
    shareUrl: shareUrl(promo.code),
  };
};

const confirmedUses = async (ids) => {
  if (!ids.length) return new Map();
  const rows = await PromotionRedemption.aggregate([
    { $match: { promotion: { $in: ids }, status: "applied" } },
    { $group: { _id: "$promotion", n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
};

// GET /api/v1/worker/discount-codes
export const listMyDiscountCodes = async (req, res, next) => {
  try {
    const codes = await Promotion.find({ kind: "cleaner", worker: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
    const uses = await confirmedUses(codes.map((c) => c._id));
    return res.json({
      success: true,
      data: codes.map((c) => present(c, uses.get(String(c._id)) ?? 0)),
      rules: CLEANER_CODES,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/worker/discount-codes { discountPct }
export const createMyDiscountCode = async (req, res, next) => {
  try {
    const { discountPct } = z
      .object({ discountPct: z.number().int().refine((n) => CLEANER_CODES.allowedPct.includes(n), "Discount not allowed") })
      .parse(req.body);
    const now = new Date();
    const activeCount = await Promotion.countDocuments({
      kind: "cleaner",
      worker: req.user._id,
      active: true,
      $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
    });
    if (activeCount >= CLEANER_CODES.maxActivePerCleaner) {
      return res.status(409).json({
        success: false,
        code: "CLEANER_CODE_LIMIT",
        message: `You can have at most ${CLEANER_CODES.maxActivePerCleaner} active codes. Deactivate one first.`,
      });
    }
    const code = await generateCode(req.user.name);
    const promo = await Promotion.create({
      name: `Cleaner code ${code}`,
      kind: "cleaner",
      worker: req.user._id,
      code,
      discountType: "percent",
      discountValue: discountPct,
      perCustomerLimit: CLEANER_CODES.perCustomerLimit,
      startsAt: now,
      endsAt: new Date(now.getTime() + CLEANER_CODES.validityDays * 86_400_000),
      active: true,
      createdBy: req.user._id,
    });
    return res.status(201).json({ success: true, data: present(promo.toObject(), 0) });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/worker/discount-codes/:id { active: false } – deactivate (cannot be re-activated)
export const deactivateMyDiscountCode = async (req, res, next) => {
  try {
    z.object({ active: z.literal(false) }).parse(req.body);
    const promo = await Promotion.findOneAndUpdate(
      { _id: req.params.id, kind: "cleaner", worker: req.user._id },
      { $set: { active: false, updatedBy: req.user._id } },
      { returnDocument: "after" }
    ).lean();
    if (!promo) return res.status(404).json({ success: false, message: "Code not found." });
    const uses = await confirmedUses([promo._id]);
    return res.json({ success: true, data: present(promo, uses.get(String(promo._id)) ?? 0) });
  } catch (error) {
    next(error);
  }
};
