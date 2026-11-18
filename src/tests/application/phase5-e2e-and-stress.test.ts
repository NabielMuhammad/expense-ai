import { describe, expect, it, vi } from "vitest";
import { handleMonthlyReportCron } from "@/application/reports/monthly-report";
import { Phase2TelegramUpdateHandler } from "@/application/telegram/phase2-handler";
import { processTelegramWebhook } from "@/application/telegram/process-telegram-webhook";
import { formatIdr } from "@/domain/money/idr";
import type {
  ExtractedReceiptResult,
  IAiFinanceService,
  ParsedMessageResult,
} from "@/domain/ports/ai-finance-service";
import type { IReceiptStorage } from "@/domain/ports/receipt-storage";
import type {
  ITelegramClient,
  SendMessageOptions,
} from "@/domain/ports/telegram-client";
import { getOverviewPayload } from "@/application/dashboard/dashboard-service";
import { IdempotencyGuard } from "@/infrastructure/security/lru-cache";
import {
  ConcurrencyGuard,
  SlidingWindowLimiter,
  TELEGRAM_PHOTO_RATE_LIMIT,
  TELEGRAM_TEXT_RATE_LIMIT,
} from "@/infrastructure/security/sliding-window-limiter";
import { TelegramUserWhitelist } from "@/infrastructure/security/whitelist";
import { createInMemoryPrismaHarness } from "@/tests/helpers/in-memory-prisma";

interface SentTelegramMessage extends SendMessageOptions {
  readonly sentMessageId: number;
}

function createFakeTelegramClient() {
  let nextMessageId = 5000;
  const sentMessages: SentTelegramMessage[] = [];
  const editedMessages: Array<{
    chatId: number | string;
    messageId: number;
    text: string;
  }> = [];
  const answeredCallbacks: string[] = [];

  const client: ITelegramClient = {
    sendChatAction: vi.fn(async () => {}),
    sendMessage: vi.fn(async (params: SendMessageOptions) => {
      const id = nextMessageId++;
      sentMessages.push({ ...params, sentMessageId: id });
      return { messageId: id };
    }),
    editMessageText: vi.fn(async (params) => {
      editedMessages.push({
        chatId: params.chatId,
        messageId: params.messageId,
        text: params.text,
      });
    }),
    answerCallbackQuery: vi.fn(async (callbackQueryId: string) => {
      answeredCallbacks.push(callbackQueryId);
    }),
    downloadFile: vi.fn(async () => ({
      buffer: Buffer.from([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
        0x00, 0x00, 0xff, 0xd9,
      ]),
      filePath: "photos/receipt.jpg",
      mimeType: "image/jpeg",
    })),
    setMyCommands: vi.fn(async () => {}),
    setChatMenuButton: vi.fn(async () => {}),
  };

  return { client, sentMessages, editedMessages, answeredCallbacks };
}

function createFakeReceiptStorage(): IReceiptStorage {
  const store = new Map<string, Buffer>();
  return {
    savePrivateReceipt: vi.fn(async ({ userId, transactionId, buffer, mimeType }) => {
      const rel = `${userId}/${transactionId}.jpg`;
      store.set(rel, buffer);
      return {
        relativePath: rel,
        sizeBytes: buffer.byteLength,
        mimeType,
      };
    }),
    readPrivateReceipt: vi.fn(async (rel) => store.get(rel) ?? Buffer.from([0xff, 0xd8])),
    deletePrivateReceipt: vi.fn(async (rel) => {
      store.delete(rel);
    }),
  };
}

describe("Phase 5 — Budget Alerts, AI Q&A, Monthly Cron, E2E Acceptance & Stress Tests", () => {
  const fixedNow = () => new Date("2026-10-15T05:00:00.000Z"); // 12:00 WIB on 15 Okt 2026
  const allowedUserId = 812345678;
  const chatId = 812345678;

  it("FR-07: triggers 80% warning & 100% exceeded budget alerts with monthly deduplication and opt-out support", async () => {
    const { prisma, state } = createInMemoryPrismaHarness(fixedNow);
    const { client: telegram, sentMessages } = createFakeTelegramClient();

    const user = await prisma.user.create({
      data: {
        telegramUserId: BigInt(allowedUserId),
        telegramUsername: "budi",
        name: "Budi",
        budgetAlertEnabled: true,
      },
    });
    const foodCat = state.categories.find((c) => c.slug === "food-beverage")!;

    await prisma.budget.create({
      data: {
        userId: user.id,
        categoryId: foodCat.id,
        monthKey: "2026-10",
        amount: 100_000n,
        alertThresholdPct: 80,
        period: "MONTHLY",
      },
    });

    const aiMock: IAiFinanceService = {
      parseUserMessage: vi
        .fn()
        .mockResolvedValueOnce({
          intent: "RECORD_EXPENSE",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [
            {
              amount: 80_000,
              currency: "IDR",
              description: "Makan tim",
              category_slug: "food-beverage",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.98,
            },
          ],
          question_filter: null,
        } satisfies ParsedMessageResult)
        .mockResolvedValueOnce({
          intent: "RECORD_EXPENSE",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [
            {
              amount: 5_000,
              currency: "IDR",
              description: "Es teh",
              category_slug: "food-beverage",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.98,
            },
          ],
          question_filter: null,
        } satisfies ParsedMessageResult)
        .mockResolvedValueOnce({
          intent: "RECORD_EXPENSE",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [
            {
              amount: 25_000,
              currency: "IDR",
              description: "Ayam geprek",
              category_slug: "food-beverage",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.98,
            },
          ],
          question_filter: null,
        } satisfies ParsedMessageResult),
      extractReceiptImage: vi.fn(),
      summarizeFinancialData: vi.fn(),
      generateMonthlyInsight: vi.fn(),
    };

    const handler = new Phase2TelegramUpdateHandler({
      prisma,
      telegramClient: telegram,
      aiService: aiMock,
      dashboardUrl: "https://expense.example.com",
      now: fixedNow,
    });

    // 1. Crosses 80% (80.000 / 100.000) -> fires 80% warning
    await handler.handleText({
      updateId: 101,
      messageId: 201,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "budi",
      text: "makan tim 80rb",
    });
    expect(sentMessages.at(-1)?.text).toContain("⚠️ <b>Perhatian:</b> Budget");
    expect(sentMessages.at(-1)?.text).toContain("80%");
    expect(state.alertDeliveries).toHaveLength(1);

    // 2. Moves to 85% (85.000 / 100.000) -> deduplicated, no repeated 80% spam
    await handler.handleText({
      updateId: 102,
      messageId: 202,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "budi",
      text: "es teh 5rb",
    });
    expect(sentMessages.at(-1)?.text).not.toContain("Perhatian:");
    expect(state.alertDeliveries).toHaveLength(1);

    // 3. Crosses 100% (110.000 / 100.000) -> fires 100% exceeded alert
    await handler.handleText({
      updateId: 103,
      messageId: 203,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "budi",
      text: "ayam geprek 25rb",
    });
    expect(sentMessages.at(-1)?.text).toContain("🔴 <b>Perhatian:</b> Budget");
    expect(sentMessages.at(-1)?.text).toContain("110%");
    expect(sentMessages.at(-1)?.text).toContain("Rp110.000 / Rp100.000");
    expect(state.alertDeliveries).toHaveLength(2);

    // 4. Opt-out suppresses alerts on another budget
    await prisma.user.update({
      where: { id: user.id },
      data: { budgetAlertEnabled: false },
    });
    const transportationCat = state.categories.find((c) => c.slug === "transportation")!;
    await prisma.budget.create({
      data: {
        userId: user.id,
        categoryId: transportationCat.id,
        monthKey: "2026-10",
        amount: 50_000n,
        alertThresholdPct: 80,
        period: "MONTHLY",
      },
    });
    (aiMock.parseUserMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      intent: "RECORD_EXPENSE",
      is_ambiguous: false,
      clarification_needed: null,
      transactions: [
        {
          amount: 50_000,
          currency: "IDR",
          description: "Isi bensin",
          category_slug: "transportation",
          transaction_date: "2026-10-15",
          merchant: null,
          confidence: 0.99,
        },
      ],
      question_filter: null,
    } satisfies ParsedMessageResult);

    await handler.handleText({
      updateId: 104,
      messageId: 204,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "budi",
      text: "isi bensin 50rb",
    });
    expect(sentMessages.at(-1)?.text).not.toContain("Perhatian:");
    expect(state.alertDeliveries).toHaveLength(2);
  });

  it("FR-08 & AC #8: answers natural-language financial Q&A with 100% deterministic accuracy matching Dashboard Overview", async () => {
    const { prisma, state } = createInMemoryPrismaHarness(fixedNow);
    const { client: telegram, sentMessages } = createFakeTelegramClient();

    const user = await prisma.user.create({
      data: {
        telegramUserId: BigInt(allowedUserId),
        telegramUsername: "siti",
        name: "Siti",
      },
    });
    const foodCat = state.categories.find((c) => c.slug === "food-beverage")!;
    const transportationCat = state.categories.find((c) => c.slug === "transportation")!;

    // Seed CONFIRMED transactions in Oct 2026: 25.000 + 18.000 + 50.000 = Rp93.000
    await prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: foodCat.id,
        amount: 25_000n,
        description: "Ayam geprek",
        transactionDate: new Date("2026-10-10T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });
    await prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: foodCat.id,
        amount: 18_000n,
        description: "Kopi",
        transactionDate: new Date("2026-10-12T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });
    await prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: transportationCat.id,
        amount: 50_000n,
        description: "Pertamax",
        transactionDate: new Date("2026-10-15T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });
    // Non-confirmed rows MUST be excluded from deterministic totals
    await prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: foodCat.id,
        amount: 48_500n,
        description: "Struk pending",
        transactionDate: new Date("2026-10-15T00:00:00.000Z"),
        source: "TELEGRAM_RECEIPT",
        status: "PENDING",
      },
    });
    await prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: foodCat.id,
        amount: 10_000n,
        description: "Deleted item",
        transactionDate: new Date("2026-10-15T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "DELETED",
      },
    });

    const summarizeMock = vi.fn(
      async (_q: string, data: Record<string, unknown>) =>
        `Total pengeluaran kamu bulan Oktober 2026 adalah <b>${String(data.totalSpentFormatted)}</b> dari ${String(data.transactionCount)} transaksi.`,
    );

    const aiMock: IAiFinanceService = {
      parseUserMessage: vi
        .fn()
        .mockResolvedValueOnce({
          intent: "ASK_QUESTION",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [],
          question_filter: {
            metric: "SUM",
            date_range: "this_month",
            category_slug: null,
          },
        } satisfies ParsedMessageResult)
        .mockResolvedValueOnce({
          intent: "ASK_QUESTION",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [],
          question_filter: {
            metric: "SUM",
            date_range: "this_month",
            category_slug: "food-beverage",
          },
        } satisfies ParsedMessageResult),
      extractReceiptImage: vi.fn(),
      summarizeFinancialData: summarizeMock,
      generateMonthlyInsight: vi.fn(),
    };

    const handler = new Phase2TelegramUpdateHandler({
      prisma,
      telegramClient: telegram,
      aiService: aiMock,
      dashboardUrl: "https://expense.example.com",
      now: fixedNow,
    });

    // 1. Ask monthly total ("Berapa pengeluaran saya bulan ini?")
    await handler.handleText({
      updateId: 301,
      messageId: 401,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "siti",
      text: "Berapa pengeluaran saya bulan ini?",
    });

    const overview = await getOverviewPayload(prisma, user.id, "2026-10", fixedNow());
    expect(overview.monthlyTotal).toBe(93_000);
    expect(formatIdr(overview.monthlyTotal)).toBe("Rp93.000");

    const reply1 = sentMessages.at(-1)!;
    expect(reply1.text).toContain(formatIdr(overview.monthlyTotal));
    expect(reply1.text).toContain("3 transaksi");
    expect(reply1.inlineKeyboard?.[0]?.[0]).toEqual({
      text: "📊 Lihat di Dashboard",
      url: "https://expense.example.com",
    });
    expect(state.aiLogs.some((l) => l.taskType === "QA_INSIGHT" && l.status === "SUCCESS")).toBe(
      true,
    );

    // 2. Category-specific Q&A ("Berapa pengeluaran makan bulan ini?") + AI failure fallback
    summarizeMock.mockRejectedValueOnce(new Error("Upstream Gemini 503"));
    await handler.handleText({
      updateId: 302,
      messageId: 402,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "siti",
      text: "Berapa pengeluaran makan bulan ini?",
    });

    const reply2 = sentMessages.at(-1)!;
    expect(reply2.text).toContain("Rp43.000");
    expect(reply2.text).toContain("Makanan");
    expect(state.aiLogs.some((l) => l.taskType === "QA_INSIGHT" && l.status === "API_ERROR")).toBe(
      true,
    );
  });

  it("FR-09: enforces CRON_SECRET and delivers automated previous-month report with AI insights only to opted-in users", async () => {
    const cronNow = () => new Date("2026-11-01T01:00:00.000Z"); // 08:00 WIB on 1 Nov 2026 -> targets 2026-10
    const { prisma, state } = createInMemoryPrismaHarness(cronNow);
    const { client: telegram, sentMessages } = createFakeTelegramClient();

    const optedInUser = await prisma.user.create({
      data: {
        telegramUserId: 111222333n,
        telegramUsername: "andi",
        name: "Andi",
        monthlyReportEnabled: true,
      },
    });
    await prisma.user.create({
      data: {
        telegramUserId: 444555666n,
        telegramUsername: "rina",
        name: "Rina",
        monthlyReportEnabled: false,
      },
    });

    const foodCat = state.categories.find((c) => c.slug === "food-beverage")!;
    const billsCat = state.categories.find((c) => c.slug === "bills-utilities")!;

    // September 2026 baseline: Rp200.000
    await prisma.transaction.create({
      data: {
        userId: optedInUser.id,
        categoryId: billsCat.id,
        amount: 200_000n,
        description: "Listrik Sept",
        transactionDate: new Date("2026-09-20T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });

    // October 2026 spending: Rp100.000 + Rp50.000 = Rp150.000 (-25.0% vs Sept)
    await prisma.transaction.create({
      data: {
        userId: optedInUser.id,
        categoryId: foodCat.id,
        amount: 100_000n,
        description: "Belanja makan",
        transactionDate: new Date("2026-10-18T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });
    await prisma.transaction.create({
      data: {
        userId: optedInUser.id,
        categoryId: billsCat.id,
        amount: 50_000n,
        description: "Internet Okt",
        transactionDate: new Date("2026-10-10T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });

    const aiMock: IAiFinanceService = {
      parseUserMessage: vi.fn(),
      extractReceiptImage: vi.fn(),
      summarizeFinancialData: vi.fn(),
      generateMonthlyInsight: vi.fn(
        async () => "• Pengeluaranmu turun 25% dibanding bulan lalu, pertahankan!",
      ),
    };

    // 1. Unauthorized request returns 401
    const unauthRes = await handleMonthlyReportCron({
      requestHeaders: new Headers({ authorization: "Bearer wrong-secret" }),
      cronSecret: "super-secret-cron-token",
      databaseConfigured: true,
      getPrisma: () => prisma,
      getTelegramClient: () => telegram,
      getAiService: () => aiMock,
      dashboardUrl: "https://expense.example.com",
      now: cronNow,
    });
    expect(unauthRes.status).toBe(401);
    expect(sentMessages).toHaveLength(0);

    // 2. Authorized request delivers report for Oktober 2026 only to opted-in user
    const okRes = await handleMonthlyReportCron({
      requestHeaders: new Headers({
        authorization: "Bearer super-secret-cron-token",
      }),
      cronSecret: "super-secret-cron-token",
      databaseConfigured: true,
      getPrisma: () => prisma,
      getTelegramClient: () => telegram,
      getAiService: () => aiMock,
      dashboardUrl: "https://expense.example.com",
      now: cronNow,
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      ok: boolean;
      monthKey: string;
      sentCount: number;
    };
    expect(body.ok).toBe(true);
    expect(body.monthKey).toBe("2026-10");
    expect(body.sentCount).toBe(1);

    expect(sentMessages).toHaveLength(1);
    const reportMsg = sentMessages[0]!;
    expect(reportMsg.chatId).toBe(111222333);
    expect(reportMsg.text).toContain("Laporan Bulanan — Oktober 2026");
    expect(reportMsg.text).toContain("Rp150.000");
    expect(reportMsg.text).toContain("-25.0%");
    expect(reportMsg.text).toContain("18 Okt 2026");
    expect(reportMsg.text).toContain("Pengeluaranmu turun 25%");
    expect(reportMsg.inlineKeyboard?.[0]?.[0]).toEqual({
      text: "📊 Buka Analitik",
      url: "https://expense.example.com/analytics",
    });
    expect(
      state.aiLogs.some(
        (l) => l.taskType === "MONTHLY_REPORT" && l.status === "SUCCESS",
      ),
    ).toBe(true);
  });

  it("AC #5 & #6 & #7 Stress Test: survives 500 unauthorized webhook bombing requests (<5ms avg, 0 AI/DB calls), 30-msg burst flood, and duplicate updates", async () => {
    const { prisma, state } = createInMemoryPrismaHarness(fixedNow);
    const { client: telegram, sentMessages } = createFakeTelegramClient();
    const receiptStorage = createFakeReceiptStorage();

    const aiMock: IAiFinanceService = {
      parseUserMessage: vi.fn(
        async (text: string): Promise<ParsedMessageResult> => ({
          intent: "RECORD_EXPENSE",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [
            {
              amount: 15_000,
              currency: "IDR",
              description: text,
              category_slug: "food-beverage",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.95,
            },
          ],
          question_filter: null,
        }),
      ),
      extractReceiptImage: vi.fn(),
      summarizeFinancialData: vi.fn(),
      generateMonthlyInsight: vi.fn(),
    };

    const updateHandler = new Phase2TelegramUpdateHandler({
      prisma,
      telegramClient: telegram,
      aiService: aiMock,
      receiptStorage,
      dashboardUrl: "https://expense.example.com",
      now: fixedNow,
    });

    const deps = {
      expectedSecret: "valid-telegram-secret-123456",
      whitelist: new TelegramUserWhitelist([allowedUserId]),
      idempotency: new IdempotencyGuard(1000),
      textRateLimiter: new SlidingWindowLimiter(TELEGRAM_TEXT_RATE_LIMIT),
      photoRateLimiter: new SlidingWindowLimiter(TELEGRAM_PHOTO_RATE_LIMIT),
      photoConcurrency: new ConcurrencyGuard(),
      telegramClient: telegram,
      updateHandler,
      now: () => fixedNow().getTime(),
    };

    // 1. 500 concurrent/batch unauthorized requests without valid secret token
    const attackPayload = JSON.stringify({
      update_id: 999001,
      message: {
        message_id: 1,
        from: { id: 999999999, is_bot: false, first_name: "Attacker" },
        chat: { id: 999999999, type: "private" },
        date: 1792040400,
        text: "bombing payload",
      },
    });

    const startAttackMs = performance.now();
    const attackResults = await Promise.all(
      Array.from({ length: 500 }, (_, idx) =>
        processTelegramWebhook(
          {
            secretTokenHeader: idx % 2 === 0 ? null : "forged-secret",
            rawBody: attackPayload,
          },
          deps,
        ),
      ),
    );
    const elapsedAttackMs = performance.now() - startAttackMs;

    expect(attackResults.every((r) => r.httpStatus === 401)).toBe(true);
    expect(elapsedAttackMs / 500).toBeLessThan(5);
    expect(aiMock.parseUserMessage).not.toHaveBeenCalled();
    expect(state.users).toHaveLength(0);
    expect(state.transactions).toHaveLength(0);
    expect(sentMessages).toHaveLength(0);

    // 2. Duplicate update_id idempotency (AC #7)
    const validUpdate = JSON.stringify({
      update_id: 700001,
      message: {
        message_id: 8001,
        from: { id: allowedUserId, is_bot: false, first_name: "Owner" },
        chat: { id: chatId, type: "private" },
        date: 1792040400,
        text: "kopi 15rb",
      },
    });

    const firstRes = await processTelegramWebhook(
      { secretTokenHeader: "valid-telegram-secret-123456", rawBody: validUpdate },
      deps,
    );
    const dupRes = await processTelegramWebhook(
      { secretTokenHeader: "valid-telegram-secret-123456", rawBody: validUpdate },
      deps,
    );
    expect(firstRes.httpStatus).toBe(200);
    expect(dupRes.httpStatus).toBe(200);
    expect(state.transactions).toHaveLength(1);
    expect(aiMock.parseUserMessage).toHaveBeenCalledTimes(1);

    // 3. Burst flood: 29 more rapid messages (total 30 within 10s window -> 10 processed, 1 cooldown warning, 19 silent drops)
    for (let i = 2; i <= 30; i++) {
      const burstRaw = JSON.stringify({
        update_id: 700000 + i,
        message: {
          message_id: 8000 + i,
          from: { id: allowedUserId, is_bot: false, first_name: "Owner" },
          chat: { id: chatId, type: "private" },
          date: 1792040400,
          text: `item ${i} 15rb`,
        },
      });
      const res = await processTelegramWebhook(
        { secretTokenHeader: "valid-telegram-secret-123456", rawBody: burstRaw },
        deps,
      );
      expect(res.httpStatus).toBe(200);
    }

    // Exactly 10 transactions saved, 10 confirmation messages + 1 cooldown warning = 11 total sent messages
    expect(state.transactions).toHaveLength(10);
    expect(sentMessages).toHaveLength(11);
    expect(sentMessages[10]!.text).toContain("Sebentar ya, pesan terlalu cepat");
  });

  it("AC #1–#4 End-to-End Lifecycle: single expense, multi-expense, ambiguous clarification, and receipt PENDING -> CONFIRMED", async () => {
    const { prisma, state } = createInMemoryPrismaHarness(fixedNow);
    const { client: telegram, sentMessages } = createFakeTelegramClient();
    const receiptStorage = createFakeReceiptStorage();

    const aiMock: IAiFinanceService = {
      parseUserMessage: vi
        .fn()
        // AC #1: single expense
        .mockResolvedValueOnce({
          intent: "RECORD_EXPENSE",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [
            {
              amount: 25_000,
              currency: "IDR",
              description: "Ayam geprek",
              category_slug: "food-beverage",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.99,
            },
          ],
          question_filter: null,
        } satisfies ParsedMessageResult)
        // AC #2: multi-expense
        .mockResolvedValueOnce({
          intent: "RECORD_EXPENSE",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [
            {
              amount: 18_000,
              currency: "IDR",
              description: "Kopi",
              category_slug: "food-beverage",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.96,
            },
            {
              amount: 5_000,
              currency: "IDR",
              description: "Parkir",
              category_slug: "transportation",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.95,
            },
            {
              amount: 32_000,
              currency: "IDR",
              description: "Makan siang",
              category_slug: "food-beverage",
              transaction_date: "2026-10-15",
              merchant: null,
              confidence: 0.97,
            },
          ],
          question_filter: null,
        } satisfies ParsedMessageResult)
        // AC #3: ambiguous message
        .mockResolvedValueOnce({
          intent: "UNKNOWN_OR_INCOMPLETE",
          is_ambiguous: true,
          clarification_needed: "Berapa nominal makan siang tadi?",
          transactions: [],
          question_filter: null,
        } satisfies ParsedMessageResult),
      extractReceiptImage: vi.fn(
        async (): Promise<ExtractedReceiptResult> => ({
          readable: true,
          unreadable_reason: null,
          merchant: "Indomaret",
          transaction_date: "2026-10-15",
          date_inferred: false,
          amount: 48_500,
          tax_amount: 0,
          discount_amount: 0,
          category_slug: "shopping",
          raw_items: [
            { name: "Susu UHT", qty: 2, unit_price: 15_000, subtotal: 30_000 },
            { name: "Roti Tawar", qty: 1, unit_price: 18_500, subtotal: 18_500 },
          ],
        }),
      ),
      summarizeFinancialData: vi.fn(),
      generateMonthlyInsight: vi.fn(),
    };

    const handler = new Phase2TelegramUpdateHandler({
      prisma,
      telegramClient: telegram,
      aiService: aiMock,
      receiptStorage,
      dashboardUrl: "https://expense.example.com",
      now: fixedNow,
    });

    // AC #1
    await handler.handleText({
      updateId: 1,
      messageId: 11,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "owner",
      text: "ayam geprek 25rb",
    });
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]!.status).toBe("CONFIRMED");

    // AC #2
    await handler.handleText({
      updateId: 2,
      messageId: 12,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "owner",
      text: "kopi 18rb, parkir 5rb, makan siang 32rb",
    });
    expect(state.transactions).toHaveLength(4);
    expect(sentMessages.at(-1)?.text).toContain("Rp55.000");

    // AC #3
    await handler.handleText({
      updateId: 3,
      messageId: 13,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "owner",
      text: "tadi makan siang",
    });
    expect(state.transactions).toHaveLength(4);
    expect(sentMessages.at(-1)?.text).toContain("Berapa nominal makan siang tadi?");

    // AC #4: Photo -> PENDING -> Simpan -> CONFIRMED
    await handler.handlePhoto({
      updateId: 4,
      messageId: 14,
      chatId,
      telegramUserId: allowedUserId,
      telegramUsername: "owner",
      photo: {
        file_id: "photo-file-1",
        file_unique_id: "uniq-photo-1",
        width: 800,
        height: 1200,
      },
      caption: null,
    });

    const pendingReceipt = state.transactions.find(
      (t) => t.source === "TELEGRAM_RECEIPT",
    )!;
    expect(pendingReceipt).toBeDefined();
    expect(pendingReceipt.status).toBe("PENDING");

    // Before clicking Simpan, dashboard total is 25.000 + 55.000 = Rp80.000
    const userId = state.users[0]!.id;
    const beforeConfirm = await getOverviewPayload(prisma, userId, "2026-10", fixedNow());
    expect(beforeConfirm.monthlyTotal).toBe(80_000);

    await handler.handleCallback({
      updateId: 5,
      callbackQueryId: "cb-rcok-1",
      chatId,
      messageId: 5004,
      telegramUserId: allowedUserId,
      data: `rcok:${pendingReceipt.id}`,
    });

    expect(pendingReceipt.status).toBe("CONFIRMED");
    const afterConfirm = await getOverviewPayload(prisma, userId, "2026-10", fixedNow());
    expect(afterConfirm.monthlyTotal).toBe(128_500);
  });
});
