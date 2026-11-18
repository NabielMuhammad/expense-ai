import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time verification for internal cron / maintenance endpoints.
 * Accepts `Authorization: Bearer <secret>` or `x-cron-secret: <secret>`.
 * Fail-closed if `expectedSecret` is missing or empty.
 */
export function verifyCronSecret(
  headers: Headers,
  expectedSecret: string | null | undefined,
): boolean {
  if (!expectedSecret || expectedSecret.length === 0) {
    return false;
  }

  const authHeader = headers.get("authorization");
  let provided: string | null = null;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    provided = authHeader.slice(7).trim();
  } else {
    provided = headers.get("x-cron-secret")?.trim() ?? null;
  }

  if (!provided || provided.length === 0) {
    return false;
  }

  const providedDigest = createHash("sha256").update(provided).digest();
  const expectedDigest = createHash("sha256").update(expectedSecret).digest();

  return timingSafeEqual(providedDigest, expectedDigest);
}
