import { handleMonthlyReportCron } from "@/application/reports/monthly-report";
import { GeminiFinanceService } from "@/infrastructure/ai/gemini-finance-service";
import { NoopFinanceService } from "@/infrastructure/ai/noop-finance-service";
import { loadServerConfig } from "@/infrastructure/config/env";
import { getPrismaClient } from "@/infrastructure/db/prisma";
import { TelegramHttpClient } from "@/infrastructure/telegram/telegram-http-client";

export const dynamic = "force-dynamic";

async function runMonthlyReport(request: Request): Promise<Response> {
  const config = loadServerConfig();
  const url = new URL(request.url);
  const monthOverride = url.searchParams.get("month");

  return handleMonthlyReportCron({
    requestHeaders: request.headers,
    cronSecret: config.cronSecret,
    databaseConfigured: Boolean(config.databaseUrl),
    getPrisma: getPrismaClient,
    getTelegramClient: () => new TelegramHttpClient(config.telegramBotToken),
    getAiService: () =>
      config.geminiApiKey
        ? new GeminiFinanceService({
            apiKey: config.geminiApiKey,
            model: config.geminiModel,
          })
        : new NoopFinanceService(),
    dashboardUrl: config.appBaseUrl,
    monthOverride,
  });
}

export async function POST(request: Request): Promise<Response> {
  return runMonthlyReport(request);
}

export async function GET(request: Request): Promise<Response> {
  return runMonthlyReport(request);
}
