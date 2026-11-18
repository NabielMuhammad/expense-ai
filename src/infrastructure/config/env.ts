import { z } from "zod";

const ServerEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().optional(),
  AUTH_SESSION_SECRET: z.string().optional(),
  DASHBOARD_ADMIN_EMAIL: z.string().optional(),
  DASHBOARD_ADMIN_PASSWORD: z.string().optional(),
  DASHBOARD_ADMIN_NAME: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  ALLOWED_TELEGRAM_USER_IDS: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash"),
  RECEIPT_STORAGE_DIR: z.string().default("./storage/receipts"),
  CRON_SECRET: z.string().optional(),
});

export interface AppConfig {
  readonly nodeEnv: "development" | "test" | "production";
  readonly appBaseUrl: string;
  readonly databaseUrl: string | null;
  readonly authSessionSecret: string | null;
  readonly dashboardAdminEmail: string | null;
  readonly dashboardAdminPassword: string | null;
  readonly dashboardAdminName: string;
  readonly telegramBotToken: string | null;
  readonly telegramWebhookSecret: string | null;
  readonly allowedTelegramUserIds: readonly number[];
  readonly geminiApiKey: string | null;
  readonly geminiModel: string;
  readonly receiptStorageDir: string;
  readonly cronSecret: string | null;
}

export function parseAllowedTelegramUserIds(raw: string | undefined): number[] {
  if (!raw || raw.trim() === "") {
    return [];
  }

  const ids: number[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        ids.push(parsed);
      }
    }
  }
  return Array.from(new Set(ids));
}

export function loadServerConfig(
  source: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const parsed = ServerEnvSchema.parse(source);

  const normalizeOptional = (val: string | undefined): string | null => {
    const trimmed = val?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  };

  const isVercel = source["VERCEL"] === "1";
  const rawVercelUrl = normalizeOptional(source["VERCEL_URL"]);
  const resolvedAppBaseUrl =
    source["APP_BASE_URL"]?.trim()
      ? parsed.APP_BASE_URL
      : isVercel && rawVercelUrl
        ? `https://${rawVercelUrl.replace(/^https?:\/\//, "")}`
        : parsed.APP_BASE_URL;

  const resolvedReceiptDir =
    isVercel &&
    (!source["RECEIPT_STORAGE_DIR"]?.trim() ||
      parsed.RECEIPT_STORAGE_DIR === "./storage/receipts")
      ? "/tmp/receipts"
      : parsed.RECEIPT_STORAGE_DIR;

  return {
    nodeEnv: parsed.NODE_ENV,
    appBaseUrl: resolvedAppBaseUrl.replace(/\/+$/, ""),
    databaseUrl: normalizeOptional(parsed.DATABASE_URL),
    authSessionSecret: normalizeOptional(parsed.AUTH_SESSION_SECRET),
    dashboardAdminEmail: normalizeOptional(parsed.DASHBOARD_ADMIN_EMAIL),
    dashboardAdminPassword: normalizeOptional(parsed.DASHBOARD_ADMIN_PASSWORD),
    dashboardAdminName: normalizeOptional(parsed.DASHBOARD_ADMIN_NAME) ?? "Owner",
    telegramBotToken: normalizeOptional(parsed.TELEGRAM_BOT_TOKEN),
    telegramWebhookSecret: normalizeOptional(parsed.TELEGRAM_WEBHOOK_SECRET),
    allowedTelegramUserIds: parseAllowedTelegramUserIds(
      parsed.ALLOWED_TELEGRAM_USER_IDS,
    ),
    geminiApiKey: normalizeOptional(parsed.GEMINI_API_KEY),
    geminiModel: parsed.GEMINI_MODEL,
    receiptStorageDir: resolvedReceiptDir,
    cronSecret: normalizeOptional(parsed.CRON_SECRET),
  };
}
