// Admin "Neuigkeiten" – feed of new platform events + per-admin "seen" marker
import { z } from "zod";
import User from "../models/user.model.js";
import { UPDATE_KINDS, countNew, listUpdates } from "../services/admin-updates.service.js";

// GET /api/v1/admin/updates?days=30&kind=booking_new,complaint
export const getUpdates = async (req, res, next) => {
  try {
    const { days, kind } = z
      .object({ days: z.coerce.number().int().min(1).max(180).default(30), kind: z.string().trim().max(500).optional() })
      .parse(req.query);
    const kinds = kind ? kind.split(",").filter((k) => UPDATE_KINDS.includes(k)) : UPDATE_KINDS;
    const me = await User.findById(req.user._id).select("adminUpdatesSeenAt").lean();
    const seenAt = me?.adminUpdatesSeenAt ?? null;
    const [items, counts] = await Promise.all([listUpdates({ days, kinds: kinds.length ? kinds : UPDATE_KINDS, seenAt }), countNew(seenAt)]);
    return res.json({ success: true, seenAt, kinds: UPDATE_KINDS, newCount: counts.total, newByKind: counts.byKind, items });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/admin/updates/count – for the menu badge
export const getUpdatesCount = async (req, res, next) => {
  try {
    const me = await User.findById(req.user._id).select("adminUpdatesSeenAt").lean();
    const counts = await countNew(me?.adminUpdatesSeenAt ?? null);
    return res.json({ success: true, newCount: counts.total });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/admin/updates/seen – "mark all as read" for this admin
export const markUpdatesSeen = async (req, res, next) => {
  try {
    const at = new Date();
    await User.updateOne({ _id: req.user._id }, { $set: { adminUpdatesSeenAt: at } });
    return res.json({ success: true, seenAt: at });
  } catch (error) {
    next(error);
  }
};
