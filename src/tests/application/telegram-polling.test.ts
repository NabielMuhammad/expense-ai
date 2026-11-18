import { describe, expect, it, vi } from "vitest";
import {
  clearTelegramWebhook,
  dispatchTelegramUpdate,
  pollTelegramUpdatesOnce,
} from "@/application/telegram/polling-runner";
import type { WebhookPipelineDeps } from "@/application/telegram/process-telegram-webhook";
import { IdempotencyGuard } from "@/infrastructure/security/lru-cache";
import {
  ConcurrencyGuard,
  SlidingWindowLimiter,
  TELEGRAM_PHOTO_RATE_LIMIT,
  TELEGRAM_TEXT_RATE_LIMIT,
} from "@/infrastructure/security/sliding-window-limiter";
import { TelegramUserWhitelist } from "@/infrastructure/security/whitelist";

describe("Telegram Local Polling Runner", () => {
  it("clears existing webhook without dropping pending updates before starting polling", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: true }),
    })) as unknown as typeof fetch;

    const cleared = await clearTelegramWebhook("bot-token-123", fetchMock);
    expect(cleared).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.telegram.org/botbot-token-123/deleteWebhook?drop_pending_updates=false",
      { method: "POST" },
    );
  });

  it("forwards polled updates to local Next.js webhook with x-telegram-bot-api-secret-token and advances offset", async () => {
    const calls: Array<{ url: string; headers?: Record<string, string>; body?: string }> =
      [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        headers: init?.headers as Record<string, string> | undefined,
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (url.endsWith("/getUpdates")) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: [
              {
                update_id: 500,
                message: {
                  message_id: 10,
                  from: { id: 123456, is_bot: false, first_name: "Owner" },
                  chat: { id: 123456, type: "private" },
                  date: 1794300000,
                  text: "kopi 18rb",
                },
              },
              {
                update_id: 501,
                message: {
                  message_id: 11,
                  from: { id: 123456, is_bot: false, first_name: "Owner" },
                  chat: { id: 123456, type: "private" },
                  date: 1794300001,
                  text: "/today",
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const step = await pollTelegramUpdatesOnce(0, {
      botToken: "bot-token-123",
      webhookSecret: "secret-xyz",
      localOrigin: "http://127.0.0.1:3000",
      pollTimeoutSeconds: 10,
      fetchImpl: fetchMock,
      onLog: vi.fn(),
    });

    expect(step.processedCount).toBe(2);
    expect(step.nextOffset).toBe(502);
    expect(step.transport).toBe("http");
    expect(calls[1]?.url).toBe("http://127.0.0.1:3000/api/telegram/webhook");
    expect(calls[1]?.headers?.["x-telegram-bot-api-secret-token"]).toBe(
      "secret-xyz",
    );
  });

  it("falls back seamlessly to in-process webhook pipeline if localhost HTTP server is offline", async () => {
    const offlineFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const handleTextMock = vi.fn(async () => {});
    const deps: WebhookPipelineDeps = {
      expectedSecret: "secret-xyz",
      whitelist: new TelegramUserWhitelist([123456]),
      idempotency: new IdempotencyGuard(100),
      textRateLimiter: new SlidingWindowLimiter(TELEGRAM_TEXT_RATE_LIMIT),
      photoRateLimiter: new SlidingWindowLimiter(TELEGRAM_PHOTO_RATE_LIMIT),
      photoConcurrency: new ConcurrencyGuard(),
      telegramClient: {
        sendChatAction: vi.fn(async () => {}),
        sendMessage: vi.fn(async () => null),
        editMessageText: vi.fn(async () => {}),
        answerCallbackQuery: vi.fn(async () => {}),
        downloadFile: vi.fn(),
        setMyCommands: vi.fn(async () => {}),
        setChatMenuButton: vi.fn(async () => {}),
      },
      updateHandler: {
        handleText: handleTextMock,
        handlePhoto: vi.fn(async () => {}),
        handleCallback: vi.fn(async () => {}),
      },
    };

    const rawUpdate = JSON.stringify({
      update_id: 777,
      message: {
        message_id: 1,
        from: { id: 123456, is_bot: false, first_name: "Owner" },
        chat: { id: 123456, type: "private" },
        date: 1794300000,
        text: "bakso 20rb",
      },
    });

    const outcome = await dispatchTelegramUpdate(rawUpdate, {
      webhookSecret: "secret-xyz",
      localOrigin: "http://127.0.0.1:3000",
      fetchImpl: offlineFetch,
      createInProcessDeps: () => deps,
    });

    expect(outcome.transport).toBe("in-process");
    expect(outcome.result.httpStatus).toBe(200);
    expect(handleTextMock).toHaveBeenCalledTimes(1);
  });
});
