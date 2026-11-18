import type { PrismaClient, Transaction } from "@/generated/prisma/client";
import type { TransactionSource, TransactionStatus } from "@/generated/prisma/enums";
import { getWibMonthDateRange, parseIsoDateToUtcDate } from "@/domain/time/wib";

export interface CreateTransactionInput {
  readonly id?: string;
  readonly userId: string;
  readonly categoryId: string;
  readonly amount: bigint;
  readonly description: string;
  readonly merchant: string | null;
  readonly transactionDate: string; // YYYY-MM-DD
  readonly source: TransactionSource;
  readonly status: TransactionStatus;
  readonly idempotencyKey: string | null;
  readonly telegramChatId: number | null;
  readonly telegramMessageId: number | null;
  readonly receiptPath?: string | null;
  readonly rawItems?: unknown;
}

export interface TransactionWithCategory extends Transaction {
  category: {
    id: string;
    name: string;
    slug: string;
    icon: string;
    colorToken?: string;
  };
}

export interface DashboardTransactionFilter {
  readonly userId: string;
  readonly search?: string;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly categoryIds?: readonly string[];
  readonly source?: TransactionSource;
  readonly statusFilter?: "CONFIRMED" | "PENDING" | "EXPIRED" | "ALL_ACTIVE";
  readonly page?: number;
  readonly pageSize?: number;
}

export interface PaginatedTransactions {
  readonly items: readonly TransactionWithCategory[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface SpendingByCategory {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly categorySlug: string;
  readonly categoryIcon: string;
  readonly totalSpent: bigint;
  readonly transactionCount: number;
}

export interface PeriodSummary {
  readonly totalSpent: bigint;
  readonly transactionCount: number;
  readonly topCategories: readonly SpendingByCategory[];
}

const categorySelect = {
  id: true,
  name: true,
  slug: true,
  icon: true,
  colorToken: true,
} as const;

export function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Creates a single transaction (Optimistic Save = CONFIRMED, Receipt = PENDING).
 */
export async function createTransaction(
  prisma: PrismaClient,
  input: CreateTransactionInput,
): Promise<TransactionWithCategory> {
  return prisma.transaction.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      userId: input.userId,
      categoryId: input.categoryId,
      amount: input.amount,
      description: input.description,
      merchant: input.merchant,
      transactionDate: parseIsoDateToUtcDate(input.transactionDate),
      source: input.source,
      status: input.status,
      idempotencyKey: input.idempotencyKey,
      telegramChatId:
        input.telegramChatId !== null ? BigInt(input.telegramChatId) : null,
      telegramMessageId:
        input.telegramMessageId !== null
          ? BigInt(input.telegramMessageId)
          : null,
      receiptPath: input.receiptPath ?? null,
      rawItems: input.rawItems ?? undefined,
    },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

/**
 * Creates multiple transactions atomically within a single DB transaction.
 * Used for multi-expense messages.
 */
export async function createMultipleTransactions(
  prisma: PrismaClient,
  inputs: readonly CreateTransactionInput[],
): Promise<readonly TransactionWithCategory[]> {
  return prisma.$transaction(
    inputs.map((input) =>
      prisma.transaction.create({
        data: {
          userId: input.userId,
          categoryId: input.categoryId,
          amount: input.amount,
          description: input.description,
          merchant: input.merchant,
          transactionDate: parseIsoDateToUtcDate(input.transactionDate),
          source: input.source,
          status: input.status,
          idempotencyKey: input.idempotencyKey,
          telegramChatId:
            input.telegramChatId !== null
              ? BigInt(input.telegramChatId)
              : null,
          telegramMessageId:
            input.telegramMessageId !== null
              ? BigInt(input.telegramMessageId)
              : null,
          receiptPath: input.receiptPath ?? null,
          rawItems: input.rawItems ?? undefined,
        },
        include: {
          category: { select: categorySelect },
        },
      }),
    ),
  ) as Promise<readonly TransactionWithCategory[]>;
}

/**
 * Checks whether transactions already exist for a given Telegram idempotency prefix.
 */
export async function hasTransactionsForTelegramMessage(
  prisma: PrismaClient,
  userId: string,
  chatId: number,
  messageId: number,
): Promise<boolean> {
  const existing = await prisma.transaction.findFirst({
    where: {
      userId,
      telegramChatId: BigInt(chatId),
      telegramMessageId: BigInt(messageId),
    },
    select: { id: true },
  });
  return existing !== null;
}

export async function findTransactionForUser(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
): Promise<TransactionWithCategory | null> {
  return prisma.transaction.findFirst({
    where: { id: transactionId, userId },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory | null>;
}

export async function updateTransactionAmount(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
  newAmount: bigint,
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(prisma, transactionId, userId);
  if (
    !existing ||
    (existing.status !== "CONFIRMED" && existing.status !== "PENDING")
  ) {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: { amount: newAmount },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

export async function updateTransactionCategory(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
  newCategoryId: string,
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(prisma, transactionId, userId);
  if (
    !existing ||
    (existing.status !== "CONFIRMED" && existing.status !== "PENDING")
  ) {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: { categoryId: newCategoryId },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

export async function updateTransactionDate(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
  newDate: string, // YYYY-MM-DD
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(prisma, transactionId, userId);
  if (
    !existing ||
    (existing.status !== "CONFIRMED" && existing.status !== "PENDING")
  ) {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: { transactionDate: parseIsoDateToUtcDate(newDate) },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

/**
 * Transitions a PENDING receipt transaction owned by `userId` to CONFIRMED.
 * Returns null if not found or no longer PENDING.
 */
export async function confirmPendingTransaction(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(prisma, transactionId, userId);
  if (!existing || existing.status !== "PENDING") {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: { status: "CONFIRMED" },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

/**
 * Transitions a PENDING receipt transaction owned by `userId` to CANCELLED.
 */
export async function cancelPendingTransaction(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(prisma, transactionId, userId);
  if (!existing || existing.status !== "PENDING") {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: { status: "CANCELLED" },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

/**
 * Finds the most recent PENDING receipt transaction for a user inside a Telegram chat
 * so `/cancel` can abort active receipt confirmation per PRD FR-01.
 */
export async function findLatestPendingReceiptForChat(
  prisma: PrismaClient,
  userId: string,
  telegramChatId: number,
): Promise<TransactionWithCategory | null> {
  return prisma.transaction.findFirst({
    where: {
      userId,
      telegramChatId: BigInt(telegramChatId),
      source: "TELEGRAM_RECEIPT",
      status: "PENDING",
    },
    include: {
      category: { select: categorySelect },
    },
    orderBy: { createdAt: "desc" },
  }) as Promise<TransactionWithCategory | null>;
}

/**
 * Marks stale PENDING transactions created before `cutoffDate` (default 24h ago) as EXPIRED.
 */
export async function expireStalePendingTransactions(
  prisma: PrismaClient,
  cutoffDate: Date,
): Promise<number> {
  const result = await prisma.transaction.updateMany({
    where: {
      status: "PENDING",
      createdAt: { lt: cutoffDate },
    },
    data: { status: "EXPIRED" },
  });
  return result.count;
}

/**
 * Soft-deletes a transaction owned by `userId` by setting status = DELETED and recording deletedAt.
 */
export async function softDeleteTransaction(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(prisma, transactionId, userId);
  if (!existing) {
    return null;
  }
  if (existing.status === "DELETED") {
    return existing;
  }
  if (existing.status !== "CONFIRMED") {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: {
      status: "DELETED",
      deletedAt: new Date(),
    },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

/**
 * Undoes a soft-delete owned by `userId`: restores status to CONFIRMED and clears deletedAt.
 */
export async function undoDeleteTransaction(
  prisma: PrismaClient,
  transactionId: string,
  userId: string,
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(prisma, transactionId, userId);
  if (!existing) {
    return null;
  }
  if (existing.status === "CONFIRMED") {
    return existing;
  }
  if (existing.status !== "DELETED") {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: {
      status: "CONFIRMED",
      deletedAt: null,
    },
    include: {
      category: { select: categorySelect },
    },
  }) as Promise<TransactionWithCategory>;
}

/**
 * Soft-deletes all confirmed transactions originated from the same multi-expense Telegram message.
 */
export async function softDeleteMessageTransactions(
  prisma: PrismaClient,
  anchorTransactionId: string,
  userId: string,
): Promise<readonly TransactionWithCategory[]> {
  const anchor = await findTransactionForUser(
    prisma,
    anchorTransactionId,
    userId,
  );
  if (!anchor) {
    return [];
  }

  if (anchor.telegramChatId === null || anchor.telegramMessageId === null) {
    const deleted = await softDeleteTransaction(prisma, anchor.id, userId);
    return deleted ? [deleted] : [];
  }

  const siblings = (await prisma.transaction.findMany({
    where: {
      userId,
      telegramChatId: anchor.telegramChatId,
      telegramMessageId: anchor.telegramMessageId,
      status: { not: "DELETED" },
    },
    include: { category: { select: categorySelect } },
    orderBy: { createdAt: "asc" },
  })) as TransactionWithCategory[];

  if (siblings.length === 0) {
    return [];
  }

  await prisma.transaction.updateMany({
    where: {
      id: { in: siblings.map((s) => s.id) },
      userId,
    },
    data: {
      status: "DELETED",
      deletedAt: new Date(),
    },
  });

  return siblings;
}

/**
 * Restores all deleted transactions originated from the same multi-expense Telegram message.
 */
export async function undoDeleteMessageTransactions(
  prisma: PrismaClient,
  anchorTransactionId: string,
  userId: string,
): Promise<readonly TransactionWithCategory[]> {
  const anchor = await findTransactionForUser(
    prisma,
    anchorTransactionId,
    userId,
  );
  if (!anchor) {
    return [];
  }

  if (anchor.telegramChatId === null || anchor.telegramMessageId === null) {
    const restored = await undoDeleteTransaction(prisma, anchor.id, userId);
    return restored ? [restored] : [];
  }

  const deletedSiblings = (await prisma.transaction.findMany({
    where: {
      userId,
      telegramChatId: anchor.telegramChatId,
      telegramMessageId: anchor.telegramMessageId,
      status: "DELETED",
    },
    include: { category: { select: categorySelect } },
    orderBy: { createdAt: "asc" },
  })) as TransactionWithCategory[];

  if (deletedSiblings.length === 0) {
    return [];
  }

  await prisma.transaction.updateMany({
    where: {
      id: { in: deletedSiblings.map((s) => s.id) },
      userId,
    },
    data: {
      status: "CONFIRMED",
      deletedAt: null,
    },
  });

  return deletedSiblings;
}

/**
 * Aggregates CONFIRMED spending for a user in a given inclusive ISO date range.
 */
export async function getPeriodSummary(
  prisma: PrismaClient,
  userId: string,
  startDate: string, // YYYY-MM-DD (inclusive)
  endDate: string, // YYYY-MM-DD (inclusive)
): Promise<PeriodSummary> {
  const where = {
    userId,
    status: "CONFIRMED" as const,
    transactionDate: {
      gte: parseIsoDateToUtcDate(startDate),
      lte: parseIsoDateToUtcDate(endDate),
    },
  };

  const [aggregate, groupBy] = await Promise.all([
    prisma.transaction.aggregate({
      where,
      _sum: { amount: true },
      _count: true,
    }),
    prisma.transaction.groupBy({
      by: ["categoryId"],
      where,
      _sum: { amount: true },
      _count: true,
      orderBy: { _sum: { amount: "desc" } },
      take: 5,
    }),
  ]);

  const categoryIds = groupBy.map((g) => g.categoryId);
  const categories =
    categoryIds.length > 0
      ? await prisma.category.findMany({
          where: { id: { in: categoryIds } },
          select: categorySelect,
        })
      : [];

  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const topCategories: SpendingByCategory[] = groupBy
    .map((g) => {
      const cat = categoryMap.get(g.categoryId);
      if (!cat) return null;
      return {
        categoryId: cat.id,
        categoryName: cat.name,
        categorySlug: cat.slug,
        categoryIcon: cat.icon,
        totalSpent: g._sum.amount ?? 0n,
        transactionCount: g._count,
      };
    })
    .filter((x): x is SpendingByCategory => x !== null);

  return {
    totalSpent: aggregate._sum.amount ?? 0n,
    transactionCount: aggregate._count,
    topCategories,
  };
}

/**
 * Gets total CONFIRMED spending for a user in a specific month (YYYY-MM).
 */
export async function getMonthlySpending(
  prisma: PrismaClient,
  userId: string,
  monthKey: string, // YYYY-MM
): Promise<bigint> {
  const { startIso, endIso } = getWibMonthDateRange(monthKey);

  const result = await prisma.transaction.aggregate({
    where: {
      userId,
      status: "CONFIRMED",
      transactionDate: {
        gte: parseIsoDateToUtcDate(startIso),
        lte: parseIsoDateToUtcDate(endIso),
      },
    },
    _sum: { amount: true },
  });

  return result._sum.amount ?? 0n;
}

/**
 * Gets total CONFIRMED spending for a user in a specific month for a specific category.
 */
export async function getMonthlyCategorySpending(
  prisma: PrismaClient,
  userId: string,
  categoryId: string,
  monthKey: string,
): Promise<bigint> {
  const { startIso, endIso } = getWibMonthDateRange(monthKey);

  const result = await prisma.transaction.aggregate({
    where: {
      userId,
      categoryId,
      status: "CONFIRMED",
      transactionDate: {
        gte: parseIsoDateToUtcDate(startIso),
        lte: parseIsoDateToUtcDate(endIso),
      },
    },
    _sum: { amount: true },
  });

  return result._sum.amount ?? 0n;
}

/**
 * Queries transactions for the PWA Dashboard /transactions view with pagination,
 * keyword search, date window, category filter, source filter, and status filter.
 * Strictly excludes DELETED and CANCELLED records from active views.
 */
export async function listTransactionsForDashboard(
  prisma: PrismaClient,
  filter: DashboardTransactionFilter,
): Promise<PaginatedTransactions> {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filter.pageSize ?? 20));
  const skip = (page - 1) * pageSize;

  const statusWhere =
    filter.statusFilter && filter.statusFilter !== "ALL_ACTIVE"
      ? filter.statusFilter
      : { in: ["CONFIRMED" as const, "PENDING" as const, "EXPIRED" as const] };

  const search = filter.search?.trim();

  const where = {
    userId: filter.userId,
    status: statusWhere,
    ...(filter.source ? { source: filter.source } : {}),
    ...(filter.categoryIds && filter.categoryIds.length > 0
      ? { categoryId: { in: [...filter.categoryIds] } }
      : {}),
    ...(filter.startDate || filter.endDate
      ? {
          transactionDate: {
            ...(filter.startDate
              ? { gte: parseIsoDateToUtcDate(filter.startDate) }
              : {}),
            ...(filter.endDate
              ? { lte: parseIsoDateToUtcDate(filter.endDate) }
              : {}),
          },
        }
      : {}),
    ...(search && search.length > 0
      ? {
          OR: [
            { description: { contains: search, mode: "insensitive" as const } },
            { merchant: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [totalCount, items] = await Promise.all([
    prisma.transaction.count({ where }),
    prisma.transaction.findMany({
      where,
      include: { category: { select: categorySelect } },
      orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }],
      skip,
      take: pageSize,
    }) as Promise<TransactionWithCategory[]>,
  ]);

  return {
    items,
    totalCount,
    page,
    pageSize,
  };
}

export async function getRecentConfirmedTransactions(
  prisma: PrismaClient,
  userId: string,
  limit: number = 5,
  monthKey?: string,
): Promise<readonly TransactionWithCategory[]> {
  const range = monthKey ? getWibMonthDateRange(monthKey) : null;

  return prisma.transaction.findMany({
    where: {
      userId,
      status: "CONFIRMED",
      ...(range
        ? {
            transactionDate: {
              gte: parseIsoDateToUtcDate(range.startIso),
              lte: parseIsoDateToUtcDate(range.endIso),
            },
          }
        : {}),
    },
    include: { category: { select: categorySelect } },
    orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }],
    take: limit,
  }) as Promise<TransactionWithCategory[]>;
}

/**
 * Updates editable fields on an active (CONFIRMED or PENDING) transaction owned by `userId`.
 */
export async function updateTransactionDetails(
  prisma: PrismaClient,
  params: {
    readonly transactionId: string;
    readonly userId: string;
    readonly amount?: bigint;
    readonly description?: string;
    readonly merchant?: string | null;
    readonly categoryId?: string;
    readonly transactionDate?: string;
    readonly status?: "CONFIRMED";
  },
): Promise<TransactionWithCategory | null> {
  const existing = await findTransactionForUser(
    prisma,
    params.transactionId,
    params.userId,
  );
  if (
    !existing ||
    (existing.status !== "CONFIRMED" && existing.status !== "PENDING")
  ) {
    return null;
  }

  return prisma.transaction.update({
    where: { id: existing.id },
    data: {
      ...(params.amount !== undefined ? { amount: params.amount } : {}),
      ...(params.description !== undefined
        ? { description: params.description.trim() }
        : {}),
      ...(params.merchant !== undefined ? { merchant: params.merchant } : {}),
      ...(params.categoryId !== undefined
        ? { categoryId: params.categoryId }
        : {}),
      ...(params.transactionDate !== undefined
        ? { transactionDate: parseIsoDateToUtcDate(params.transactionDate) }
        : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
    },
    include: { category: { select: categorySelect } },
  }) as Promise<TransactionWithCategory>;
}

/**
 * Fetches minimal CONFIRMED rows in an inclusive ISO date range for deterministic
 * dashboard aggregations and analytics charts (zero raw SQL).
 */
export async function findConfirmedTransactionsInRange(
  prisma: PrismaClient,
  userId: string,
  startIso: string,
  endIso: string,
): Promise<
  readonly {
    id: string;
    categoryId: string;
    amount: bigint;
    transactionDate: Date;
  }[]
> {
  return prisma.transaction.findMany({
    where: {
      userId,
      status: "CONFIRMED",
      transactionDate: {
        gte: parseIsoDateToUtcDate(startIso),
        lte: parseIsoDateToUtcDate(endIso),
      },
    },
    select: {
      id: true,
      categoryId: true,
      amount: true,
      transactionDate: true,
    },
    orderBy: { transactionDate: "asc" },
  });
}
