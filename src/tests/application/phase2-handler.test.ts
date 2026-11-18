import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import type {
  EditMessageOptions,
  ITelegramClient,
  SendMessageOptions,
} from "@/domain/ports/telegram-client";
import type {
  ExtractedReceiptResult,
  IAiFinanceService,
  ParsedMessageResult,
} from "@/domain/ports/ai-finance-service";
import { SYSTEM_CATEGORIES } from "@/domain/categories/system-categories";
import { Phase2TelegramUpdateHandler } from "@/application/telegram/phase2-handler";
import { AiTimeoutError } from "@/infrastructure/ai/gemini-finance-service";

interface StoredUser {
  id: string;
  telegramUserId: bigint | null;
  telegramUsername: string | null;
  name: string;
  budgetAlertEnabled: boolean;
}

interface StoredCategory {
  id: string;
  userId: string | null;
  name: string;
  slug: string;
  icon: string;
  isSystem: boolean;
  sortOrder: number;
  createdAt: Date;
}

interface StoredTx {
  id: string;
  userId: string;
  categoryId: string;
  amount: bigint;
  currency: string;
  description: string;
  merchant: string | null;
  transactionDate: Date;
  source: "TELEGRAM_TEXT" | "TELEGRAM_RECEIPT" | "WEB_DASHBOARD";
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "DELETED";
  idempotencyKey: string | null;
  telegramChatId: bigint | null;
  telegramMessageId: bigint | null;
  receiptPath: string | null;
  rawItems: unknown;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

interface StoredBudget {
  id: string;
  userId: string;
  categoryId: string | null;
  amount: bigint;
  period: "MONTHLY";
  monthKey: string | null;
  alertThresholdPct: number;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredSession {
  id: string;
  userId: string;
  telegramChatId: bigint;
  state: string;
  targetTransactionId: string | null;
  sourceMessageId: bigint | null;
  expiresAt: Date;
}

interface StoredAlertDelivery {
  id: string;
  userId: string;
  categoryId: string | null;
  monthKey: string;
  thresholdLevel: number;
}

interface StoredAiLog {
  id: string;
  userId: string | null;
  taskType: string;
  status: string;
  latencyMs: number;
  errorCode: string | null;
}

function createInMemoryPrismaHarness() {
  let seq = 1;
  const nextUuid = () => {
    const hex = String(seq++).padStart(12, "0");
    return `00000000-0000-4000-8000-${hex}`;
  };

  const users: StoredUser[] = [];
  const categories: StoredCategory[] = SYSTEM_CATEGORIES.map((c, idx) => ({
    id: `aaaaaaaa-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
    userId: null,
    name: c.name,
    slug: c.slug,
    icon: c.icon,
    isSystem: true,
    sortOrder: c.sortOrder,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  }));
  const transactions: StoredTx[] = [];
  const budgets: StoredBudget[] = [];
  const sessions: StoredSession[] = [];
  const alertDeliveries: StoredAlertDelivery[] = [];
  const aiLogs: StoredAiLog[] = [];

  const attachCategory = (tx: StoredTx) => {
    const cat = categories.find((c) => c.id === tx.categoryId)!;
    return {
      ...tx,
      category: { id: cat.id, name: cat.name, slug: cat.slug, icon: cat.icon },
    };
  };

  const matchesTxWhere = (
    tx: StoredTx,
    where: Record<string, unknown>,
  ): boolean => {
    if (where.id && typeof where.id === "string" && tx.id !== where.id)
      return false;
    if (
      where.id &&
      typeof where.id === "object" &&
      "in" in where.id &&
      !(where.id as { in: string[] }).in.includes(tx.id)
    ) {
      return false;
    }
    if (where.userId && tx.userId !== where.userId) return false;
    if (where.categoryId && tx.categoryId !== where.categoryId) return false;
    if (where.status) {
      if (typeof where.status === "string" && tx.status !== where.status)
        return false;
      if (
        typeof where.status === "object" &&
        "not" in where.status &&
        tx.status === (where.status as { not: string }).not
      ) {
        return false;
      }
    }
    if (
      where.telegramChatId !== undefined &&
      tx.telegramChatId !== where.telegramChatId
    )
      return false;
    if (
      where.telegramMessageId !== undefined &&
      tx.telegramMessageId !== where.telegramMessageId
    )
      return false;
    if (where.transactionDate && typeof where.transactionDate === "object") {
      const range = where.transactionDate as { gte?: Date; lte?: Date };
      const tMs = tx.transactionDate.getTime();
      if (range.gte && tMs < range.gte.getTime()) return false;
      if (range.lte && tMs > range.lte.getTime()) return false;
    }
    return true;
  };

  const prismaMock = {
    user: {
      findUnique: async ({
        where,
      }: {
        where: { telegramUserId?: bigint };
      }) => {
        return (
          users.find((u) => u.telegramUserId === where.telegramUserId) ?? null
        );
      },
      create: async ({
        data,
      }: {
        data: {
          telegramUserId: bigint;
          telegramUsername?: string;
          name: string;
        };
      }) => {
        const created: StoredUser = {
          id: nextUuid(),
          telegramUserId: data.telegramUserId,
          telegramUsername: data.telegramUsername ?? null,
          name: data.name,
          budgetAlertEnabled: true,
        };
        users.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { telegramUsername?: string };
      }) => {
        const u = users.find((x) => x.id === where.id)!;
        if (data.telegramUsername !== undefined) {
          u.telegramUsername = data.telegramUsername;
        }
        return u;
      },
    },
    category: {
      findFirst: async ({
        where,
      }: {
        where: { slug?: string; userId?: string | null; isSystem?: boolean };
      }) => {
        return (
          categories.find((c) => {
            if (where.slug && c.slug !== where.slug) return false;
            if (where.userId !== undefined && c.userId !== where.userId)
              return false;
            if (where.isSystem !== undefined && c.isSystem !== where.isSystem)
              return false;
            return true;
          }) ?? null
        );
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        return categories.find((c) => c.id === where.id) ?? null;
      },
      findMany: async ({
        where,
      }: {
        where: {
          id?: { in: string[] };
          OR?: Array<{ userId?: string | null; isSystem?: boolean }>;
        };
      }) => {
        if (where.id?.in) {
          return categories.filter((c) => where.id!.in.includes(c.id));
        }
        if (where.OR) {
          return categories.filter((c) =>
            where.OR!.some(
              (cond) =>
                (cond.userId === undefined || c.userId === cond.userId) &&
                (cond.isSystem === undefined || c.isSystem === cond.isSystem),
            ),
          );
        }
        return categories;
      },
    },
    transaction: {
      create: async ({ data }: { data: Omit<StoredTx, "id" | "createdAt" | "updatedAt" | "deletedAt" | "currency"> & { currency?: string } }) => {
        if (
          data.idempotencyKey &&
          transactions.some((t) => t.idempotencyKey === data.idempotencyKey)
        ) {
          const dupErr = Object.assign(new Error("Unique constraint failed"), {
            code: "P2002",
          });
          throw dupErr;
        }
        const tx: StoredTx = {
          id: nextUuid(),
          userId: data.userId,
          categoryId: data.categoryId,
          amount: data.amount,
          currency: data.currency ?? "IDR",
          description: data.description,
          merchant: data.merchant ?? null,
          transactionDate: data.transactionDate,
          source: data.source,
          status: data.status,
          idempotencyKey: data.idempotencyKey ?? null,
          telegramChatId: data.telegramChatId ?? null,
          telegramMessageId: data.telegramMessageId ?? null,
          receiptPath: data.receiptPath ?? null,
          rawItems: data.rawItems ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
        };
        transactions.push(tx);
        return attachCategory(tx);
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const found = transactions.find((tx) => matchesTxWhere(tx, where));
        return found ? attachCategory(found) : null;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        return transactions
          .filter((tx) => matchesTxWhere(tx, where))
          .map(attachCategory);
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredTx>;
      }) => {
        const tx = transactions.find((t) => t.id === where.id)!;
        Object.assign(tx, data, { updatedAt: new Date() });
        return attachCategory(tx);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Partial<StoredTx>;
      }) => {
        let count = 0;
        for (const tx of transactions) {
          if (matchesTxWhere(tx, where)) {
            Object.assign(tx, data, { updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      },
      aggregate: async ({ where }: { where: Record<string, unknown> }) => {
        const matched = transactions.filter((tx) => matchesTxWhere(tx, where));
        let sum = 0n;
        for (const tx of matched) sum += tx.amount;
        return { _sum: { amount: matched.length > 0 ? sum : null }, _count: matched.length };
      },
      groupBy: async ({ where }: { where: Record<string, unknown> }) => {
        const matched = transactions.filter((tx) => matchesTxWhere(tx, where));
        const grouped = new Map<string, { sum: bigint; count: number }>();
        for (const tx of matched) {
          const entry = grouped.get(tx.categoryId) ?? { sum: 0n, count: 0 };
          entry.sum += tx.amount;
          entry.count += 1;
          grouped.set(tx.categoryId, entry);
        }
        return Array.from(grouped.entries())
          .map(([categoryId, v]) => ({
            categoryId,
            _sum: { amount: v.sum },
            _count: v.count,
          }))
          .sort((a, b) => Number(b._sum.amount - a._sum.amount));
      },
    },
    budget: {
      findFirst: async ({
        where,
      }: {
        where: { userId: string; categoryId: string | null; monthKey: string | null };
      }) => {
        return (
          budgets.find(
            (b) =>
              b.userId === where.userId &&
              b.categoryId === where.categoryId &&
              b.monthKey === where.monthKey,
          ) ?? null
        );
      },
      findMany: async ({
        where,
      }: {
        where: { userId: string; OR: Array<{ monthKey: string | null }> };
      }) => {
        return budgets
          .filter(
            (b) =>
              b.userId === where.userId &&
              where.OR.some((cond) => b.monthKey === cond.monthKey),
          )
          .map((b) => {
            const cat = b.categoryId
              ? categories.find((c) => c.id === b.categoryId) ?? null
              : null;
            return {
              ...b,
              category: cat
                ? {
                    id: cat.id,
                    name: cat.name,
                    slug: cat.slug,
                    icon: cat.icon,
                    sortOrder: cat.sortOrder,
                  }
                : null,
            };
          });
      },
    },
    budgetAlertDelivery: {
      findFirst: async ({
        where,
      }: {
        where: {
          userId: string;
          categoryId: string | null;
          monthKey: string;
          thresholdLevel: number;
        };
      }) => {
        return (
          alertDeliveries.find(
            (d) =>
              d.userId === where.userId &&
              d.categoryId === where.categoryId &&
              d.monthKey === where.monthKey &&
              d.thresholdLevel === where.thresholdLevel,
          ) ?? null
        );
      },
      create: async ({
        data,
      }: {
        data: Omit<StoredAlertDelivery, "id">;
      }) => {
        const created: StoredAlertDelivery = { id: nextUuid(), ...data };
        alertDeliveries.push(created);
        return created;
      },
    },
    botSession: {
      findUnique: async ({
        where,
      }: {
        where: { userId_telegramChatId: { userId: string; telegramChatId: bigint } };
      }) => {
        return (
          sessions.find(
            (s) =>
              s.userId === where.userId_telegramChatId.userId &&
              s.telegramChatId === where.userId_telegramChatId.telegramChatId,
          ) ?? null
        );
      },
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { userId_telegramChatId: { userId: string; telegramChatId: bigint } };
        update: Partial<StoredSession>;
        create: Omit<StoredSession, "id">;
      }) => {
        const existing = sessions.find(
          (s) =>
            s.userId === where.userId_telegramChatId.userId &&
            s.telegramChatId === where.userId_telegramChatId.telegramChatId,
        );
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const created: StoredSession = { id: nextUuid(), ...create };
        sessions.push(created);
        return created;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = sessions.findIndex((s) => s.id === where.id);
        if (idx >= 0) sessions.splice(idx, 1);
      },
      deleteMany: async ({
        where,
      }: {
        where: { userId: string; telegramChatId: bigint };
      }) => {
        for (let i = sessions.length - 1; i >= 0; i--) {
          if (
            sessions[i]!.userId === where.userId &&
            sessions[i]!.telegramChatId === where.telegramChatId
          ) {
            sessions.splice(i, 1);
          }
        }
      },
    },
    aiLog: {
      create: async ({ data }: { data: Omit<StoredAiLog, "id"> }) => {
        const entry: StoredAiLog = { id: nextUuid(), ...data };
        aiLogs.push(entry);
        return entry;
      },
    },
    $transaction: async <T>(ops: Promise<T>[]): Promise<T[]> => Promise.all(ops),
  };

  return {
    prisma: prismaMock as unknown as PrismaClient,
    state: {
      users,
      categories,
      transactions,
      budgets,
      sessions,
      alertDeliveries,
      aiLogs,
    },
  };
}

function createFakeTelegramClient() {
  let msgSeq = 100;
  const sent: SendMessageOptions[] = [];
  const edited: EditMessageOptions[] = [];
  const chatActions: Array<{ chatId: number; action: string }> = [];
  const answeredCallbacks: Array<{ id: string; text?: string }> = [];

  const client: ITelegramClient = {
    sendChatAction: async (chatId, action) => {
      chatActions.push({ chatId, action });
    },
    sendMessage: async (options) => {
      sent.push(options);
      return { messageId: ++msgSeq };
    },
    editMessageText: async (options) => {
      edited.push(options);
    },
    answerCallbackQuery: async (id, text) => {
      answeredCallbacks.push({ id, text });
    },
    downloadFile: async () => {
      throw new Error("Not used in Phase 2 tests");
    },
    setMyCommands: async () => {},
    setChatMenuButton: async () => {},
  };

  return { client, sent, edited, chatActions, answeredCallbacks };
}

describe("Phase 2 Telegram Handler Integration Flows", () => {
  const FIXED_NOW = new Date("2026-10-29T05:30:00.000Z"); // 2026-10-29 12:30 WIB

  const createHarness = (
    parseImpl: (text: string) => Promise<ParsedMessageResult>,
  ) => {
    const db = createInMemoryPrismaHarness();
    const tg = createFakeTelegramClient();
    let aiCallCount = 0;

    const aiService: IAiFinanceService = {
      parseUserMessage: async (text) => {
        aiCallCount++;
        return parseImpl(text);
      },
      extractReceiptImage: async (): Promise<ExtractedReceiptResult> => {
        throw new Error("Unused");
      },
      summarizeFinancialData: async () => "",
      generateMonthlyInsight: async () => "",
    };

    const handler = new Phase2TelegramUpdateHandler({
      prisma: db.prisma,
      telegramClient: tg.client,
      aiService,
      dashboardUrl: "https://expense.example.com",
      now: () => FIXED_NOW,
    });

    return {
      db,
      tg,
      handler,
      getAiCallCount: () => aiCallCount,
    };
  };

  it("AC #1 & Soft-Delete + Undo: saves single clear expense optimistically and handles delete/undo", async () => {
    const { db, tg, handler } = createHarness(async () => ({
      intent: "RECORD_EXPENSE",
      is_ambiguous: false,
      clarification_needed: null,
      transactions: [
        {
          amount: 25000,
          currency: "IDR",
          description: "Ayam geprek",
          category_slug: "food-beverage",
          transaction_date: "2026-10-29",
          merchant: null,
          confidence: 0.96,
        },
      ],
      question_filter: null,
    }));

    await handler.handleText({
      updateId: 1,
      messageId: 10,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "makan siang ayam geprek 25 ribu",
    });

    expect(tg.chatActions).toEqual([{ chatId: 5001, action: "typing" }]);
    expect(db.state.transactions).toHaveLength(1);
    expect(db.state.transactions[0]!.amount).toBe(25000n);
    expect(db.state.transactions[0]!.status).toBe("CONFIRMED");
    expect(db.state.aiLogs).toHaveLength(1);
    expect(db.state.aiLogs[0]!.status).toBe("SUCCESS");

    const confirmMsg = tg.sent.at(-1)!;
    expect(confirmMsg.text).toContain("✅ <b>Tercatat!</b>");
    expect(confirmMsg.text).toContain("Rp25.000");
    expect(confirmMsg.text).toContain("🍜");
    const txId = db.state.transactions[0]!.id;
    expect(confirmMsg.inlineKeyboard).toEqual([
      [
        { text: "✏️ Edit", callback_data: `edit:${txId}` },
        { text: "🗑️ Hapus", callback_data: `del:${txId}` },
      ],
    ]);

    // Soft-delete
    await handler.handleCallback({
      updateId: 2,
      callbackQueryId: "cb-del",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `del:${txId}`,
    });

    expect(db.state.transactions[0]!.status).toBe("DELETED");
    expect(db.state.transactions[0]!.deletedAt).toBeInstanceOf(Date);
    expect(tg.edited.at(-1)!.text).toContain("🗑️ <b>Dihapus:</b> Ayam geprek");
    expect(tg.edited.at(-1)!.inlineKeyboard).toEqual([
      [{ text: "↩️ Urungkan", callback_data: `undo:${txId}` }],
    ]);

    // Verify /today shows 0 while DELETED
    await handler.handleText({
      updateId: 3,
      messageId: 11,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/today",
    });
    expect(tg.sent.at(-1)!.text).toContain("Rp0");

    // Undo soft-delete
    await handler.handleCallback({
      updateId: 4,
      callbackQueryId: "cb-undo",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `undo:${txId}`,
    });
    expect(db.state.transactions[0]!.status).toBe("CONFIRMED");
    expect(db.state.transactions[0]!.deletedAt).toBeNull();
    expect(tg.edited.at(-1)!.text).toContain("✅ <b>Tercatat!</b>");
  });

  it("AC #2 & Multi-Expense Delete/Undo: saves 2 items atomically, /today totals Rp23.000, Batalkan Semua + Urungkan work", async () => {
    const { db, tg, handler } = createHarness(async () => ({
      intent: "RECORD_EXPENSE",
      is_ambiguous: false,
      clarification_needed: null,
      transactions: [
        {
          amount: 18000,
          currency: "IDR",
          description: "Kopi",
          category_slug: "food-beverage",
          transaction_date: "2026-10-29",
          merchant: null,
          confidence: 0.95,
        },
        {
          amount: 5000,
          currency: "IDR",
          description: "Parkir",
          category_slug: "transportation",
          transaction_date: "2026-10-29",
          merchant: null,
          confidence: 0.95,
        },
      ],
      question_filter: null,
    }));

    await handler.handleText({
      updateId: 1,
      messageId: 20,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "kopi 18rb, parkir 5rb",
    });

    expect(db.state.transactions).toHaveLength(2);
    expect(tg.sent.at(-1)!.text).toContain("Total: Rp23.000");

    await handler.handleText({
      updateId: 2,
      messageId: 21,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/today",
    });
    expect(tg.sent.at(-1)!.text).toContain("Rp23.000");
    expect(tg.sent.at(-1)!.text).toContain("Jumlah transaksi: 2");

    // Cancel all items from that multi-expense message
    const firstId = db.state.transactions[0]!.id;
    await handler.handleCallback({
      updateId: 3,
      callbackQueryId: "cb-delall",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `delall:${firstId}`,
    });
    expect(db.state.transactions.every((t) => t.status === "DELETED")).toBe(true);
    expect(tg.edited.at(-1)!.text).toContain("2 transaksi");
    expect(tg.edited.at(-1)!.inlineKeyboard).toEqual([
      [{ text: "↩️ Urungkan", callback_data: `undoall:${firstId}` }],
    ]);

    // Undo all
    await handler.handleCallback({
      updateId: 4,
      callbackQueryId: "cb-undoall",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `undoall:${firstId}`,
    });
    expect(db.state.transactions.every((t) => t.status === "CONFIRMED")).toBe(true);
    expect(tg.edited.at(-1)!.text).toContain("Total: Rp23.000");
  });

  it("AC #3 & AC #7: ambiguous input inserts nothing; duplicate messageId does not re-call AI", async () => {
    const { db, tg, handler, getAiCallCount } = createHarness(async (text) => {
      if (text.includes("25rb")) {
        return {
          intent: "RECORD_EXPENSE",
          is_ambiguous: false,
          clarification_needed: null,
          transactions: [
            {
              amount: 25000,
              currency: "IDR",
              description: "Makan siang",
              category_slug: "food-beverage",
              transaction_date: "2026-10-29",
              merchant: null,
              confidence: 0.9,
            },
          ],
          question_filter: null,
        };
      }
      return {
        intent: "UNKNOWN_OR_INCOMPLETE",
        is_ambiguous: true,
        clarification_needed: "Berapa harga makan siangnya?",
        transactions: [],
        question_filter: null,
      };
    });

    // AC #3 ambiguous
    await handler.handleText({
      updateId: 1,
      messageId: 30,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "tadi beli makan siang",
    });
    expect(db.state.transactions).toHaveLength(0);
    expect(tg.sent.at(-1)!.text).toBe("❓ Berapa harga makan siangnya?");

    // AC #7 replay same messageId after clear
    await handler.handleText({
      updateId: 2,
      messageId: 31,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "makan siang 25rb",
    });
    const callsBeforeReplay = getAiCallCount();
    expect(db.state.transactions).toHaveLength(1);

    await handler.handleText({
      updateId: 3,
      messageId: 31,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "makan siang 25rb",
    });
    expect(getAiCallCount()).toBe(callsBeforeReplay);
    expect(db.state.transactions).toHaveLength(1);
  });

  it("handles Edit Nominal (25rb -> 35rb), Category picker, Custom Date input, and /cancel", async () => {
    const { db, tg, handler } = createHarness(async () => ({
      intent: "RECORD_EXPENSE",
      is_ambiguous: false,
      clarification_needed: null,
      transactions: [
        {
          amount: 25000,
          currency: "IDR",
          description: "Sate ayam",
          category_slug: "food-beverage",
          transaction_date: "2026-10-29",
          merchant: null,
          confidence: 0.95,
        },
      ],
      question_filter: null,
    }));

    await handler.handleText({
      updateId: 1,
      messageId: 40,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "sate ayam 25rb",
    });

    const txId = db.state.transactions[0]!.id;

    // Open Edit Amount session
    await handler.handleCallback({
      updateId: 2,
      callbackQueryId: "cb-ea",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `ea:${txId}`,
    });
    expect(db.state.sessions).toHaveLength(1);
    expect(db.state.sessions[0]!.state).toBe("AWAIT_AMOUNT");

    // User sends "35rb"
    await handler.handleText({
      updateId: 3,
      messageId: 41,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "35rb",
    });
    expect(db.state.transactions[0]!.amount).toBe(35000n);
    expect(db.state.sessions).toHaveLength(0);
    expect(tg.sent.at(-1)!.text).toContain("Rp35.000");

    // Open Category Picker & click Transportation button emitted on the keyboard
    await handler.handleCallback({
      updateId: 4,
      callbackQueryId: "cb-ec",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `ec:${txId}`,
    });
    const pickerButtons = tg.edited.at(-1)!.inlineKeyboard!.flat();
    const transBtn = pickerButtons.find((b) =>
      b.text.includes("Transportasi"),
    )!;
    expect(Buffer.byteLength(transBtn.callback_data!, "utf8")).toBeLessThanOrEqual(
      64,
    );

    const transCat = db.state.categories.find((c) => c.slug === "transportation")!;
    await handler.handleCallback({
      updateId: 5,
      callbackQueryId: "cb-sc",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: transBtn.callback_data!,
    });
    expect(db.state.transactions[0]!.categoryId).toBe(transCat.id);
    expect(tg.edited.at(-1)!.text).toContain("🚗");

    // Trigger custom date flow (sd:custom -> AWAIT_DATE)
    await handler.handleCallback({
      updateId: 6,
      callbackQueryId: "cb-sd-custom",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `sd:${txId}:custom`,
    });
    expect(db.state.sessions[0]!.state).toBe("AWAIT_DATE");

    // Invalid date keeps session open with hint
    await handler.handleText({
      updateId: 7,
      messageId: 42,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "31/02/2026",
    });
    expect(db.state.sessions).toHaveLength(1);
    expect(tg.sent.at(-1)!.text).toContain("Format tanggal tidak valid");

    // Valid DD/MM/YYYY date updates tx & clears session
    await handler.handleText({
      updateId: 8,
      messageId: 43,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "25/10/2026",
    });
    expect(db.state.transactions[0]!.transactionDate.toISOString().slice(0, 10)).toBe(
      "2026-10-25",
    );
    expect(db.state.sessions).toHaveLength(0);
    expect(tg.sent.at(-1)!.text).toContain("25 Okt 2026");

    // /cancel when session active vs idle
    await handler.handleCallback({
      updateId: 9,
      callbackQueryId: "cb-ea2",
      chatId: 5001,
      messageId: 101,
      telegramUserId: 9001,
      data: `ea:${txId}`,
    });
    expect(db.state.sessions).toHaveLength(1);

    await handler.handleText({
      updateId: 10,
      messageId: 44,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/cancel",
    });
    expect(db.state.sessions).toHaveLength(0);
    expect(tg.sent.at(-1)!.text).toContain("dibatalkan");
  });

  it("delivers deduplicated 80%/100% budget alerts once per month & renders /budget and /summary", async () => {
    const { db, tg, handler } = createHarness(async (text) => {
      let amount = 850000;
      let description = "Katering";
      if (text.includes("bento")) {
        amount = 50000;
        description = "Bento";
      } else if (text.includes("paket")) {
        amount = 150000;
        description = "Paket makan";
      }
      return {
        intent: "RECORD_EXPENSE",
        is_ambiguous: false,
        clarification_needed: null,
        transactions: [
          {
            amount,
            currency: "IDR",
            description,
            category_slug: "food-beverage",
            transaction_date: "2026-10-29",
            merchant: null,
            confidence: 0.95,
          },
        ],
        question_filter: null,
      };
    });

    // Trigger user creation via /start
    await handler.handleText({
      updateId: 1,
      messageId: 50,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/start",
    });

    const userId = db.state.users[0]!.id;
    const foodCat = db.state.categories.find((c) => c.slug === "food-beverage")!;

    db.state.budgets.push({
      id: "bbbbbbbb-0000-4000-8000-000000000001",
      userId,
      categoryId: foodCat.id,
      amount: 1000000n,
      period: "MONTHLY",
      monthKey: null,
      alertThresholdPct: 80,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Save 850k -> crosses 80% warning once
    await handler.handleText({
      updateId: 2,
      messageId: 51,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "katering 850rb",
    });
    expect(tg.sent.at(-1)!.text).toContain("⚠️ <b>Perhatian:</b>");
    expect(tg.sent.at(-1)!.text).toContain("85%");
    expect(db.state.alertDeliveries).toHaveLength(1);

    // Save another 50k -> 90% still in 80-99 band, no repeat 80% alert
    await handler.handleText({
      updateId: 3,
      messageId: 52,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "bento 50rb",
    });
    expect(tg.sent.at(-1)!.text).not.toContain("Perhatian");
    expect(db.state.alertDeliveries).toHaveLength(1);

    // Save another 150k -> hits 105% (crosses 100% -> red alert delivered once)
    await handler.handleText({
      updateId: 4,
      messageId: 53,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "paket 150rb",
    });
    expect(tg.sent.at(-1)!.text).toContain("🔴 <b>Perhatian:</b>");
    expect(tg.sent.at(-1)!.text).toContain("105%");
    expect(db.state.alertDeliveries).toHaveLength(2);

    // /budget command renders 105% with text label "Melebihi"
    await handler.handleText({
      updateId: 5,
      messageId: 54,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/budget",
    });
    expect(tg.sent.at(-1)!.text).toContain("105%");
    expect(tg.sent.at(-1)!.text).toContain("Melebihi");

    // /summary & /week & /month commands
    await handler.handleText({
      updateId: 6,
      messageId: 55,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/summary",
    });
    expect(tg.sent.at(-1)!.text).toContain("Rp1.050.000");

    await handler.handleText({
      updateId: 7,
      messageId: 56,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/week",
    });
    expect(tg.sent.at(-1)!.text).toContain("Minggu Ini");

    await handler.handleText({
      updateId: 8,
      messageId: 57,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "/month",
    });
    expect(tg.sent.at(-1)!.text).toContain("Oktober 2026");
  });

  it("handles AiTimeoutError gracefully and logs RATE_LIMITED timeout in ai_logs", async () => {
    const { db, tg, handler } = createHarness(async () => {
      throw new AiTimeoutError();
    });

    await handler.handleText({
      updateId: 1,
      messageId: 60,
      chatId: 5001,
      telegramUserId: 9001,
      telegramUsername: "budi",
      text: "kopi 20rb",
    });

    expect(db.state.transactions).toHaveLength(0);
    expect(db.state.aiLogs).toHaveLength(1);
    expect(db.state.aiLogs[0]!.errorCode).toBe("TIMEOUT");
    expect(tg.sent.at(-1)!.text).toContain("15 detik");
  });
});
