import crypto from "crypto";

const PBKDF2_ITERATIONS = 310_000;

/**
 * Hash a password using PBKDF2-SHA512 with a random 16-byte salt.
 * Output format: "pbkdf2$iterations$saltHex$hashHex"
 */
export function hashPasswordSalted(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(String(plain), salt, PBKDF2_ITERATIONS, 64, "sha512").toString("hex");
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt}$${hash}`;
}

/**
 * Verify a candidate password against stored PBKDF2 "<salt>:<hash>"
 * or legacy 64-char SHA256 hex digest using timing-safe equality.
 */
export function verifyPassword(candidate: string, stored: string): boolean {
  if (!candidate || !stored) return false;

  if (stored.startsWith("pbkdf2$")) {
    const parts = stored.split("$");
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > 1_000_000) return false;
    const [, , salt, originalHex] = parts;
    const derivedHex = crypto.pbkdf2Sync(String(candidate), salt, iterations, 64, "sha512").toString("hex");
    const a = Buffer.from(derivedHex, "hex");
    const b = Buffer.from(originalHex, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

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
export function generateTemporaryPassword(length = 16): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*+-=?";
  const chars = upper + lower + digits + symbols;
  const result = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  while (result.length < Math.max(length, 12)) result.push(chars[crypto.randomInt(chars.length)]);
  for (let i = result.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.join("");
}
