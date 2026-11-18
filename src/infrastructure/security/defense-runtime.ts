import { Phase1TelegramUpdateHandler } from "@/application/telegram/phase1-handler";
import { Phase2TelegramUpdateHandler } from "@/application/telegram/phase2-handler";
import type { AppConfig } from "@/infrastructure/config/env";
import { IdempotencyGuard } from "@/infrastructure/security/lru-cache";
import {
  ConcurrencyGuard,
  PWA_LOGIN_RATE_LIMIT,
  SlidingWindowLimiter,
  TELEGRAM_PHOTO_RATE_LIMIT,
  TELEGRAM_TEXT_RATE_LIMIT,
} from "@/infrastructure/security/sliding-window-limiter";
import { TelegramUserWhitelist } from "@/infrastructure/security/whitelist";
import { TelegramHttpClient } from "@/infrastructure/telegram/telegram-http-client";
import { GeminiFinanceService } from "@/infrastructure/ai/gemini-finance-service";
import { NoopFinanceService } from "@/infrastructure/ai/noop-finance-service";
import { getPrismaClient } from "@/infrastructure/db/prisma";
import { expireStalePendingTransactions } from "@/infrastructure/db/transaction-repository";
import { LocalReceiptStorage } from "@/infrastructure/storage/local-receipt-storage";

export const PENDING_RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
const EXPIRY_SWEEP_INTERVAL_MS = 60 * 60 * 1000;

export interface DefenseRuntime {
  readonly idempotency: IdempotencyGuard;
  readonly textRateLimiter: SlidingWindowLimiter;
  readonly photoRateLimiter: SlidingWindowLimiter;
  readonly photoConcurrency: ConcurrencyGuard;
  readonly loginRateLimiter: SlidingWindowLimiter;
}

const globalForDefense = globalThis as unknown as {
  expenseAiDefenseRuntime?: DefenseRuntime;
  expenseAiPendingExpiryTimer?: ReturnType<typeof setInterval>;
};

export function ensurePendingExpiryScheduler(config: AppConfig): void {
  if (config.nodeEnv === "test" || !config.databaseUrl) {
    return;
  }

  if (globalForDefense.expenseAiPendingExpiryTimer) {
    return;
  }

  const timer = setInterval(() => {
    const cutoff = new Date(Date.now() - PENDING_RECEIPT_TTL_MS);
    void expireStalePendingTransactions(getPrismaClient(), cutoff).catch(() => {
      // Background expiry failure should never crash the webhook server
    });
  }, EXPIRY_SWEEP_INTERVAL_MS);

  timer.unref?.();
  globalForDefense.expenseAiPendingExpiryTimer = timer;
}

export function getDefenseRuntime(): DefenseRuntime {
  if (!globalForDefense.expenseAiDefenseRuntime) {
    globalForDefense.expenseAiDefenseRuntime = {
      idempotency: new IdempotencyGuard(1000),
      textRateLimiter: new SlidingWindowLimiter(TELEGRAM_TEXT_RATE_LIMIT),
      photoRateLimiter: new SlidingWindowLimiter(TELEGRAM_PHOTO_RATE_LIMIT),
      photoConcurrency: new ConcurrencyGuard(),
      loginRateLimiter: new SlidingWindowLimiter(PWA_LOGIN_RATE_LIMIT),
    };
  }
  return globalForDefense.expenseAiDefenseRuntime;
}

export function buildWebhookPipelineDeps(config: AppConfig) {
  const runtime = getDefenseRuntime();
  const telegramClient = new TelegramHttpClient(config.telegramBotToken);

  ensurePendingExpiryScheduler(config);

  // Determine which handler to use based on available config
  const usePhase2 = Boolean(config.databaseUrl);

  const aiService = config.geminiApiKey
    ? new GeminiFinanceService({
        apiKey: config.geminiApiKey,
        model: config.geminiModel,
      })
    : new NoopFinanceService();

  const receiptStorage = new LocalReceiptStorage(config.receiptStorageDir);

  const updateHandler = usePhase2
    ? new Phase2TelegramUpdateHandler({
        prisma: getPrismaClient(),
        telegramClient,
        aiService,
        receiptStorage,
        dashboardUrl: config.appBaseUrl,
      })
    : new Phase1TelegramUpdateHandler({
        telegramClient,
        dashboardUrl: config.appBaseUrl,
      });

  return {
    expectedSecret: config.telegramWebhookSecret,
    whitelist: new TelegramUserWhitelist(config.allowedTelegramUserIds),
    idempotency: runtime.idempotency,
    textRateLimiter: runtime.textRateLimiter,
    photoRateLimiter: runtime.photoRateLimiter,
    photoConcurrency: runtime.photoConcurrency,
    telegramClient,
    updateHandler,
  };
}
