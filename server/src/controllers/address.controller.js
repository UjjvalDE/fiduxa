import { suggestAddresses } from "../services/address.service.js";

// GET /api/v1/addresses/suggest?q=Invalidenstr 5&postcode=10115 (public)
// Suggestions from the official Berlin address register (spelling-tolerant).
export const getAddressSuggestions = async (req, res, next) => {
  try {
    const q = String(req.query.q ?? "").slice(0, 120);
    const postcode = /^\d{5}$/.test(String(req.query.postcode ?? "")) ? String(req.query.postcode) : null;
    const result = q.trim().length < 3 ? { suggestions: [], needsNumber: false, corrected: false } : await suggestAddresses(q, { postcode });
    res.set("Cache-Control", "public, max-age=300");
    return res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};
