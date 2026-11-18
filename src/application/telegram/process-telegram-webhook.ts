import type { ITelegramClient } from "@/domain/ports/telegram-client";
import type { ITelegramUpdateHandler } from "@/application/telegram/webhook-handler";
import { IdempotencyGuard } from "@/infrastructure/security/lru-cache";
import { validateTelegramMessagePayload } from "@/infrastructure/security/payload-guardrails";
import { verifyTelegramSecretToken } from "@/infrastructure/security/secret-token";
import {
  ConcurrencyGuard,
  SlidingWindowLimiter,
} from "@/infrastructure/security/sliding-window-limiter";
import { TelegramUserWhitelist } from "@/infrastructure/security/whitelist";
import {
  TelegramUpdateSchema,
  type TelegramMessage,
} from "@/infrastructure/telegram/telegram-schemas";

export type WebhookDecision =
  | "REJECTED_UNAUTHORIZED_SECRET"
  | "INVALID_JSON"
  | "INVALID_PAYLOAD"
  | "SILENT_DROP_UNWHITELISTED"
  | "DROPPED_DUPLICATE_UPDATE"
  | "RATE_LIMITED_COOLDOWN_SENT"
  | "RATE_LIMITED_SILENT_DROP"
  | "PHOTO_CONCURRENCY_BUSY"
  | "REJECTED_PAYLOAD_GUARDRAIL"
  | "PROCESSED_TEXT"
  | "PROCESSED_PHOTO"
  | "PROCESSED_CALLBACK"
  | "IGNORED_UPDATE_TYPE";

export interface ProcessWebhookResult {
  readonly httpStatus: 200 | 400 | 401;
  readonly body: Record<string, unknown>;
  readonly decision: WebhookDecision;
}

export interface WebhookPipelineDeps {
  readonly expectedSecret: string | null;
  readonly whitelist: TelegramUserWhitelist;
  readonly idempotency: IdempotencyGuard;
  readonly textRateLimiter: SlidingWindowLimiter;
  readonly photoRateLimiter: SlidingWindowLimiter;
  readonly photoConcurrency: ConcurrencyGuard;
  readonly telegramClient: ITelegramClient;
  readonly updateHandler: ITelegramUpdateHandler;
  readonly now?: () => number;
}

export interface WebhookHttpInput {
  readonly secretTokenHeader: string | null | undefined;
  readonly rawBody: string;
}

function extractActor(update: {
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
  callback_query?: { from: { id: number; username?: string } };
}): { userId: number | null; chatId: number | null; username: string | null } {
  if (update.message) {
    return {
      userId: update.message.from?.id ?? null,
      chatId: update.message.chat.id,
      username: update.message.from?.username ?? null,
    };
  }
  if (update.callback_query) {
    return {
      userId: update.callback_query.from.id,
      chatId: null,
      username: update.callback_query.from.username ?? null,
    };
  }
  if (update.edited_message) {
    return {
      userId: update.edited_message.from?.id ?? null,
      chatId: update.edited_message.chat.id,
      username: update.edited_message.from?.username ?? null,
    };
  }
  return { userId: null, chatId: null, username: null };
}

/**
 * Orchestrates the 5-Layer Defense Pipeline (PRD Section 11) before any
 * application logic, database query, or Gemini API call executes.
 */
export async function processTelegramWebhook(
  input: WebhookHttpInput,
  deps: WebhookPipelineDeps,
): Promise<ProcessWebhookResult> {
  // Layer 1: Webhook Origin Authentication (before JSON parse / DB / AI)
  if (!verifyTelegramSecretToken(input.secretTokenHeader, deps.expectedSecret)) {
    return {
      httpStatus: 401,
      body: { error: "Unauthorized" },
      decision: "REJECTED_UNAUTHORIZED_SECRET",
    };
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(input.rawBody);
  } catch {
    return {
      httpStatus: 400,
      body: { error: "Invalid JSON" },
      decision: "INVALID_JSON",
    };
  }

  const parsedUpdate = TelegramUpdateSchema.safeParse(rawJson);
  if (!parsedUpdate.success) {
    return {
      httpStatus: 400,
      body: { error: "Invalid update payload" },
      decision: "INVALID_PAYLOAD",
    };
  }

  const update = parsedUpdate.data;
  const actor = extractActor(update);

  // Layer 2: Zero-DB In-Memory Whitelist + Silent Drop
  if (!deps.whitelist.isAllowed(actor.userId) || actor.userId === null) {
    return {
      httpStatus: 200,
      body: { ok: true },
      decision: "SILENT_DROP_UNWHITELISTED",
    };
  }

  const nowMs = deps.now ? deps.now() : Date.now();

  // Layer 3: In-Memory Idempotency Lock
  const idempotencyKey = `update:${update.update_id}`;
  if (!deps.idempotency.tryClaim(idempotencyKey, nowMs)) {
    return {
      httpStatus: 200,
      body: { ok: true },
      decision: "DROPPED_DUPLICATE_UPDATE",
    };
  }

  // Handle callback_query interactions
  if (update.callback_query) {
    const rateCheck = deps.textRateLimiter.consume(
      `tg:cb:${actor.userId}`,
      nowMs,
    );
    if (!rateCheck.allowed) {
      if (rateCheck.shouldSendCooldownNotice) {
        await deps.telegramClient.answerCallbackQuery(
          update.callback_query.id,
          `Terlalu cepat. Coba lagi dalam ${rateCheck.retryAfterSeconds} detik.`,
        );
        return {
          httpStatus: 200,
          body: { ok: true },
          decision: "RATE_LIMITED_COOLDOWN_SENT",
        };
      }
      return {
        httpStatus: 200,
        body: { ok: true },
        decision: "RATE_LIMITED_SILENT_DROP",
      };
    }

    await deps.updateHandler.handleCallback({
      updateId: update.update_id,
      callbackQueryId: update.callback_query.id,
      chatId: update.callback_query.message?.chat.id ?? null,
      messageId: update.callback_query.message?.message_id ?? null,
      telegramUserId: actor.userId,
      data: update.callback_query.data ?? "",
    });

    return {
      httpStatus: 200,
      body: { ok: true },
      decision: "PROCESSED_CALLBACK",
    };
  }

  const message = update.message;
  if (!message) {
    return {
      httpStatus: 200,
      body: { ok: true },
      decision: "IGNORED_UPDATE_TYPE",
    };
  }

  const userKey = `tg:user:${actor.userId}`;
  const isPhotoMessage = Boolean(message.photo && message.photo.length > 0);

  // Layer 4: Sliding Window Rate Limiter (Photo vs Text)
  if (isPhotoMessage) {
    const photoRateCheck = deps.photoRateLimiter.consume(userKey, nowMs);
    if (!photoRateCheck.allowed) {
      if (photoRateCheck.shouldSendCooldownNotice) {
        await deps.telegramClient.sendMessage({
          chatId: message.chat.id,
          text: `⏳ <b>Batas pemindaian struk tercapai</b>\nMaksimal 3 foto struk per menit. Tunggu sekitar <b>${photoRateCheck.retryAfterSeconds} detik</b> lagi ya.`,
        });
        return {
          httpStatus: 200,
          body: { ok: true },
          decision: "RATE_LIMITED_COOLDOWN_SENT",
        };
      }
      return {
        httpStatus: 200,
        body: { ok: true },
        decision: "RATE_LIMITED_SILENT_DROP",
      };
    }
  } else {
    const textRateCheck = deps.textRateLimiter.consume(userKey, nowMs);
    if (!textRateCheck.allowed) {
      if (textRateCheck.shouldSendCooldownNotice) {
        await deps.telegramClient.sendMessage({
          chatId: message.chat.id,
          text: `⏳ <b>Sebentar ya, pesan terlalu cepat</b>\nTunggu sekitar <b>${textRateCheck.retryAfterSeconds} detik</b> sebelum mengirim pesan berikutnya.`,
        });
        return {
          httpStatus: 200,
          body: { ok: true },
          decision: "RATE_LIMITED_COOLDOWN_SENT",
        };
      }
      return {
        httpStatus: 200,
        body: { ok: true },
        decision: "RATE_LIMITED_SILENT_DROP",
      };
    }
  }

  // Layer 5: Payload & Token Exhaustion Guardrails
  const payloadValidation = validateTelegramMessagePayload(message);
  if (!payloadValidation.ok) {
    await deps.telegramClient.sendMessage({
      chatId: message.chat.id,
      text: payloadValidation.replyHtml,
    });
    return {
      httpStatus: 200,
      body: { ok: true },
      decision: "REJECTED_PAYLOAD_GUARDRAIL",
    };
  }

  if (payloadValidation.kind === "PHOTO") {
    if (!deps.photoConcurrency.tryAcquire(userKey)) {
      await deps.telegramClient.sendMessage({
        chatId: message.chat.id,
        text: "⏳ Struk sebelumnya masih diproses. Tunggu sebentar sampai selesai ya.",
      });
      return {
        httpStatus: 200,
        body: { ok: true },
        decision: "PHOTO_CONCURRENCY_BUSY",
      };
    }

    try {
      await deps.updateHandler.handlePhoto({
        updateId: update.update_id,
        messageId: message.message_id,
        chatId: message.chat.id,
        telegramUserId: actor.userId,
        telegramUsername: actor.username,
        photo: payloadValidation.photo,
        caption: payloadValidation.caption,
      });
    } finally {
      deps.photoConcurrency.release(userKey);
    }

    return {
      httpStatus: 200,
      body: { ok: true },
      decision: "PROCESSED_PHOTO",
    };
  }

  await deps.updateHandler.handleText({
    updateId: update.update_id,
    messageId: message.message_id,
    chatId: message.chat.id,
    telegramUserId: actor.userId,
    telegramUsername: actor.username,
    text: payloadValidation.text,
  });

  return {
    httpStatus: 200,
    body: { ok: true },
    decision: "PROCESSED_TEXT",
  };
}
