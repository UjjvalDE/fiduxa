import jwt from "jsonwebtoken";

// Accepts a user document (preferred) or a user ID string.
// The token carries the user's tokenVersion so password changes can
// invalidate every previously issued token.
// Options (package E, sliding sessions): `expiresIn` (seconds or "7d") and
// `abs` – absolute expiry (unix seconds) that a renewal may never exceed.
const generateToken = (userOrId, { expiresIn, abs } = {}) => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  const payload =
    typeof userOrId === "object" && userOrId !== null
      ? {
          userId: userOrId._id.toString(),
          tv: userOrId.tokenVersion ?? 0,
          // Role hint only (maintenance mode lets admins through without a DB
          // lookup); every protected route still re-checks the user in the DB.
          ...(userOrId.role && { role: userOrId.role }),
        }
      : { userId: String(userOrId), tv: 0 };
  if (abs) payload.abs = abs;

  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: expiresIn ?? process.env.JWT_EXPIRES_IN ?? "1d",
  });
};

/**
 * Verify a token signed by generateToken / the 2FA challenge. The algorithm is
 * pinned to HS256 (what we sign with) so no other algorithm is ever accepted.
 * Throws like jwt.verify on a bad/expired token.
 */
export const verifyToken = (token) => {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not configured");
  return jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
};

/**
 * A SESSION token (not a short-lived 2FA challenge or other purpose token).
 * Returns the decoded payload or null.
 */
export const decodeSessionToken = (token) => {
  try {
    const decoded = verifyToken(token);
    return decoded && !decoded.purpose ? decoded : null;
  } catch {
    return null;
  }
};

export default generateToken;
