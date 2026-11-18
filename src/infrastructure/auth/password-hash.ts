import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_KEY_LENGTH = 64;
const PREFIX = "scrypt";

/**
 * Hashes a plain password using per-password random 16-byte salt and scrypt.
 * Format: `scrypt$<saltHex>$<derivedHex>`
 */
export function hashPassword(plainPassword: string): string {
  if (plainPassword.length < 8) {
    throw new Error("Kata sandi minimal 8 karakter");
  }
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH).toString(
    "hex",
  );
  return `${PREFIX}$${salt}$${derived}`;
}

/**
 * Constant-time password verification against a stored scrypt hash.
 * Fails closed on empty inputs or malformed hash format.
 */
export function verifyPassword(
  plainPassword: string,
  storedHash: string | null | undefined,
): boolean {
  if (!plainPassword || !storedHash) {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== PREFIX) {
    return false;
  }

  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }

  try {
    const expectedBuf = Buffer.from(expectedHex, "hex");
    const actualBuf = scryptSync(plainPassword, salt, expectedBuf.length);
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}
