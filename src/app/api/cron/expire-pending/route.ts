import { handleExpirePendingCron } from "@/application/receipts/expire-pending";
import { loadServerConfig } from "@/infrastructure/config/env";
import { getPrismaClient } from "@/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const config = loadServerConfig();

  return handleExpirePendingCron({
    requestHeaders: request.headers,
    cronSecret: config.cronSecret,
    databaseConfigured: Boolean(config.databaseUrl),
    getPrisma: getPrismaClient,
  });
}
