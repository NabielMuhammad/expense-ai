import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Layer 1 — Webhook Origin Authentication
 * Verifies X-Telegram-Bot-Api-Secret-Token using constant-time digest comparison
 * to prevent timing side-channels and fail-closed when secret is unconfigured.
 */
export function verifyTelegramSecretToken(
  providedHeader: string | null | undefined,
  expectedSecret: string | null | undefined,
): boolean {
  if (!expectedSecret || expectedSecret.length === 0) {
    return false;
  }
  if (!providedHeader || providedHeader.length === 0) {
    return false;
  }

  const providedDigest = createHash("sha256").update(providedHeader).digest();
  const expectedDigest = createHash("sha256").update(expectedSecret).digest();

  return timingSafeEqual(providedDigest, expectedDigest);
}
