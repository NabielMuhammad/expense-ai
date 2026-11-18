import { describe, expect, it, vi } from "vitest";
import {
  processTelegramWebhook,
  type WebhookPipelineDeps,
} from "@/application/telegram/process-telegram-webhook";
import type { ITelegramUpdateHandler } from "@/application/telegram/webhook-handler";
import type { ITelegramClient } from "@/domain/ports/telegram-client";
import { IdempotencyGuard } from "@/infrastructure/security/lru-cache";
import {
  ConcurrencyGuard,
  SlidingWindowLimiter,
  TELEGRAM_PHOTO_RATE_LIMIT,
  TELEGRAM_TEXT_RATE_LIMIT,
} from "@/infrastructure/security/sliding-window-limiter";
import { TelegramUserWhitelist } from "@/infrastructure/security/whitelist";

const VALID_SECRET = "super-secret-webhook-token";
const ALLOWED_USER_ID = 11223344;

function createMockTelegramClient(): ITelegramClient & {
  sendMessageMock: ReturnType<typeof vi.fn>;
  answerCallbackQueryMock: ReturnType<typeof vi.fn>;
} {
  const sendMessageMock = vi.fn().mockResolvedValue({ messageId: 99 });
  const answerCallbackQueryMock = vi.fn().mockResolvedValue(undefined);

  return {
    sendMessageMock,
    answerCallbackQueryMock,
    sendChatAction: vi.fn().mockResolvedValue(undefined),
    sendMessage: sendMessageMock,
    editMessageText: vi.fn().mockResolvedValue(undefined),
    answerCallbackQuery: answerCallbackQueryMock,
    downloadFile: vi.fn(),
    setMyCommands: vi.fn().mockResolvedValue(undefined),
    setChatMenuButton: vi.fn().mockResolvedValue(undefined),
  };
}

function createMockHandler(): ITelegramUpdateHandler & {
  handleTextMock: ReturnType<typeof vi.fn>;
  handlePhotoMock: ReturnType<typeof vi.fn>;
  handleCallbackMock: ReturnType<typeof vi.fn>;
} {
  const handleTextMock = vi.fn().mockResolvedValue(undefined);
  const handlePhotoMock = vi.fn().mockResolvedValue(undefined);
  const handleCallbackMock = vi.fn().mockResolvedValue(undefined);

  return {
    handleTextMock,
    handlePhotoMock,
    handleCallbackMock,
    handleText: handleTextMock,
    handlePhoto: handlePhotoMock,
    handleCallback: handleCallbackMock,
  };
}

function createDeps(overrides?: Partial<WebhookPipelineDeps>) {
  const telegramClient = createMockTelegramClient();
  const updateHandler = createMockHandler();

  const deps: WebhookPipelineDeps = {
    expectedSecret: VALID_SECRET,
    whitelist: new TelegramUserWhitelist([ALLOWED_USER_ID]),
    idempotency: new IdempotencyGuard(1000),
    textRateLimiter: new SlidingWindowLimiter(TELEGRAM_TEXT_RATE_LIMIT),
    photoRateLimiter: new SlidingWindowLimiter(TELEGRAM_PHOTO_RATE_LIMIT),
    photoConcurrency: new ConcurrencyGuard(),
    telegramClient,
    updateHandler,
    now: () => 1_700_000_000_000,
    ...overrides,
  };

  return { deps, telegramClient, updateHandler };
}

function makeTextUpdate(params: {
  updateId: number;
  userId?: number;
  text?: string;
}): string {
  return JSON.stringify({
    update_id: params.updateId,
    message: {
      message_id: params.updateId * 10,
      from: { id: params.userId ?? ALLOWED_USER_ID, username: "budisantoso" },
      chat: { id: params.userId ?? ALLOWED_USER_ID, type: "private" },
      date: 1700000000,
      text: params.text ?? "ayam geprek 25rb",
    },
  });
}

describe("5-Layer Telegram Webhook Defense Pipeline (PRD Section 11 & AC #5-#7)", () => {
  it("AC #5 (Bombing Test): 500 requests without valid secret return 500x 401 and 0 handler/Telegram calls", async () => {
    const { deps, telegramClient, updateHandler } = createDeps();
    const body = makeTextUpdate({ updateId: 1 });

    for (let i = 0; i < 500; i += 1) {
      const res = await processTelegramWebhook(
        { secretTokenHeader: i % 2 === 0 ? undefined : "wrong-token", rawBody: body },
        deps,
      );
      expect(res.httpStatus).toBe(401);
      expect(res.decision).toBe("REJECTED_UNAUTHORIZED_SECRET");
    }

    expect(updateHandler.handleTextMock).not.toHaveBeenCalled();
    expect(telegramClient.sendMessageMock).not.toHaveBeenCalled();
  });

  it("Layer 2 (Silent Drop): non-whitelisted user gets 200 OK with 0 handler/Telegram replies", async () => {
    const { deps, telegramClient, updateHandler } = createDeps();
    const res = await processTelegramWebhook(
      {
        secretTokenHeader: VALID_SECRET,
        rawBody: makeTextUpdate({ updateId: 50, userId: 99999999 }),
      },
      deps,
    );

    expect(res.httpStatus).toBe(200);
    expect(res.decision).toBe("SILENT_DROP_UNWHITELISTED");
    expect(updateHandler.handleTextMock).not.toHaveBeenCalled();
    expect(telegramClient.sendMessageMock).not.toHaveBeenCalled();
  });

  it("AC #7 (Idempotency): duplicate update_id executes handler exactly once", async () => {
    const { deps, updateHandler } = createDeps();
    const body = makeTextUpdate({ updateId: 777 });

    const first = await processTelegramWebhook(
      { secretTokenHeader: VALID_SECRET, rawBody: body },
      deps,
    );
    const second = await processTelegramWebhook(
      { secretTokenHeader: VALID_SECRET, rawBody: body },
      deps,
    );

    expect(first.decision).toBe("PROCESSED_TEXT");
    expect(second.httpStatus).toBe(200);
    expect(second.decision).toBe("DROPPED_DUPLICATE_UPDATE");
    expect(updateHandler.handleTextMock).toHaveBeenCalledTimes(1);
  });

  it("AC #6 (Flood Test): 30 sequential requests process 10, send 1 cooldown notice, and drop 19 silently", async () => {
    let clock = 1_700_000_000_000;
    const { deps, telegramClient, updateHandler } = createDeps({
      now: () => clock,
    });

    const decisions: string[] = [];
    for (let i = 1; i <= 30; i += 1) {
      clock += 200; // 30 messages within 6 seconds
      const res = await processTelegramWebhook(
        {
          secretTokenHeader: VALID_SECRET,
          rawBody: makeTextUpdate({ updateId: 100 + i }),
        },
        deps,
      );
      expect(res.httpStatus).toBe(200);
      decisions.push(res.decision);
    }

    expect(decisions.filter((d) => d === "PROCESSED_TEXT")).toHaveLength(10);
    expect(
      decisions.filter((d) => d === "RATE_LIMITED_COOLDOWN_SENT"),
    ).toHaveLength(1);
    expect(
      decisions.filter((d) => d === "RATE_LIMITED_SILENT_DROP"),
    ).toHaveLength(19);
    expect(updateHandler.handleTextMock).toHaveBeenCalledTimes(10);
    expect(telegramClient.sendMessageMock).toHaveBeenCalledTimes(1);
  });

  it("Layer 4 & 5 (Photo limit, concurrency=1, and optimal variant selection)", async () => {
    let resolveInFlight!: () => void;
    const inFlightGate = new Promise<void>((resolve) => {
      resolveInFlight = resolve;
    });

    const { deps, updateHandler, telegramClient } = createDeps();
    updateHandler.handlePhotoMock.mockImplementationOnce(() => inFlightGate);

    const makePhotoUpdate = (updateId: number) =>
      JSON.stringify({
        update_id: updateId,
        message: {
          message_id: updateId,
          from: { id: ALLOWED_USER_ID },
          chat: { id: ALLOWED_USER_ID, type: "private" },
          date: 1700000000,
          photo: [
            { file_id: "small", file_unique_id: "s1", width: 320, height: 240, file_size: 20_000 },
            { file_id: "optimal", file_unique_id: "m1", width: 1280, height: 960, file_size: 350_000 },
            { file_id: "huge", file_unique_id: "l1", width: 2560, height: 1920, file_size: 3_000_000 },
          ],
        },
      });

    const p1 = processTelegramWebhook(
      { secretTokenHeader: VALID_SECRET, rawBody: makePhotoUpdate(1) },
      deps,
    );
    const p2 = await processTelegramWebhook(
      { secretTokenHeader: VALID_SECRET, rawBody: makePhotoUpdate(2) },
      deps,
    );

    expect(p2.decision).toBe("PHOTO_CONCURRENCY_BUSY");
    expect(telegramClient.sendMessageMock).toHaveBeenCalledTimes(1);

    resolveInFlight();
    const res1 = await p1;
    expect(res1.decision).toBe("PROCESSED_PHOTO");
    expect(updateHandler.handlePhotoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        photo: expect.objectContaining({ file_id: "optimal" }),
      }),
    );

    // 3rd photo allowed (since p2 was counted in limiter before concurrency check -> 4th fails rate limit)
    await processTelegramWebhook(
      { secretTokenHeader: VALID_SECRET, rawBody: makePhotoUpdate(3) },
      deps,
    );
    const p4 = await processTelegramWebhook(
      { secretTokenHeader: VALID_SECRET, rawBody: makePhotoUpdate(4) },
      deps,
    );
    expect(p4.decision).toBe("RATE_LIMITED_COOLDOWN_SENT");
  });

  it("Layer 5 Guardrails: rejects >500 chars and raw message.document before handler", async () => {
    const { deps, telegramClient, updateHandler } = createDeps();

    const longTextRes = await processTelegramWebhook(
      {
        secretTokenHeader: VALID_SECRET,
        rawBody: makeTextUpdate({ updateId: 1, text: "a".repeat(501) }),
      },
      deps,
    );
    expect(longTextRes.decision).toBe("REJECTED_PAYLOAD_GUARDRAIL");

    const docRes = await processTelegramWebhook(
      {
        secretTokenHeader: VALID_SECRET,
        rawBody: JSON.stringify({
          update_id: 2,
          message: {
            message_id: 2,
            from: { id: ALLOWED_USER_ID },
            chat: { id: ALLOWED_USER_ID, type: "private" },
            date: 1700000000,
            document: {
              file_id: "doc1",
              file_unique_id: "d1",
              file_name: "struk.pdf",
              mime_type: "application/pdf",
            },
          },
        }),
      },
      deps,
    );
    expect(docRes.decision).toBe("REJECTED_PAYLOAD_GUARDRAIL");
    expect(updateHandler.handleTextMock).not.toHaveBeenCalled();
    expect(updateHandler.handlePhotoMock).not.toHaveBeenCalled();
    expect(telegramClient.sendMessageMock).toHaveBeenCalledTimes(2);
  });
});
