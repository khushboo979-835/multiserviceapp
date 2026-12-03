import crypto from "crypto";

/**
 * Hash a password using random 16-byte salt + PBKDF2-SHA512.
 * Output format: "<saltHex>:<hashHex>"
 */
export function hashPasswordSalted(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(String(plain), salt, 1000, 64, "sha512").toString("hex");
  return `${salt}:${hash}`;
}

/**
 * Verify a candidate password against stored PBKDF2 "<salt>:<hash>"
 * or legacy 64-char SHA256 hex digest using timing-safe equality.
 */
export function verifyPassword(candidate: string, stored: string): boolean {
  if (!candidate || !stored) return false;

  if (stored.includes(":")) {
    const parts = stored.split(":");
    if (parts.length !== 2) return false;
    const [salt, originalHex] = parts;
    const derivedHex = crypto.pbkdf2Sync(String(candidate), salt, 1000, 64, "sha512").toString("hex");
    const a = Buffer.from(derivedHex, "hex");
    const b = Buffer.from(originalHex, "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  // Support legacy 64-char hex SHA256 (never plain-text!)
  if (/^[a-f0-9]{64}$/i.test(stored)) {
    const shaHex = crypto.createHash("sha256").update(String(candidate)).digest("hex");
    const a = Buffer.from(shaHex, "hex");
    const b = Buffer.from(stored.toLowerCase(), "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  return false;
}

/**
 * Generate a secure random temporary password for Admin-created Partner/Rider/Shop credentials.
 */
export function generateTemporaryPassword(length = 8): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars[crypto.randomInt(0, chars.length)];
  }
  return result;
}
