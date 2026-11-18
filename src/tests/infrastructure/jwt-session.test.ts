import { describe, expect, it } from "vitest";
import {
  authenticateRequestFromHeaders,
  parseCookieValue,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken,
} from "@/infrastructure/auth/jwt-session";
import { verifyCronSecret } from "@/infrastructure/security/cron-auth";

describe("JWT Session & Cron Secret Security Utilities", () => {
  const VALID_SECRET = "super-secret-session-key-12345";
  const USER_ID = "11111111-1111-4111-8111-111111111111";

  it("signs and verifies valid HS256 JWT tokens", () => {
    const now = 1_760_000_000;
    const token = signSessionToken(
      {
        userId: USER_ID,
        email: "budi@example.com",
        name: "Budi",
        ttlSeconds: 3600,
        nowSeconds: now,
      },
      VALID_SECRET,
    );

    const claims = verifySessionToken(token, VALID_SECRET, now + 60);
    expect(claims).not.toBeNull();
    expect(claims?.sub).toBe(USER_ID);
    expect(claims?.email).toBe("budi@example.com");
    expect(claims?.name).toBe("Budi");
    expect(claims?.exp).toBe(now + 3600);
  });

  it("throws when signing with missing or short secret", () => {
    expect(() =>
      signSessionToken({ userId: USER_ID }, "too-short"),
    ).toThrow();
  });

  it("fails closed on expired, tampered, wrong-secret, or alg:none tokens", () => {
    const now = 1_760_000_000;
    const token = signSessionToken(
      { userId: USER_ID, ttlSeconds: 300, nowSeconds: now },
      VALID_SECRET,
    );

    // Expired
    expect(verifySessionToken(token, VALID_SECRET, now + 300)).toBeNull();

    // Wrong secret
    expect(
      verifySessionToken(token, "different-secret-key-67890", now + 10),
    ).toBeNull();

    // Short / missing secret
    expect(verifySessionToken(token, null, now + 10)).toBeNull();
    expect(verifySessionToken(token, "short", now + 10)).toBeNull();

    // Tampered payload
    const [h, p, s] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ sub: "22222222-2222-4222-8222-222222222222", iat: now, exp: now + 9999 }),
    ).toString("base64url");
    expect(verifySessionToken(`${h}.${tamperedPayload}.${s}`, VALID_SECRET, now + 10)).toBeNull();

    // alg: none attack
    const noneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    expect(verifySessionToken(`${noneHeader}.${p}.${s}`, VALID_SECRET, now + 10)).toBeNull();
  });

  it("extracts session cookies safely from Cookie header", () => {
    const token = signSessionToken(
      { userId: USER_ID, nowSeconds: Math.floor(Date.now() / 1000) },
      VALID_SECRET,
    );
    const cookieStr = `theme=dark; ${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; foo=bar`;

    expect(parseCookieValue(cookieStr, SESSION_COOKIE_NAME)).toBe(token);

    const headers = new Headers({ cookie: cookieStr });
    const claims = authenticateRequestFromHeaders(headers, VALID_SECRET);
    expect(claims?.sub).toBe(USER_ID);
  });

  it("verifies CRON_SECRET via Bearer or x-cron-secret header with fail-closed behavior", () => {
    const secret = "cron-secret-value-123456";

    expect(
      verifyCronSecret(
        new Headers({ authorization: `Bearer ${secret}` }),
        secret,
      ),
    ).toBe(true);

    expect(
      verifyCronSecret(new Headers({ "x-cron-secret": secret }), secret),
    ).toBe(true);

    expect(
      verifyCronSecret(new Headers({ authorization: "Bearer wrong" }), secret),
    ).toBe(false);

    expect(
      verifyCronSecret(new Headers({ authorization: `Bearer ${secret}` }), null),
    ).toBe(false);

    expect(verifyCronSecret(new Headers(), secret)).toBe(false);
  });
});
