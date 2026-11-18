import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const SESSION_COOKIE_NAME = "expense_ai_session";
export const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const JwtPayloadSchema = z.object({
  sub: z.string().uuid(),
  email: z.string().email().optional(),
  name: z.string().min(1).optional(),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().nonnegative(),
});

export type AuthSessionClaims = z.infer<typeof JwtPayloadSchema>;

function encodeBase64Url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function decodeBase64UrlToJson(tokenPart: string): unknown {
  const text = Buffer.from(tokenPart, "base64url").toString("utf8");
  return JSON.parse(text);
}

/**
 * Signs a compact HS256 JWT token for HTTP-only dashboard and protected API sessions.
 */
export function signSessionToken(
  params: {
    readonly userId: string;
    readonly email?: string;
    readonly name?: string;
    readonly ttlSeconds?: number;
    readonly nowSeconds?: number;
  },
  secret: string,
): string {
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SESSION_SECRET minimal 16 karakter diperlukan");
  }

  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;

  const headerSegment = encodeBase64Url(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  );
  const payload: AuthSessionClaims = {
    sub: params.userId,
    ...(params.email ? { email: params.email } : {}),
    ...(params.name ? { name: params.name } : {}),
    iat: now,
    exp: now + ttl,
  };
  const payloadSegment = encodeBase64Url(JSON.stringify(payload));
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const signature = createHmac("sha256", secret)
    .update(signingInput)
    .digest("base64url");

  return `${signingInput}.${signature}`;
}

/**
 * Verifies HS256 signature with constant-time equality and checks expiration.
 * Returns null for malformed, tampered, or expired tokens (fail-closed).
 */
export function verifySessionToken(
  token: string | null | undefined,
  secret: string | null | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): AuthSessionClaims | null {
  if (!token || !secret || secret.length < 16) {
    return null;
  }

  const segments = token.split(".");
  if (segments.length !== 3) {
    return null;
  }

  const [headerPart, payloadPart, providedSig] = segments as [
    string,
    string,
    string,
  ];
  if (!headerPart || !payloadPart || !providedSig) {
    return null;
  }

  const signingInput = `${headerPart}.${payloadPart}`;
  const expectedSigBuf = createHmac("sha256", secret)
    .update(signingInput)
    .digest();

  let providedSigBuf: Buffer;
  try {
    providedSigBuf = Buffer.from(providedSig, "base64url");
  } catch {
    return null;
  }

  if (
    providedSigBuf.length !== expectedSigBuf.length ||
    !timingSafeEqual(providedSigBuf, expectedSigBuf)
  ) {
    return null;
  }

  try {
    const header = decodeBase64UrlToJson(headerPart) as {
      alg?: unknown;
      typ?: unknown;
    };
    if (header.alg !== "HS256" || header.typ !== "JWT") {
      return null;
    }

    const parsed = JwtPayloadSchema.safeParse(decodeBase64UrlToJson(payloadPart));
    if (!parsed.success) {
      return null;
    }

    if (parsed.data.exp <= nowSeconds) {
      return null;
    }

    return parsed.data;
  } catch {
    return null;
  }
}

export function parseCookieValue(
  cookieHeader: string | null | undefined,
  cookieName: string,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name === cookieName) {
      const value = part.slice(eqIndex + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }

  return null;
}

/**
 * Extracts verified session claims from HTTP-only session cookie.
 */
export function authenticateRequestFromHeaders(
  headers: Headers,
  secret: string | null | undefined,
): AuthSessionClaims | null {
  const token = parseCookieValue(headers.get("cookie"), SESSION_COOKIE_NAME);
  return verifySessionToken(token, secret);
}
