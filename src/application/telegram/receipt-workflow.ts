import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { IAiFinanceService } from "@/domain/ports/ai-finance-service";
import type { IReceiptStorage } from "@/domain/ports/receipt-storage";
import type { ITelegramClient } from "@/domain/ports/telegram-client";
import { toPositiveIdr } from "@/domain/money/idr";
import {
  inferImageMimeType,
  type ReceiptRawItemsPayload,
} from "@/domain/receipt/receipt-types";
import { buildWibDatePromptContext, getWibDateParts } from "@/domain/time/wib";
import { MAX_RECEIPT_FILE_BYTES } from "@/infrastructure/security/payload-guardrails";
import { createAiLog } from "@/infrastructure/db/ai-log-repository";
import { checkBudgetAlertsForSavedAmounts } from "@/infrastructure/db/budget-repository";
import {
  getAllCategoriesForUser,
  resolveCategoryBySlug,
} from "@/infrastructure/db/category-repository";
import {
  cancelPendingTransaction,
  confirmPendingTransaction,
  createTransaction,
  findTransactionForUser,
  hasTransactionsForTelegramMessage,
  isPrismaUniqueConstraintError,
} from "@/infrastructure/db/transaction-repository";
import type { TelegramPhotoContext } from "@/application/telegram/webhook-handler";
import {
  formatAiError,
  formatAiTimeout,
  formatBudgetAlerts,
  formatReceiptCancelled,
  formatReceiptConfirmed,
  formatReceiptOversizedOrInvalid,
  formatReceiptPreview,
  formatReceiptScanningPlaceholder,
  formatReceiptUnreadable,
  receiptPreviewKeyboard,
  singleConfirmationKeyboard,
} from "@/application/telegram/message-formatter";

export interface ReceiptWorkflowDeps {
  readonly prisma: PrismaClient;
  readonly telegram: ITelegramClient;
  readonly ai: IAiFinanceService;
  readonly receiptStorage: IReceiptStorage;
  readonly now: () => Date;
}

async function publishPlaceholderResult(params: {
  readonly telegram: ITelegramClient;
  readonly chatId: number;
  readonly placeholderMessageId: number | null;
  readonly text: string;
  readonly inlineKeyboard?: ReturnType<typeof receiptPreviewKeyboard>;
}): Promise<void> {
  if (params.placeholderMessageId !== null) {
    await params.telegram.editMessageText({
      chatId: params.chatId,
      messageId: params.placeholderMessageId,
      text: params.text,
      inlineKeyboard: params.inlineKeyboard,
    });
    return;
  }

  await params.telegram.sendMessage({
    chatId: params.chatId,
    text: params.text,
    inlineKeyboard: params.inlineKeyboard,
  });
}

export async function processReceiptPhoto(
  deps: ReceiptWorkflowDeps,
  ctx: TelegramPhotoContext,
  user: { readonly id: string },
): Promise<void> {
  // DB-backed idempotency protection before download or Gemini Vision
  const alreadySaved = await hasTransactionsForTelegramMessage(
    deps.prisma,
    user.id,
    ctx.chatId,
    ctx.messageId,
  );
  if (alreadySaved) {
    return;
  }

  await deps.telegram.sendChatAction(ctx.chatId, "typing");
  const placeholder = await deps.telegram.sendMessage({
    chatId: ctx.chatId,
    text: formatReceiptScanningPlaceholder(),
  });
  const placeholderMessageId = placeholder?.messageId ?? null;

  const nowDate = deps.now();
  const startMs = Date.now();

  let downloaded;
  try {
    downloaded = await deps.telegram.downloadFile(ctx.photo.file_id);
  } catch {
    await createAiLog(deps.prisma, {
      userId: user.id,
      taskType: "SCAN_RECEIPT",
      status: "API_ERROR",
      latencyMs: Date.now() - startMs,
      errorCode: "TELEGRAM_DOWNLOAD_FAILED",
    });
    await publishPlaceholderResult({
      telegram: deps.telegram,
      chatId: ctx.chatId,
      placeholderMessageId,
      text: formatAiError(),
    });
    return;
  }

  const mimeType = inferImageMimeType({
    headerContentType: downloaded.mimeType,
    filePath: downloaded.filePath,
    buffer: downloaded.buffer,
  });

  if (
    downloaded.buffer.byteLength === 0 ||
    downloaded.buffer.byteLength > MAX_RECEIPT_FILE_BYTES ||
    !mimeType
  ) {
    await createAiLog(deps.prisma, {
      userId: user.id,
      taskType: "SCAN_RECEIPT",
      status: "VALIDATION_FAILED",
      latencyMs: Date.now() - startMs,
      errorCode:
        downloaded.buffer.byteLength > MAX_RECEIPT_FILE_BYTES
          ? "FILE_TOO_LARGE"
          : "UNSUPPORTED_MIME",
    });
    await publishPlaceholderResult({
      telegram: deps.telegram,
      chatId: ctx.chatId,
      placeholderMessageId,
      text: formatReceiptOversizedOrInvalid(),
    });
    return;
  }

  const userCategories = await getAllCategoriesForUser(deps.prisma, user.id);
  const availableSlugs = userCategories.map((c) => c.slug);
  const dateContext = buildWibDatePromptContext(nowDate);

  let extracted;
  try {
    extracted = await deps.ai.extractReceiptImage(
      downloaded.buffer,
      mimeType,
      dateContext,
      availableSlugs,
    );
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error(`[receipt-workflow] ✗ Gagal ekstraksi struk: ${errMsg}`);
    const latencyMs = Date.now() - startMs;
    const isTimeout =
      error instanceof Error && error.name === "AiTimeoutError";

    await createAiLog(deps.prisma, {
      userId: user.id,
      taskType: "SCAN_RECEIPT",
      status: isTimeout ? "RATE_LIMITED" : "API_ERROR",
      latencyMs,
      errorCode: isTimeout
        ? "TIMEOUT"
        : error instanceof Error
          ? error.message.slice(0, 100)
          : "API_ERROR",
    });

    await publishPlaceholderResult({
      telegram: deps.telegram,
      chatId: ctx.chatId,
      placeholderMessageId,
      text: isTimeout ? formatAiTimeout() : formatAiError(),
    });
    return;
  }

  const latencyMs = Date.now() - startMs;

  // Anti-hallucination guard: never guess totals or save unreadable receipts
  if (!extracted.readable || extracted.amount === null || extracted.amount <= 0) {
    await createAiLog(deps.prisma, {
      userId: user.id,
      taskType: "SCAN_RECEIPT",
      status: "VALIDATION_FAILED",
      latencyMs,
      errorCode: "RECEIPT_UNREADABLE",
    });

    await publishPlaceholderResult({
      telegram: deps.telegram,
      chatId: ctx.chatId,
      placeholderMessageId,
      text: formatReceiptUnreadable(extracted.unreadable_reason),
    });
    return;
  }

  await createAiLog(deps.prisma, {
    userId: user.id,
    taskType: "SCAN_RECEIPT",
    status: "SUCCESS",
    latencyMs,
  });

  const category = await resolveCategoryBySlug(
    deps.prisma,
    extracted.category_slug,
    user.id,
  );
  if (!category) {
    await publishPlaceholderResult({
      telegram: deps.telegram,
      chatId: ctx.chatId,
      placeholderMessageId,
      text: formatAiError(),
    });
    return;
  }

  const todayIso = getWibDateParts(nowDate).isoDate;
  const resolvedDate = extracted.transaction_date ?? todayIso;
  const dateInferred =
    extracted.date_inferred || extracted.transaction_date === null;
  const txId = randomUUID();

  const storedRef = await deps.receiptStorage.savePrivateReceipt({
    userId: user.id,
    transactionId: txId,
    buffer: downloaded.buffer,
    mimeType,
  });

  const rawPayload: ReceiptRawItemsPayload = {
    tax_amount: extracted.tax_amount,
    discount_amount: extracted.discount_amount,
    date_inferred: dateInferred,
    telegram_preview_message_id: placeholderMessageId,
    items: extracted.raw_items,
  };

  try {
    const amount = toPositiveIdr(extracted.amount);
    const description = extracted.merchant
      ? `Struk ${extracted.merchant}`
      : ctx.caption?.trim() || "Belanja (Struk)";

    const tx = await createTransaction(deps.prisma, {
      id: txId,
      userId: user.id,
      categoryId: category.id,
      amount,
      description,
      merchant: extracted.merchant ?? null,
      transactionDate: resolvedDate,
      source: "TELEGRAM_RECEIPT",
      status: "PENDING",
      idempotencyKey: `tg:${ctx.chatId}:${ctx.messageId}:0`,
      telegramChatId: ctx.chatId,
      telegramMessageId: ctx.messageId,
      receiptPath: storedRef.relativePath,
      rawItems: rawPayload,
    });

    await publishPlaceholderResult({
      telegram: deps.telegram,
      chatId: ctx.chatId,
      placeholderMessageId,
      text: formatReceiptPreview(tx, todayIso),
      inlineKeyboard: receiptPreviewKeyboard(tx.id),
    });
  } catch (error) {
    await deps.receiptStorage.deletePrivateReceipt(storedRef.relativePath);
    if (isPrismaUniqueConstraintError(error)) {
      return;
    }
    throw error;
  }
}

export async function confirmReceiptFlow(
  deps: Omit<ReceiptWorkflowDeps, "ai" | "receiptStorage">,
  params: {
    readonly chatId: number;
    readonly messageId: number;
    readonly userId: string;
    readonly budgetAlertEnabled: boolean;
    readonly txId: string;
  },
): Promise<void> {
  const confirmed = await confirmPendingTransaction(
    deps.prisma,
    params.txId,
    params.userId,
  );
  if (!confirmed) {
    return;
  }

  const monthKey = confirmed.transactionDate.toISOString().slice(0, 7);
  const alerts = await checkBudgetAlertsForSavedAmounts(deps.prisma, {
    userId: params.userId,
    monthKey,
    budgetAlertEnabled: params.budgetAlertEnabled,
    savedByCategory: new Map([[confirmed.categoryId, confirmed.amount]]),
  });

  const todayIso = getWibDateParts(deps.now()).isoDate;
  const text =
    formatReceiptConfirmed(confirmed, todayIso) + formatBudgetAlerts(alerts);

  await deps.telegram.editMessageText({
    chatId: params.chatId,
    messageId: params.messageId,
    text,
    inlineKeyboard: singleConfirmationKeyboard(confirmed.id),
  });
}

export async function cancelReceiptFlow(
  deps: Pick<ReceiptWorkflowDeps, "prisma" | "telegram" | "receiptStorage">,
  params: {
    readonly chatId: number;
    readonly messageId: number | null;
    readonly userId: string;
    readonly txId: string;
  },
): Promise<void> {
  const existing = await findTransactionForUser(
    deps.prisma,
    params.txId,
    params.userId,
  );
  if (!existing || existing.status !== "PENDING") {
    return;
  }

  const cancelled = await cancelPendingTransaction(
    deps.prisma,
    params.txId,
    params.userId,
  );
  if (!cancelled) {
    return;
  }

  if (existing.receiptPath) {
    await deps.receiptStorage.deletePrivateReceipt(existing.receiptPath);
  }

  if (params.messageId !== null) {
    await deps.telegram.editMessageText({
      chatId: params.chatId,
      messageId: params.messageId,
      text: formatReceiptCancelled(cancelled),
      inlineKeyboard: [],
    });
  } else {
    await deps.telegram.sendMessage({
      chatId: params.chatId,
      text: formatReceiptCancelled(cancelled),
    });
  }
}
