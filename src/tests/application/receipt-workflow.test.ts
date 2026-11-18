import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type {
  EditMessageOptions,
  ITelegramClient,
  SendMessageOptions,
} from "@/domain/ports/telegram-client";
import type {
  ExtractedReceiptResult,
  IAiFinanceService,
} from "@/domain/ports/ai-finance-service";
import { Phase2TelegramUpdateHandler } from "@/application/telegram/phase2-handler";
import { AiTimeoutError } from "@/infrastructure/ai/gemini-finance-service";
import { LocalReceiptStorage } from "@/infrastructure/storage/local-receipt-storage";
import { expireStalePendingTransactions } from "@/infrastructure/db/transaction-repository";
import { createInMemoryPrismaHarness } from "@/tests/helpers/in-memory-prisma";

const FAKE_JPEG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  Buffer.from("sample-jpeg-receipt-data"),
]);

describe("Phase 3 Receipt Vision & Pending Confirmation Workflows", () => {
  const tempDirs: string[] = [];
  const FIXED_NOW = new Date("2026-10-29T05:30:00.000Z"); // 2026-10-29 12:30 WIB

  afterEach(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  async function createHarness(options?: {
    readonly downloadImpl?: () => Promise<{
      buffer: Buffer;
      mimeType: string;
      filePath: string;
    }>;
    readonly extractImpl?: (
      buffer: Buffer,
      mimeType: string,
    ) => Promise<ExtractedReceiptResult>;
    readonly nowFn?: () => Date;
  }) {
    const storageDir = await mkdtemp(
      path.join(os.tmpdir(), "expense-ai-phase3-"),
    );
    tempDirs.push(storageDir);
    const receiptStorage = new LocalReceiptStorage(storageDir);
    const currentNow = options?.nowFn ?? (() => FIXED_NOW);
    const db = createInMemoryPrismaHarness(currentNow);

    let msgSeq = 500;
    const sent: Array<{ messageId: number; options: SendMessageOptions }> = [];
    const edited: EditMessageOptions[] = [];
    const chatActions: Array<{ chatId: number; action: string }> = [];
    const seenDownloadMimeTypes: string[] = [];

    const telegramClient: ITelegramClient = {
      sendChatAction: async (chatId, action) => {
        chatActions.push({ chatId, action });
      },
      sendMessage: async (opts) => {
        const messageId = ++msgSeq;
        sent.push({ messageId, options: opts });
        return { messageId };
      },
      editMessageText: async (opts) => {
        edited.push(opts);
      },
      answerCallbackQuery: async () => {},
      downloadFile: async () => {
        if (options?.downloadImpl) {
          return options.downloadImpl();
        }
        return {
          buffer: FAKE_JPEG_BYTES,
          // Simulate Telegram CDN octet-stream; handler/inferImageMimeType should resolve JPEG
          mimeType: "application/octet-stream",
          filePath: "photos/file_10.bin",
        };
      },
      setMyCommands: async () => {},
      setChatMenuButton: async () => {},
    };

    const aiService: IAiFinanceService = {
      parseUserMessage: async () => {
        throw new Error("Unused text parser");
      },
      extractReceiptImage: async (buffer, mimeType) => {
        seenDownloadMimeTypes.push(mimeType);
        if (options?.extractImpl) {
          return options.extractImpl(buffer, mimeType);
        }
        return {
          readable: true,
          merchant: "Indomaret",
          transaction_date: "2026-10-29",
          date_inferred: false,
          amount: 48500,
          tax_amount: 0,
          discount_amount: 0,
          category_slug: "shopping",
          raw_items: [
            { name: "Kopi Kenangan", qty: 1, unit_price: 9500, subtotal: 9500 },
            { name: "Roti Sari", qty: 2, unit_price: 19500, subtotal: 39000 },
          ],
          confidence: 0.94,
          unreadable_reason: null,
        };
      },
      summarizeFinancialData: async () => "",
      generateMonthlyInsight: async () => "",
    };

    const handler = new Phase2TelegramUpdateHandler({
      prisma: db.prisma,
      telegramClient,
      aiService,
      receiptStorage,
      dashboardUrl: "https://expense.example.com",
      now: currentNow,
    });

    return {
      storageDir,
      receiptStorage,
      db,
      sent,
      edited,
      chatActions,
      seenDownloadMimeTypes,
      handler,
    };
  }

  it("AC #4: scans receipt into PENDING with private file & raw_items, excludes from /today until [✅ Simpan] triggers CONFIRMED + budget alert", async () => {
    const h = await createHarness();

    // Seed Shopping budget of Rp50.000 so 48.500 triggers 97% warning upon Simpan
    const user = await h.db.prisma.user.create({
      data: {
        telegramUserId: 9001n,
        telegramUsername: "budi",
        name: "budi",
      },
    });
    const shoppingCat = h.db.state.categories.find(
      (c) => c.slug === "shopping",
    )!;
    h.db.state.budgets.push({
      id: "bbbbbbbb-0000-4000-8000-000000000001",
      userId: user.id,
      categoryId: shoppingCat.id,
      amount: 50000n,
      period: "MONTHLY",
      monthKey: null,
      alertThresholdPct: 80,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    });

    // User sends receipt photo
    await h.handler.handlePhoto({
      updateId: 100,
      messageId: 77,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "tg-photo-1", file_unique_id: "uniq-1", width: 1024, height: 1280, file_size: 40000 },
      caption: null,
    });

    expect(h.chatActions).toEqual([{ chatId: 5001, action: "typing" }]);
    expect(h.sent[0]!.options.text).toContain("Sedang membaca struk...");
    expect(h.seenDownloadMimeTypes).toEqual(["image/jpeg"]);
    expect(h.db.state.transactions).toHaveLength(1);

    const tx = h.db.state.transactions[0]!;
    expect(tx.status).toBe("PENDING");
    expect(tx.source).toBe("TELEGRAM_RECEIPT");
    expect(tx.amount).toBe(48500n);
    expect(tx.merchant).toBe("Indomaret");
    expect(tx.receiptPath).toBe(`${user.id}/${tx.id}.jpg`);

    // Verify private receipt file written on disk
    const savedBytes = await h.receiptStorage.readPrivateReceipt(tx.receiptPath!);
    expect(savedBytes.equals(FAKE_JPEG_BYTES)).toBe(true);

    // Placeholder was edited into receipt preview with Simpan / Edit / Batal
    const previewEdit = h.edited.at(-1)!;
    expect(previewEdit.messageId).toBe(h.sent[0]!.messageId);
    expect(previewEdit.text).toContain("Konfirmasi Struk: Indomaret");
    expect(previewEdit.text).toContain("Rp48.500");
    expect(previewEdit.text).toContain("Kopi Kenangan");
    expect(previewEdit.inlineKeyboard).toEqual([
      [
        { text: "✅ Simpan", callback_data: `rcok:${tx.id}` },
        { text: "✏️ Edit", callback_data: `edit:${tx.id}` },
        { text: "❌ Batal", callback_data: `rcno:${tx.id}` },
      ],
    ]);

    // While PENDING, /today must NOT include Rp48.500
    await h.handler.handleText({
      updateId: 101,
      messageId: 78,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/today",
    });
    expect(h.sent.at(-1)!.options.text).toContain("Rp0");

    // Duplicate messageId idempotency guard skips Gemini Vision & avoids duplicate tx
    await h.handler.handlePhoto({
      updateId: 102,
      messageId: 77,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "tg-photo-1", file_unique_id: "uniq-1", width: 1024, height: 1280 },
      caption: null,
    });
    expect(h.seenDownloadMimeTypes).toHaveLength(1);
    expect(h.db.state.transactions).toHaveLength(1);

    // Click [✅ Simpan]
    await h.handler.handleCallback({
      updateId: 103,
      callbackQueryId: "cb-rcok",
      chatId: 5001,
      messageId: previewEdit.messageId,
      telegramUserId: 9001,
      data: `rcok:${tx.id}`,
    });

    expect(h.db.state.transactions[0]!.status).toBe("CONFIRMED");
    const confirmedEdit = h.edited.at(-1)!;
    expect(confirmedEdit.text).toContain("✅ <b>Struk tersimpan!</b>");
    expect(confirmedEdit.text).toContain("97%"); // budget alert included!
    expect(confirmedEdit.inlineKeyboard).toEqual([
      [
        { text: "✏️ Edit", callback_data: `edit:${tx.id}` },
        { text: "🗑️ Hapus", callback_data: `del:${tx.id}` },
      ],
    ]);

    // /today now includes Rp48.500
    await h.handler.handleText({
      updateId: 104,
      messageId: 79,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/today",
    });
    expect(h.sent.at(-1)!.options.text).toContain("Rp48.500");
  });

  it("editing amount/category on a PENDING receipt preserves PENDING preview until [✅ Simpan] is clicked", async () => {
    const h = await createHarness();

    await h.handler.handlePhoto({
      updateId: 1,
      messageId: 10,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "f1", file_unique_id: "uniq-f1", width: 1000, height: 1000 },
      caption: null,
    });

    const tx = h.db.state.transactions[0]!;
    const previewMsgId = h.sent[0]!.messageId;

    // Open Edit menu -> Edit Nominal -> send "52rb"
    await h.handler.handleCallback({
      updateId: 2,
      callbackQueryId: "c1",
      chatId: 5001,
      messageId: previewMsgId,
      telegramUserId: 9001,
      data: `edit:${tx.id}`,
    });
    await h.handler.handleCallback({
      updateId: 3,
      callbackQueryId: "c2",
      chatId: 5001,
      messageId: previewMsgId,
      telegramUserId: 9001,
      data: `ea:${tx.id}`,
    });
    await h.handler.handleText({
      updateId: 4,
      messageId: 11,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "52rb",
    });

    // Status remains PENDING and preview bubble retains [✅ Simpan]
    expect(h.db.state.transactions[0]!.amount).toBe(52000n);
    expect(h.db.state.transactions[0]!.status).toBe("PENDING");
    expect(h.edited.at(-1)!.text).toContain("Konfirmasi Struk: Indomaret");
    expect(h.edited.at(-1)!.text).toContain("Rp52.000");
    expect(h.edited.at(-1)!.inlineKeyboard?.[0]?.[0]?.callback_data).toBe(
      `rcok:${tx.id}`,
    );

    // Now confirm
    await h.handler.handleCallback({
      updateId: 5,
      callbackQueryId: "c3",
      chatId: 5001,
      messageId: previewMsgId,
      telegramUserId: 9001,
      data: `rcok:${tx.id}`,
    });
    expect(h.db.state.transactions[0]!.status).toBe("CONFIRMED");
    expect(h.edited.at(-1)!.text).toContain("Rp52.000");
    expect(h.edited.at(-1)!.text).toContain("Struk tersimpan!");
  });

  it("enforces anti-hallucination guard on unreadable receipts: saves 0 transactions & 0 files", async () => {
    const h = await createHarness({
      extractImpl: async () => ({
        readable: false,
        merchant: null,
        transaction_date: null,
        date_inferred: true,
        amount: null,
        tax_amount: null,
        discount_amount: null,
        category_slug: "other",
        raw_items: [],
        confidence: 0.2,
        unreadable_reason: "Foto buram di bagian total bayar",
      }),
    });

    await h.handler.handlePhoto({
      updateId: 1,
      messageId: 20,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "blurry", file_unique_id: "uniq-blurry", width: 800, height: 800 },
      caption: null,
    });

    expect(h.db.state.transactions).toHaveLength(0);
    expect(h.db.state.aiLogs[0]!.status).toBe("VALIDATION_FAILED");
    expect(h.db.state.aiLogs[0]!.errorCode).toBe("RECEIPT_UNREADABLE");
    expect(h.edited.at(-1)!.text).toContain("Struk tidak terbaca dengan jelas");
    expect(h.edited.at(-1)!.text).toContain("Indomaret 48500");

    const diskFiles = await readdir(h.storageDir);
    expect(diskFiles).toHaveLength(0);
  });

  it("rejects oversized (>2MB) or invalid MIME binaries before calling Gemini Vision", async () => {
    let aiCalled = false;
    const hBig = await createHarness({
      downloadImpl: async () => ({
        buffer: Buffer.alloc(2 * 1024 * 1024 + 10, 0xaa),
        mimeType: "image/jpeg",
        filePath: "photos/huge.jpg",
      }),
      extractImpl: async () => {
        aiCalled = true;
        throw new Error("Should not reach AI");
      },
    });

    await hBig.handler.handlePhoto({
      updateId: 1,
      messageId: 30,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "huge", file_unique_id: "uniq-huge", width: 1280, height: 1280 },
      caption: null,
    });
    expect(aiCalled).toBe(false);
    expect(hBig.db.state.transactions).toHaveLength(0);
    expect(hBig.db.state.aiLogs[0]!.errorCode).toBe("FILE_TOO_LARGE");
    expect(hBig.edited.at(-1)!.text).toContain("melebihi 2 MB");

    const hBadMime = await createHarness({
      downloadImpl: async () => ({
        buffer: Buffer.from("not-an-image-payload"),
        mimeType: "application/octet-stream",
        filePath: "files/unknown.bin",
      }),
      extractImpl: async () => {
        aiCalled = true;
        throw new Error("Should not reach AI");
      },
    });

    await hBadMime.handler.handlePhoto({
      updateId: 2,
      messageId: 31,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "bad", file_unique_id: "uniq-bad", width: 800, height: 800 },
      caption: null,
    });
    expect(aiCalled).toBe(false);
    expect(hBadMime.db.state.aiLogs[0]!.errorCode).toBe("UNSUPPORTED_MIME");
    expect(hBadMime.edited.at(-1)!.text).toContain("tidak dapat diproses");
  });

  it("cancels PENDING receipt via [❌ Batal] or /cancel: updates status to CANCELLED and removes private disk file", async () => {
    const h = await createHarness();

    await h.handler.handlePhoto({
      updateId: 1,
      messageId: 40,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "f1", file_unique_id: "uniq-f1", width: 1000, height: 1000 },
      caption: null,
    });

    const tx1 = h.db.state.transactions[0]!;
    await h.handler.handleCallback({
      updateId: 2,
      callbackQueryId: "cb-cancel",
      chatId: 5001,
      messageId: h.sent[0]!.messageId,
      telegramUserId: 9001,
      data: `rcno:${tx1.id}`,
    });

    expect(tx1.status).toBe("CANCELLED");
    await expect(
      h.receiptStorage.readPrivateReceipt(tx1.receiptPath!),
    ).rejects.toThrow();
    expect(h.edited.at(-1)!.text).toContain("Struk dibatalkan");

    // Replaying confirm after CANCELLED does nothing
    await h.handler.handleCallback({
      updateId: 3,
      callbackQueryId: "cb-late-ok",
      chatId: 5001,
      messageId: h.sent[0]!.messageId,
      telegramUserId: 9001,
      data: `rcok:${tx1.id}`,
    });
    expect(tx1.status).toBe("CANCELLED");

    // Second receipt cancelled via /cancel text command
    await h.handler.handlePhoto({
      updateId: 4,
      messageId: 41,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "f2", file_unique_id: "uniq-f2", width: 1000, height: 1000 },
      caption: null,
    });
    const tx2 = h.db.state.transactions[1]!;
    expect(tx2.status).toBe("PENDING");

    await h.handler.handleText({
      updateId: 5,
      messageId: 42,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/cancel",
    });

    expect(tx2.status).toBe("CANCELLED");
    await expect(
      h.receiptStorage.readPrivateReceipt(tx2.receiptPath!),
    ).rejects.toThrow();
  });

  it("logs RATE_LIMITED on AI timeout and expires PENDING transactions older than 24 hours", async () => {
    let clock = new Date("2026-10-28T04:00:00.000Z");
    const h = await createHarness({
      nowFn: () => clock,
    });

    // Scan stale receipt at T0 (25h before T1)
    await h.handler.handlePhoto({
      updateId: 1,
      messageId: 50,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "old", file_unique_id: "uniq-old", width: 1000, height: 1000 },
      caption: null,
    });

    // Scan fresh receipt 24h later (1h before expiry run)
    clock = new Date("2026-10-29T04:00:00.000Z");
    await h.handler.handlePhoto({
      updateId: 2,
      messageId: 51,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "fresh", file_unique_id: "uniq-fresh", width: 1000, height: 1000 },
      caption: null,
    });

    const sweepNow = new Date("2026-10-29T05:00:00.000Z");
    const cutoff24h = new Date(sweepNow.getTime() - 24 * 60 * 60 * 1000);
    const expiredCount = await expireStalePendingTransactions(
      h.db.prisma,
      cutoff24h,
    );

    expect(expiredCount).toBe(1);
    expect(h.db.state.transactions[0]!.status).toBe("EXPIRED");
    expect(h.db.state.transactions[1]!.status).toBe("PENDING");

    // Timeout flow
    const hTimeout = await createHarness({
      extractImpl: async () => {
        throw new AiTimeoutError();
      },
    });
    await hTimeout.handler.handlePhoto({
      updateId: 3,
      messageId: 52,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      photo: { file_id: "slow", file_unique_id: "uniq-slow", width: 1000, height: 1000 },
      caption: null,
    });
    expect(hTimeout.db.state.aiLogs[0]!.status).toBe("RATE_LIMITED");
    expect(hTimeout.edited.at(-1)!.text).toContain("AI sedang sibuk");
  });
});
