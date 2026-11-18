import type { PrismaClient } from "@/generated/prisma/client";
import type { IAiFinanceService } from "@/domain/ports/ai-finance-service";
import type { IReceiptStorage } from "@/domain/ports/receipt-storage";
import type {
  InlineKeyboardButton,
  ITelegramClient,
} from "@/domain/ports/telegram-client";
import { parseReceiptRawItemsPayload } from "@/domain/receipt/receipt-types";
import type {
  ITelegramUpdateHandler,
  TelegramCallbackContext,
  TelegramPhotoContext,
  TelegramTextContext,
} from "@/application/telegram/webhook-handler";
import {
  buildTransactionStatusView,
  categoryPickerKeyboard,
  datePickerKeyboard,
  editMenuKeyboard,
  formatAiError,
  formatAiTimeout,
  formatBudgetAlerts,
  formatBudgetOverview,
  formatClarification,
  formatDeletedAllMessage,
  formatDeletedMessage,
  formatEditMenu,
  formatMultiConfirmation,
  formatPeriodSummary,
  formatSingleConfirmation,
  formatSummary,
  fromCompactUuid,
  isHttpsDashboardUrl,
  multiConfirmationKeyboard,
  singleConfirmationKeyboard,
  undoAllKeyboard,
  undoKeyboard,
} from "@/application/telegram/message-formatter";
import {
  cancelReceiptFlow,
  confirmReceiptFlow,
  processReceiptPhoto,
} from "@/application/telegram/receipt-workflow";
import { handleFinancialQuestion } from "@/application/telegram/financial-qa";
import { formatIdr, parseFlexibleIdrInput, sumIdr, toPositiveIdr } from "@/domain/money/idr";
import {
  buildWibDatePromptContext,
  formatMonthLabel,
  formatWibShortDate,
  getWibDateParts,
  getWibMonthDateRange,
  getWibWeekStartIsoDate,
  parseFlexibleDateInput,
  shiftWibIsoDate,
} from "@/domain/time/wib";
import { ensureUserByTelegramId } from "@/infrastructure/db/user-repository";
import {
  createMultipleTransactions,
  createTransaction,
  findLatestPendingReceiptForChat,
  findTransactionForUser,
  getPeriodSummary,
  hasTransactionsForTelegramMessage,
  isPrismaUniqueConstraintError,
  softDeleteMessageTransactions,
  softDeleteTransaction,
  undoDeleteMessageTransactions,
  undoDeleteTransaction,
  updateTransactionAmount,
  updateTransactionCategory,
  updateTransactionDate,
  type CreateTransactionInput,
  type TransactionWithCategory,
} from "@/infrastructure/db/transaction-repository";
import {
  getAllCategoriesForUser,
  resolveCategoryBySlug,
} from "@/infrastructure/db/category-repository";
import {
  checkBudgetAlertsForSavedAmounts,
  getAllBudgetsWithSpending,
  type BudgetAlertInfo,
} from "@/infrastructure/db/budget-repository";
import { createAiLog } from "@/infrastructure/db/ai-log-repository";

export interface Phase2HandlerDeps {
  readonly prisma: PrismaClient;
  readonly telegramClient: ITelegramClient;
  readonly aiService: IAiFinanceService;
  readonly receiptStorage?: IReceiptStorage;
  readonly dashboardUrl: string;
  readonly now?: () => Date;
}

/**
 * Telegram bot handler supporting Phase 2 (AI text parsing, optimistic save,
 * multi-expense, commands, edit/delete+undo) & Phase 3 (Gemini Vision receipt
 * scanning, PENDING -> CONFIRMED/CANCELLED flow, private storage).
 */
export class Phase2TelegramUpdateHandler implements ITelegramUpdateHandler {
  private readonly prisma: PrismaClient;
  private readonly telegram: ITelegramClient;
  private readonly ai: IAiFinanceService;
  private readonly receiptStorage?: IReceiptStorage;
  private readonly dashboardUrl: string;
  private readonly now: () => Date;

  constructor(deps: Phase2HandlerDeps) {
    this.prisma = deps.prisma;
    this.telegram = deps.telegramClient;
    this.ai = deps.aiService;
    this.receiptStorage = deps.receiptStorage;
    this.dashboardUrl = deps.dashboardUrl;
    this.now = deps.now ?? (() => new Date());
  }

  public async handleText(ctx: TelegramTextContext): Promise<void> {
    if (ctx.text.startsWith("/")) {
      await this.handleCommand(ctx);
      return;
    }

    await this.handleAiText(ctx);
  }

  private async handleCommand(ctx: TelegramTextContext): Promise<void> {
    const cmd = ctx.text.split(/[\s@]/)[0]!.toLowerCase();

    switch (cmd) {
      case "/start":
        await this.cmdStart(ctx);
        return;
      case "/help":
        await this.cmdHelp(ctx);
        return;
      case "/today":
        await this.cmdToday(ctx);
        return;
      case "/week":
        await this.cmdWeek(ctx);
        return;
      case "/month":
        await this.cmdMonth(ctx);
        return;
      case "/budget":
        await this.cmdBudget(ctx);
        return;
      case "/summary":
        await this.cmdSummary(ctx);
        return;
      case "/cancel":
        await this.cmdCancel(ctx);
        return;
      default:
        await this.telegram.sendMessage({
          chatId: ctx.chatId,
          text: "Perintah tidak dikenali. Ketik /help untuk melihat daftar perintah.",
        });
    }
  }

  private async cmdStart(ctx: TelegramTextContext): Promise<void> {
    await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );

    const startButtons: InlineKeyboardButton[] = [
      { text: "📖 Cara pakai", callback_data: "help:guide" },
    ];
    if (isHttpsDashboardUrl(this.dashboardUrl)) {
      startButtons.push({ text: "📊 Buka Dashboard", url: this.dashboardUrl });
    }

    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: [
        "Halo! Saya <b>Expense AI</b>. Kirimkan pengeluaranmu dalam bahasa sehari-hari atau foto struk, nanti saya catat otomatis.",
        "",
        "<b>Contoh:</b>",
        "• <code>ayam geprek 25rb</code>",
        "• <code>kopi senja 18.000</code>",
        "• <code>isi bensin pertamax 50rb</code>",
      ].join("\n"),
      inlineKeyboard: [startButtons],
    });
  }

  private async cmdHelp(ctx: TelegramTextContext): Promise<void> {
    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: [
        "📖 <b>Panduan Singkat Expense AI</b>",
        "• Catat teks: <code>makan siang 25rb</code>",
        "• Banyak item: <code>kopi 18rb, parkir 5rb</code>",
        "• Scan struk: kirim langsung sebagai <b>foto</b>",
        "• Tanya AI: <code>berapa pengeluaran bulan ini?</code>",
        "• Cek ringkasan: /today /week /month /budget /summary",
        "• Edit/hapus: tekan tombol di bawah pesan konfirmasi",
      ].join("\n"),
    });
  }

  private async cmdToday(ctx: TelegramTextContext): Promise<void> {
    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );
    const today = getWibDateParts(this.now());
    const summary = await getPeriodSummary(
      this.prisma,
      user.id,
      today.isoDate,
      today.isoDate,
    );
    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: formatPeriodSummary("Hari Ini", summary),
    });
  }

  private async cmdWeek(ctx: TelegramTextContext): Promise<void> {
    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );
    const today = getWibDateParts(this.now());
    const startDate = getWibWeekStartIsoDate(today.isoDate);

    const summary = await getPeriodSummary(
      this.prisma,
      user.id,
      startDate,
      today.isoDate,
    );
    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: formatPeriodSummary("Minggu Ini", summary),
    });
  }

  private async cmdMonth(ctx: TelegramTextContext): Promise<void> {
    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );
    const today = getWibDateParts(this.now());
    const { startIso, endIso } = getWibMonthDateRange(today.monthKey);

    const summary = await getPeriodSummary(
      this.prisma,
      user.id,
      startIso,
      endIso,
    );
    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: formatPeriodSummary(formatMonthLabel(today.monthKey), summary),
    });
  }

  private async cmdBudget(ctx: TelegramTextContext): Promise<void> {
    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );
    const today = getWibDateParts(this.now());
    const budgets = await getAllBudgetsWithSpending(
      this.prisma,
      user.id,
      today.monthKey,
    );
    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: formatBudgetOverview(budgets, formatMonthLabel(today.monthKey)),
    });
  }

  private async cmdSummary(ctx: TelegramTextContext): Promise<void> {
    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );
    const today = getWibDateParts(this.now());
    const { startIso, endIso } = getWibMonthDateRange(today.monthKey);

    const [monthlySummary, todaySummary, budgets] = await Promise.all([
      getPeriodSummary(this.prisma, user.id, startIso, endIso),
      getPeriodSummary(this.prisma, user.id, today.isoDate, today.isoDate),
      getAllBudgetsWithSpending(this.prisma, user.id, today.monthKey),
    ]);

    const summaryKeyboard = isHttpsDashboardUrl(this.dashboardUrl)
      ? [[{ text: "📊 Lihat di Dashboard", url: this.dashboardUrl }]]
      : undefined;

    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: formatSummary(
        formatMonthLabel(today.monthKey),
        monthlySummary,
        todaySummary,
        budgets,
      ),
      inlineKeyboard: summaryKeyboard,
    });
  }

  private async cmdCancel(ctx: TelegramTextContext): Promise<void> {
    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );

    const session = await this.prisma.botSession.findUnique({
      where: {
        userId_telegramChatId: {
          userId: user.id,
          telegramChatId: BigInt(ctx.chatId),
        },
      },
    });

    if (session) {
      await this.prisma.botSession.delete({
        where: { id: session.id },
      });
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "✅ Operasi dibatalkan.",
      });
      return;
    }

    const pendingReceipt = await findLatestPendingReceiptForChat(
      this.prisma,
      user.id,
      ctx.chatId,
    );
    if (pendingReceipt && this.receiptStorage) {
      const rawPayload = parseReceiptRawItemsPayload(pendingReceipt.rawItems);
      await cancelReceiptFlow(
        {
          prisma: this.prisma,
          telegram: this.telegram,
          receiptStorage: this.receiptStorage,
        },
        {
          chatId: ctx.chatId,
          messageId: rawPayload?.telegram_preview_message_id ?? null,
          userId: user.id,
          txId: pendingReceipt.id,
        },
      );
      if (rawPayload?.telegram_preview_message_id) {
        await this.telegram.sendMessage({
          chatId: ctx.chatId,
          text: "✅ Konfirmasi struk pending dibatalkan.",
        });
      }
      return;
    }

    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: "Tidak ada operasi yang sedang berlangsung.",
    });
  }

  private async handleAiText(ctx: TelegramTextContext): Promise<void> {
    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );

    const nowDate = this.now();

    // Check active interactive edit session (nominal / custom date)
    const activeSession = await this.prisma.botSession.findUnique({
      where: {
        userId_telegramChatId: {
          userId: user.id,
          telegramChatId: BigInt(ctx.chatId),
        },
      },
    });

    if (activeSession) {
      if (activeSession.expiresAt <= nowDate) {
        await this.prisma.botSession.delete({ where: { id: activeSession.id } });
      } else if (activeSession.state === "AWAIT_AMOUNT") {
        await this.handleAmountInput(ctx, user.id, activeSession);
        return;
      } else if (activeSession.state === "AWAIT_DATE") {
        await this.handleDateInput(ctx, user.id, activeSession);
        return;
      }
    }

    // DB-backed idempotency protection (survives process restarts; AC #7)
    const alreadySaved = await hasTransactionsForTelegramMessage(
      this.prisma,
      user.id,
      ctx.chatId,
      ctx.messageId,
    );
    if (alreadySaved) {
      return;
    }

    await this.telegram.sendChatAction(ctx.chatId, "typing");

    const userCategories = await getAllCategoriesForUser(this.prisma, user.id);
    const availableSlugs = userCategories.map((c) => c.slug);
    const dateContext = buildWibDatePromptContext(nowDate);
    const startMs = Date.now();

    try {
      const result = await this.ai.parseUserMessage(
        ctx.text,
        dateContext,
        availableSlugs,
      );
      const latencyMs = Date.now() - startMs;

      await createAiLog(this.prisma, {
        userId: user.id,
        taskType: "PARSE_TEXT",
        status: "SUCCESS",
        latencyMs,
      });

      if (result.intent === "UNKNOWN_OR_INCOMPLETE" || result.is_ambiguous) {
        if (result.clarification_needed) {
          await this.telegram.sendMessage({
            chatId: ctx.chatId,
            text: formatClarification(result.clarification_needed),
          });
        } else {
          await this.telegram.sendMessage({
            chatId: ctx.chatId,
            text: "❓ Saya belum menangkap nominalnya. Berapa biayanya? Contoh: <code>ayam geprek 25rb</code>.",
          });
        }
        return;
      }

      if (result.intent === "ASK_QUESTION") {
        await handleFinancialQuestion(
          {
            prisma: this.prisma,
            telegram: this.telegram,
            ai: this.ai,
            dashboardUrl: this.dashboardUrl,
            now: this.now,
          },
          {
            userId: user.id,
            chatId: ctx.chatId,
            questionText: ctx.text,
            questionFilter: result.question_filter,
          },
        );
        return;
      }

      if (result.transactions.length === 0) {
        await this.telegram.sendMessage({
          chatId: ctx.chatId,
          text: formatClarification(
            "Saya tidak menemukan nominal transaksi dari pesanmu. Berapa harganya?",
          ),
        });
        return;
      }

      if (result.transactions.length === 1) {
        await this.saveSingleTransaction(
          ctx,
          user.id,
          user.budgetAlertEnabled,
          result.transactions[0]!,
        );
      } else {
        await this.saveMultipleTransactions(
          ctx,
          user.id,
          user.budgetAlertEnabled,
          result.transactions,
        );
      }
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        // Duplicate telegram message idempotency conflict — silently ignore
        return;
      }

      const latencyMs = Date.now() - startMs;
      const isTimeout =
        error instanceof Error && error.name === "AiTimeoutError";

      await createAiLog(this.prisma, {
        userId: user.id,
        taskType: "PARSE_TEXT",
        status: isTimeout ? "RATE_LIMITED" : "API_ERROR",
        latencyMs,
        errorCode: isTimeout ? "TIMEOUT" : "API_ERROR",
      });

      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: isTimeout ? formatAiTimeout() : formatAiError(),
      });
    }
  }

  private async saveSingleTransaction(
    ctx: TelegramTextContext,
    userId: string,
    budgetAlertEnabled: boolean,
    parsed: {
      amount: number;
      description: string;
      category_slug: string;
      transaction_date: string;
      merchant?: string | null;
    },
  ): Promise<void> {
    const category = await resolveCategoryBySlug(
      this.prisma,
      parsed.category_slug,
      userId,
    );
    if (!category) {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "❌ Kategori sistem belum tersedia di database.",
      });
      return;
    }

    const amount = toPositiveIdr(parsed.amount);
    const tx = await createTransaction(this.prisma, {
      userId,
      categoryId: category.id,
      amount,
      description: parsed.description,
      merchant: parsed.merchant ?? null,
      transactionDate: parsed.transaction_date,
      source: "TELEGRAM_TEXT",
      status: "CONFIRMED",
      idempotencyKey: `tg:${ctx.chatId}:${ctx.messageId}:0`,
      telegramChatId: ctx.chatId,
      telegramMessageId: ctx.messageId,
    });

    const savedByCategory = new Map<string, bigint>([[category.id, amount]]);
    const txMonthKey = parsed.transaction_date.slice(0, 7);
    const alerts = await checkBudgetAlertsForSavedAmounts(this.prisma, {
      userId,
      monthKey: txMonthKey,
      budgetAlertEnabled,
      savedByCategory,
    });

    const todayIso = getWibDateParts(this.now()).isoDate;
    let messageText = formatSingleConfirmation(
      tx,
      parsed.transaction_date,
      todayIso,
    );
    messageText += formatBudgetAlerts(alerts);

    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: messageText,
      inlineKeyboard: singleConfirmationKeyboard(tx.id),
    });
  }

  private async saveMultipleTransactions(
    ctx: TelegramTextContext,
    userId: string,
    budgetAlertEnabled: boolean,
    parsedItems: readonly {
      amount: number;
      description: string;
      category_slug: string;
      transaction_date: string;
      merchant?: string | null;
    }[],
  ): Promise<void> {
    const inputs: CreateTransactionInput[] = [];
    const savedByMonthAndCategory = new Map<string, Map<string, bigint>>();

    for (let i = 0; i < parsedItems.length; i++) {
      const item = parsedItems[i]!;
      const category = await resolveCategoryBySlug(
        this.prisma,
        item.category_slug,
        userId,
      );
      if (!category) continue;

      const amount = toPositiveIdr(item.amount);
      inputs.push({
        userId,
        categoryId: category.id,
        amount,
        description: item.description,
        merchant: item.merchant ?? null,
        transactionDate: item.transaction_date,
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
        idempotencyKey: `tg:${ctx.chatId}:${ctx.messageId}:${i}`,
        telegramChatId: ctx.chatId,
        telegramMessageId: ctx.messageId,
      });

      const monthKey = item.transaction_date.slice(0, 7);
      const monthMap =
        savedByMonthAndCategory.get(monthKey) ?? new Map<string, bigint>();
      monthMap.set(category.id, (monthMap.get(category.id) ?? 0n) + amount);
      savedByMonthAndCategory.set(monthKey, monthMap);
    }

    if (inputs.length === 0) {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "Tidak dapat menemukan kategori yang cocok untuk transaksimu.",
      });
      return;
    }

    const transactions = await createMultipleTransactions(this.prisma, inputs);
    const totalAmount = sumIdr(transactions.map((t) => t.amount));

    const allAlerts: BudgetAlertInfo[] = [];
    for (const [monthKey, savedByCategory] of savedByMonthAndCategory.entries()) {
      const monthAlerts = await checkBudgetAlertsForSavedAmounts(this.prisma, {
        userId,
        monthKey,
        budgetAlertEnabled,
        savedByCategory,
      });
      allAlerts.push(...monthAlerts);
    }

    let messageText = formatMultiConfirmation(transactions, totalAmount);
    messageText += formatBudgetAlerts(allAlerts);

    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: messageText,
      inlineKeyboard: multiConfirmationKeyboard(transactions),
    });
  }

  private async handleAmountInput(
    ctx: TelegramTextContext,
    userId: string,
    session: {
      id: string;
      targetTransactionId: string | null;
      sourceMessageId: bigint | null;
    },
  ): Promise<void> {
    let amount: bigint;
    try {
      amount = parseFlexibleIdrInput(ctx.text);
    } catch {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "⚠️ Format nominal tidak valid. Kirim angka seperti <code>30000</code>, <code>30.000</code>, atau <code>25rb</code>.\nKetik /cancel untuk membatalkan.",
      });
      return;
    }

    if (!session.targetTransactionId) {
      await this.prisma.botSession.delete({ where: { id: session.id } });
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "❌ Transaksi tidak ditemukan.",
      });
      return;
    }

    const tx = await updateTransactionAmount(
      this.prisma,
      session.targetTransactionId,
      userId,
      amount,
    );

    await this.prisma.botSession.delete({ where: { id: session.id } });

    if (!tx) {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "❌ Transaksi sudah dihapus atau tidak ditemukan.",
      });
      return;
    }

    if (session.sourceMessageId) {
      const todayIso = getWibDateParts(this.now()).isoDate;
      const view = buildTransactionStatusView(tx, todayIso);
      await this.telegram.editMessageText({
        chatId: ctx.chatId,
        messageId: Number(session.sourceMessageId),
        text: view.text,
        inlineKeyboard: view.inlineKeyboard,
      });
    }

    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: `✅ Nominal diubah menjadi <b>${formatIdr(amount)}</b>.`,
    });
  }

  private async handleDateInput(
    ctx: TelegramTextContext,
    userId: string,
    session: {
      id: string;
      targetTransactionId: string | null;
      sourceMessageId: bigint | null;
    },
  ): Promise<void> {
    const parsedIso = parseFlexibleDateInput(ctx.text);
    if (!parsedIso) {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "⚠️ Format tanggal tidak valid. Ketik seperti <code>2026-10-28</code> atau <code>28/10/2026</code>.\nKetik /cancel untuk membatalkan.",
      });
      return;
    }

    if (!session.targetTransactionId) {
      await this.prisma.botSession.delete({ where: { id: session.id } });
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "❌ Transaksi tidak ditemukan.",
      });
      return;
    }

    const tx = await updateTransactionDate(
      this.prisma,
      session.targetTransactionId,
      userId,
      parsedIso,
    );

    await this.prisma.botSession.delete({ where: { id: session.id } });

    if (!tx) {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "❌ Transaksi sudah dihapus atau tidak ditemukan.",
      });
      return;
    }

    if (session.sourceMessageId) {
      const todayIso = getWibDateParts(this.now()).isoDate;
      const view = buildTransactionStatusView(tx, todayIso);
      await this.telegram.editMessageText({
        chatId: ctx.chatId,
        messageId: Number(session.sourceMessageId),
        text: view.text,
        inlineKeyboard: view.inlineKeyboard,
      });
    }

    await this.telegram.sendMessage({
      chatId: ctx.chatId,
      text: `✅ Tanggal diubah menjadi <b>${formatWibShortDate(parsedIso)}</b>.`,
    });
  }

  public async handlePhoto(ctx: TelegramPhotoContext): Promise<void> {
    if (!this.receiptStorage) {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: "❌ Penyimpanan foto struk belum dikonfigurasi.",
      });
      return;
    }

    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      ctx.telegramUsername,
    );

    await processReceiptPhoto(
      {
        prisma: this.prisma,
        telegram: this.telegram,
        ai: this.ai,
        receiptStorage: this.receiptStorage,
        now: this.now,
      },
      ctx,
      user,
    );
  }

  public async handleCallback(ctx: TelegramCallbackContext): Promise<void> {
    await this.telegram.answerCallbackQuery(ctx.callbackQueryId);

    const data = ctx.data;
    if (!data || !ctx.chatId || !ctx.messageId) return;

    const user = await ensureUserByTelegramId(
      this.prisma,
      ctx.telegramUserId,
      null,
    );

    if (data.startsWith("rcok:")) {
      await this.prisma.botSession.deleteMany({
        where: { userId: user.id, telegramChatId: BigInt(ctx.chatId) },
      });
      await confirmReceiptFlow(
        { prisma: this.prisma, telegram: this.telegram, now: this.now },
        {
          chatId: ctx.chatId,
          messageId: ctx.messageId,
          userId: user.id,
          budgetAlertEnabled: user.budgetAlertEnabled,
          txId: data.slice(5),
        },
      );
    } else if (data.startsWith("rcno:")) {
      await this.prisma.botSession.deleteMany({
        where: { userId: user.id, telegramChatId: BigInt(ctx.chatId) },
      });
      if (this.receiptStorage) {
        await cancelReceiptFlow(
          {
            prisma: this.prisma,
            telegram: this.telegram,
            receiptStorage: this.receiptStorage,
          },
          {
            chatId: ctx.chatId,
            messageId: ctx.messageId,
            userId: user.id,
            txId: data.slice(5),
          },
        );
      }
    } else if (data.startsWith("edit:")) {
      await this.cbEdit(ctx, user.id, data.slice(5));
    } else if (data.startsWith("del:")) {
      await this.cbDelete(ctx, user.id, data.slice(4));
    } else if (data.startsWith("undo:")) {
      await this.cbUndo(ctx, user.id, data.slice(5));
    } else if (data.startsWith("delall:")) {
      await this.cbDeleteAll(ctx, user.id, data.slice(7));
    } else if (data.startsWith("undoall:")) {
      await this.cbUndoAll(ctx, user.id, data.slice(8));
    } else if (data.startsWith("ea:")) {
      await this.cbEditAmount(ctx, user.id, data.slice(3));
    } else if (data.startsWith("ec:")) {
      await this.cbEditCategory(ctx, user.id, data.slice(3));
    } else if (data.startsWith("ed:")) {
      await this.cbEditDate(ctx, user.id, data.slice(3));
    } else if (data.startsWith("eb:")) {
      await this.cbEditBack(ctx, user.id, data.slice(3));
    } else if (data.startsWith("sc:")) {
      await this.cbSelectCategory(ctx, user.id, data);
    } else if (data.startsWith("sd:")) {
      await this.cbSelectDate(ctx, user.id, data);
    } else if (data === "help:guide") {
      await this.telegram.sendMessage({
        chatId: ctx.chatId,
        text: [
          "📖 <b>Cara Pakai</b>",
          "Kirim pengeluaran seperti <code>ayam geprek 25rb</code> atau kirim foto struk langsung (bukan dokumen).",
        ].join("\n"),
      });
    }
  }

  private async cbEdit(
    ctx: TelegramCallbackContext,
    userId: string,
    txId: string,
  ): Promise<void> {
    const tx = await findTransactionForUser(this.prisma, txId, userId);
    if (!tx || (tx.status !== "CONFIRMED" && tx.status !== "PENDING")) return;

    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: formatEditMenu(tx),
      inlineKeyboard: editMenuKeyboard(txId),
    });
  }

  private async cbEditAmount(
    ctx: TelegramCallbackContext,
    userId: string,
    txId: string,
  ): Promise<void> {
    const tx = await findTransactionForUser(this.prisma, txId, userId);
    if (!tx || (tx.status !== "CONFIRMED" && tx.status !== "PENDING")) return;

    const expiresAt = new Date(this.now().getTime() + 5 * 60 * 1000);
    await this.prisma.botSession.upsert({
      where: {
        userId_telegramChatId: {
          userId,
          telegramChatId: BigInt(ctx.chatId!),
        },
      },
      update: {
        state: "AWAIT_AMOUNT",
        targetTransactionId: txId,
        sourceMessageId: BigInt(ctx.messageId!),
        expiresAt,
      },
      create: {
        userId,
        telegramChatId: BigInt(ctx.chatId!),
        state: "AWAIT_AMOUNT",
        targetTransactionId: txId,
        sourceMessageId: BigInt(ctx.messageId!),
        expiresAt,
      },
    });

    await this.telegram.sendMessage({
      chatId: ctx.chatId!,
      text: "Ketik nominal baru (contoh: <code>30000</code>, <code>30.000</code>, atau <code>25rb</code>):",
      inlineKeyboard: [[{ text: "❌ Batal", callback_data: `eb:${txId}` }]],
    });
  }

  private async cbEditCategory(
    ctx: TelegramCallbackContext,
    userId: string,
    txId: string,
  ): Promise<void> {
    const tx = await findTransactionForUser(this.prisma, txId, userId);
    if (!tx || (tx.status !== "CONFIRMED" && tx.status !== "PENDING")) return;

    const categories = await getAllCategoriesForUser(this.prisma, userId);

    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: "📂 Pilih kategori baru:",
      inlineKeyboard: categoryPickerKeyboard(categories, txId),
    });
  }

  private async cbSelectCategory(
    ctx: TelegramCallbackContext,
    userId: string,
    data: string,
  ): Promise<void> {
    const parts = data.split(":");
    if (parts.length < 3) return;
    const txId = fromCompactUuid(parts[1]!);
    const catId = fromCompactUuid(parts[2]!);

    const categories = await getAllCategoriesForUser(this.prisma, userId);
    const match = categories.find(
      (c) => c.id === catId || c.id.startsWith(parts[2]!),
    );
    if (!match) return;

    const tx = await updateTransactionCategory(
      this.prisma,
      txId,
      userId,
      match.id,
    );
    if (!tx) return;

    const todayIso = getWibDateParts(this.now()).isoDate;
    const view = buildTransactionStatusView(tx, todayIso);
    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: view.text,
      inlineKeyboard: view.inlineKeyboard,
    });
  }

  private async cbEditDate(
    ctx: TelegramCallbackContext,
    userId: string,
    txId: string,
  ): Promise<void> {
    const tx = await findTransactionForUser(this.prisma, txId, userId);
    if (!tx || (tx.status !== "CONFIRMED" && tx.status !== "PENDING")) return;

    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: "📅 Pilih tanggal baru:",
      inlineKeyboard: datePickerKeyboard(txId),
    });
  }

  private async cbSelectDate(
    ctx: TelegramCallbackContext,
    userId: string,
    data: string,
  ): Promise<void> {
    const parts = data.split(":");
    if (parts.length < 3) return;
    const txId = parts[1]!;
    const offsetStr = parts[2]!;

    const existing = await findTransactionForUser(this.prisma, txId, userId);
    if (!existing || (existing.status !== "CONFIRMED" && existing.status !== "PENDING")) return;

    if (offsetStr === "custom") {
      const expiresAt = new Date(this.now().getTime() + 5 * 60 * 1000);
      await this.prisma.botSession.upsert({
        where: {
          userId_telegramChatId: {
            userId,
            telegramChatId: BigInt(ctx.chatId!),
          },
        },
        update: {
          state: "AWAIT_DATE",
          targetTransactionId: txId,
          sourceMessageId: BigInt(ctx.messageId!),
          expiresAt,
        },
        create: {
          userId,
          telegramChatId: BigInt(ctx.chatId!),
          state: "AWAIT_DATE",
          targetTransactionId: txId,
          sourceMessageId: BigInt(ctx.messageId!),
          expiresAt,
        },
      });

      await this.telegram.sendMessage({
        chatId: ctx.chatId!,
        text: "Ketik tanggal dalam format <code>YYYY-MM-DD</code> atau <code>DD/MM/YYYY</code> (contoh: <code>2026-10-28</code>):",
        inlineKeyboard: [[{ text: "❌ Batal", callback_data: `eb:${txId}` }]],
      });
      return;
    }

    const offset = Number(offsetStr);
    if (!Number.isInteger(offset) || offset < 0) return;

    const todayIso = getWibDateParts(this.now()).isoDate;
    const newDate = shiftWibIsoDate(todayIso, -offset);

    const tx = await updateTransactionDate(this.prisma, txId, userId, newDate);
    if (!tx) return;

    const view = buildTransactionStatusView(tx, todayIso);
    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: view.text,
      inlineKeyboard: view.inlineKeyboard,
    });
  }

  private async cbEditBack(
    ctx: TelegramCallbackContext,
    userId: string,
    txId: string,
  ): Promise<void> {
    await this.prisma.botSession.deleteMany({
      where: {
        userId,
        telegramChatId: BigInt(ctx.chatId!),
      },
    });

    const tx = await findTransactionForUser(this.prisma, txId, userId);
    if (!tx || (tx.status !== "CONFIRMED" && tx.status !== "PENDING")) return;

    const todayIso = getWibDateParts(this.now()).isoDate;
    const view = buildTransactionStatusView(tx, todayIso);
    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: view.text,
      inlineKeyboard: view.inlineKeyboard,
    });
  }

  private async cbDelete(
    ctx: TelegramCallbackContext,
    userId: string,
    txId: string,
  ): Promise<void> {
    const tx = await softDeleteTransaction(this.prisma, txId, userId);
    if (!tx) return;

    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: formatDeletedMessage(tx),
      inlineKeyboard: undoKeyboard(txId),
    });
  }

  private async cbUndo(
    ctx: TelegramCallbackContext,
    userId: string,
    txId: string,
  ): Promise<void> {
    const tx = await undoDeleteTransaction(this.prisma, txId, userId);
    if (!tx) return;

    const todayIso = getWibDateParts(this.now()).isoDate;
    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: formatSingleConfirmation(
        tx,
        tx.transactionDate.toISOString().slice(0, 10),
        todayIso,
      ),
      inlineKeyboard: singleConfirmationKeyboard(txId),
    });
  }

  private async cbDeleteAll(
    ctx: TelegramCallbackContext,
    userId: string,
    anchorTxId: string,
  ): Promise<void> {
    const deleted: readonly TransactionWithCategory[] =
      await softDeleteMessageTransactions(this.prisma, anchorTxId, userId);
    if (deleted.length === 0) return;

    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: formatDeletedAllMessage(deleted.length),
      inlineKeyboard: undoAllKeyboard(anchorTxId),
    });
  }

  private async cbUndoAll(
    ctx: TelegramCallbackContext,
    userId: string,
    anchorTxId: string,
  ): Promise<void> {
    const restored = await undoDeleteMessageTransactions(
      this.prisma,
      anchorTxId,
      userId,
    );
    if (restored.length === 0) return;

    if (restored.length === 1) {
      const tx = restored[0]!;
      const todayIso = getWibDateParts(this.now()).isoDate;
      await this.telegram.editMessageText({
        chatId: ctx.chatId!,
        messageId: ctx.messageId!,
        text: formatSingleConfirmation(
          tx,
          tx.transactionDate.toISOString().slice(0, 10),
          todayIso,
        ),
        inlineKeyboard: singleConfirmationKeyboard(tx.id),
      });
      return;
    }

    const totalAmount = sumIdr(restored.map((t) => t.amount));
    await this.telegram.editMessageText({
      chatId: ctx.chatId!,
      messageId: ctx.messageId!,
      text: formatMultiConfirmation(restored, totalAmount),
      inlineKeyboard: multiConfirmationKeyboard(restored),
    });
  }
}
