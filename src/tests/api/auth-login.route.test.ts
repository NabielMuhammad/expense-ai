import { describe, expect, it } from "vitest";
import {
  formatRetryCountdown,
  handleLoginRequest,
  handleLogoutResponse,
} from "@/application/auth/auth-service";
import { POST as loginRoutePost } from "@/app/api/auth/login/route";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/infrastructure/auth/jwt-session";
import { hashPassword } from "@/infrastructure/auth/password-hash";
import {
  PWA_LOGIN_RATE_LIMIT,
  SlidingWindowLimiter,
} from "@/infrastructure/security/sliding-window-limiter";
import { createInMemoryPrismaHarness } from "@/tests/helpers/in-memory-prisma";

describe("PWA Dashboard Auth Login & Brute-Force Lockout (429)", () => {
  const AUTH_SECRET = "test-auth-session-secret-12345";

  it("formats countdown in MM:SS", () => {
    expect(formatRetryCountdown(872)).toBe("14:32");
    expect(formatRetryCountdown(5)).toBe("00:05");
    expect(formatRetryCountdown(0)).toBe("00:00");
  });

  it("authenticates owner credentials, sets HTTP-only cookie, enforces 5 failed attempts / 15 min -> 429, and resets on success", async () => {
    const db = createInMemoryPrismaHarness();
    const user = await db.prisma.user.create({
      data: {
        email: "owner@example.com",
        passwordHash: hashPassword("CorrectPass123!"),
        name: "Budi",
        telegramUserId: 9001n,
      },
    });

    const limiter = new SlidingWindowLimiter(PWA_LOGIN_RATE_LIMIT);
    let clockMs = 1_760_000_000_000;

    // 4 failed attempts -> 401
    for (let i = 1; i <= 4; i++) {
      const res = await handleLoginRequest({
        rawBody: { email: "owner@example.com", password: "WrongPassword!" },
        clientIp: "203.0.113.10",
        isHttpsRequest: false,
        authSessionSecret: AUTH_SECRET,
        databaseConfigured: true,
        getPrisma: () => db.prisma,
        rateLimiter: limiter,
        nowMs: clockMs + i * 1000,
      });
      expect(res.status).toBe(401);
    }

    // 5th failed attempt consumes the 5th slot (allowed=true in SlidingWindowLimiter),
    // returns 401 with remainingAttempts=0, and then subsequent attempts lock out at 429
    const fifthRes = await handleLoginRequest({
      rawBody: { email: "owner@example.com", password: "WrongPassword!" },
      clientIp: "203.0.113.10",
      isHttpsRequest: false,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      rateLimiter: limiter,
      nowMs: clockMs + 5000,
    });
    expect(fifthRes.status).toBe(401);

    // 6th attempt -> locked with 429 + Retry-After + MM:SS Indonesian message
    const lockedRes = await handleLoginRequest({
      rawBody: { email: "owner@example.com", password: "CorrectPass123!" },
      clientIp: "203.0.113.10",
      isHttpsRequest: false,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      rateLimiter: limiter,
      nowMs: clockMs + 10_000,
    });
    expect(lockedRes.status).toBe(429);
    expect(Number(lockedRes.headers.get("Retry-After"))).toBeGreaterThan(800);
    const lockedBody = (await lockedRes.json()) as {
      error: string;
      retryAfterSeconds: number;
    };
    expect(lockedBody.error).toMatch(/Terlalu banyak percobaan\. Coba lagi dalam \d{2}:\d{2}/);

    // Separate IP logs in cleanly, sets HTTP-only cookie with valid JWT
    const okRes = await handleLoginRequest({
      rawBody: { email: "OWNER@example.com", password: "CorrectPass123!" },
      clientIp: "203.0.113.99",
      isHttpsRequest: true,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      rateLimiter: limiter,
      nowMs: clockMs + 11_000,
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      ok: boolean;
      user: { id: string; telegramConnected: boolean };
    };
    expect(okBody.ok).toBe(true);
    expect(okBody.user.id).toBe(user.id);
    expect(okBody.user.telegramConnected).toBe(true);

    const setCookie = okRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain("httponly");
    const cookieToken = setCookie
      .split(";")[0]!
      .slice(`${SESSION_COOKIE_NAME}=`.length);
    const claims = verifySessionToken(
      decodeURIComponent(cookieToken),
      AUTH_SECRET,
      Math.floor((clockMs + 11_000) / 1000),
    );
    expect(claims?.sub).toBe(user.id);

    // Advance clock past 15-minute window -> locked IP can login cleanly
    clockMs += 15 * 60 * 1000 + 20_000;
    const unlockedRes = await handleLoginRequest({
      rawBody: { email: "owner@example.com", password: "CorrectPass123!" },
      clientIp: "203.0.113.10",
      isHttpsRequest: false,
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
      rateLimiter: limiter,
      nowMs: clockMs,
    });
    expect(unlockedRes.status).toBe(200);

    // Logout clears cookie
    const logoutRes = handleLogoutResponse(true);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("Next.js POST /api/auth/login route validates malformed body with 400 cleanly", async () => {
    const req = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ email: "not-an-email", password: "" }),
    });
    const res = await loginRoutePost(req);
    expect(res.status).toBe(400);
  });
});
