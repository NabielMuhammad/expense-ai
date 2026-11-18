import { NextResponse } from "next/server";
import type { PrismaClient } from "@/generated/prisma/client";
import { expireStalePendingTransactions } from "@/infrastructure/db/transaction-repository";
import { verifyCronSecret } from "@/infrastructure/security/cron-auth";
import { PENDING_RECEIPT_TTL_MS } from "@/infrastructure/security/defense-runtime";

export interface HandleExpirePendingCronParams {
  readonly requestHeaders: Headers;
  readonly cronSecret: string | null;
  readonly databaseConfigured: boolean;
  readonly getPrisma: () => PrismaClient;
  readonly now?: () => Date;
}

export async function handleExpirePendingCron(
  params: HandleExpirePendingCronParams,
): Promise<Response> {
  if (!verifyCronSecret(params.requestHeaders, params.cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!params.databaseConfigured) {
    return NextResponse.json(
      { error: "Database belum dikonfigurasi" },
      { status: 503 },
    );
  }

  const currentNow = params.now ? params.now() : new Date();
  const cutoff = new Date(currentNow.getTime() - PENDING_RECEIPT_TTL_MS);
  const expiredCount = await expireStalePendingTransactions(
    params.getPrisma(),
    cutoff,
  );

  return NextResponse.json(
    {
      ok: true,
      expiredCount,
      cutoffIso: cutoff.toISOString(),
    },
    { status: 200 },
  );
}
