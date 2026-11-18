import { NextResponse } from "next/server";
import { loadServerConfig } from "@/infrastructure/config/env";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const config = loadServerConfig();

  return NextResponse.json(
    {
      status: "ok",
      service: "expense-ai",
      timezone: "Asia/Jakarta",
      timestamp: new Date().toISOString(),
      capabilities: {
        databaseConfigured: Boolean(config.databaseUrl),
        telegramConfigured: Boolean(
          config.telegramBotToken && config.telegramWebhookSecret,
        ),
        geminiConfigured: Boolean(config.geminiApiKey),
        whitelistCount: config.allowedTelegramUserIds.length,
      },
    },
    { status: 200 },
  );
}
