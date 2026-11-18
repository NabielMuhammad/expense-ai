import { NextResponse } from "next/server";
import { z } from "zod";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { verifyPassword } from "@/infrastructure/auth/password-hash";
import {
  DEFAULT_SESSION_TTL_SECONDS,
  SESSION_COOKIE_NAME,
  authenticateRequestFromHeaders,
  signSessionToken,
} from "@/infrastructure/auth/jwt-session";
import type { SlidingWindowLimiter } from "@/infrastructure/security/sliding-window-limiter";

const LoginBodySchema = z.object({
  email: z.string().trim().toLowerCase().email("Format email tidak valid"),
  password: z.string().min(1, "Kata sandi wajib diisi"),
});

export interface AuthUserProfile {
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  readonly telegramConnected: boolean;
  readonly telegramUsername: string | null;
  readonly timezone: string;
  readonly currency: string;
  readonly monthlyReportEnabled: boolean;
  readonly budgetAlertEnabled: boolean;
}

export function toAuthUserProfile(user: User): AuthUserProfile {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    telegramConnected: user.telegramUserId !== null,
    telegramUsername: user.telegramUsername,
    timezone: user.timezone,
    currency: user.currency,
    monthlyReportEnabled: user.monthlyReportEnabled,
    budgetAlertEnabled: user.budgetAlertEnabled,
  };
}

export function formatRetryCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export interface HandleLoginParams {
  readonly rawBody: unknown;
  readonly clientIp: string;
  readonly isHttpsRequest: boolean;
  readonly authSessionSecret: string | null;
  readonly databaseConfigured: boolean;
  readonly getPrisma: () => PrismaClient;
  readonly rateLimiter: SlidingWindowLimiter;
  readonly nowMs?: number;
}

export async function handleLoginRequest(
  params: HandleLoginParams,
): Promise<Response> {
  const nowMs = params.nowMs ?? Date.now();
  const ipKey = `login:${params.clientIp}`;

  const preCheck = params.rateLimiter.peek(ipKey, nowMs);
  if (!preCheck.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak percobaan. Coba lagi dalam ${formatRetryCountdown(preCheck.retryAfterSeconds)}`,
        retryAfterSeconds: preCheck.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(preCheck.retryAfterSeconds),
        },
      },
    );
  }

  const parsed = LoginBodySchema.safeParse(params.rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Email atau kata sandi tidak valid.",
      },
      { status: 400 },
    );
  }

  if (!params.databaseConfigured || !params.authSessionSecret) {
    return NextResponse.json(
      { error: "Layanan autentikasi atau database belum dikonfigurasi." },
      { status: 503 },
    );
  }

  if (params.authSessionSecret.length < 16) {
    return NextResponse.json(
      { error: "AUTH_SESSION_SECRET minimal 16 karakter diperlukan." },
      { status: 503 },
    );
  }

  const prisma = params.getPrisma();
  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email },
  });

  const passwordValid =
    user !== null &&
    verifyPassword(parsed.data.password, user.passwordHash);

  if (!user || !passwordValid) {
    const attempt = params.rateLimiter.consume(ipKey, nowMs);
    if (!attempt.allowed) {
      return NextResponse.json(
        {
          error: `Terlalu banyak percobaan. Coba lagi dalam ${formatRetryCountdown(attempt.retryAfterSeconds)}`,
          retryAfterSeconds: attempt.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(attempt.retryAfterSeconds),
          },
        },
      );
    }

    return NextResponse.json(
      {
        error: "Email atau kata sandi salah.",
        remainingAttempts: attempt.remaining,
      },
      { status: 401 },
    );
  }

  params.rateLimiter.reset(ipKey);

  const token = signSessionToken(
    {
      userId: user.id,
      email: user.email ?? undefined,
      name: user.name,
      ttlSeconds: DEFAULT_SESSION_TTL_SECONDS,
      nowSeconds: Math.floor(nowMs / 1000),
    },
    params.authSessionSecret,
  );

  const response = NextResponse.json(
    {
      ok: true,
      user: toAuthUserProfile(user),
    },
    { status: 200 },
  );

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: params.isHttpsRequest,
    maxAge: DEFAULT_SESSION_TTL_SECONDS,
  });

  return response;
}

export function handleLogoutResponse(isHttpsRequest: boolean): Response {
  const response = NextResponse.json({ ok: true }, { status: 200 });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isHttpsRequest,
    maxAge: 0,
  });
  return response;
}

export async function authenticateApiRequest(params: {
  readonly requestHeaders: Headers;
  readonly authSessionSecret: string | null;
  readonly databaseConfigured: boolean;
  readonly getPrisma: () => PrismaClient;
}): Promise<{ ok: true; user: User } | { ok: false; response: Response }> {
  const claims = authenticateRequestFromHeaders(
    params.requestHeaders,
    params.authSessionSecret,
  );
  if (!claims) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  if (!params.databaseConfigured) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Database belum dikonfigurasi." },
        { status: 503 },
      ),
    };
  }

  const user = await params.getPrisma().user.findUnique({
    where: { id: claims.sub },
  });
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { ok: true, user };
}
