import { handleLoginRequest } from "@/application/auth/auth-service";
import { extractClientIp } from "@/infrastructure/auth/client-ip";
import { loadServerConfig } from "@/infrastructure/config/env";
import { getPrismaClient } from "@/infrastructure/db/prisma";
import { getDefenseRuntime } from "@/infrastructure/security/defense-runtime";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const config = loadServerConfig();
  const runtime = getDefenseRuntime();
  const rawBody = await request.json().catch(() => null);

  const isHttps =
    request.url.startsWith("https://") ||
    request.headers.get("x-forwarded-proto") === "https";

  return handleLoginRequest({
    rawBody,
    clientIp: extractClientIp(request.headers),
    isHttpsRequest: isHttps,
    authSessionSecret: config.authSessionSecret,
    databaseConfigured: Boolean(config.databaseUrl),
    getPrisma: getPrismaClient,
    rateLimiter: runtime.loginRateLimiter,
  });
}
