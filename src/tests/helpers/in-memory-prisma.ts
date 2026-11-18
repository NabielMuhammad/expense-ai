import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { SYSTEM_CATEGORIES } from "@/domain/categories/system-categories";

export interface StoredUser {
  id: string;
  telegramUserId: bigint | null;
  telegramUsername: string | null;
  email: string | null;
  passwordHash: string | null;
  name: string;
  timezone: string;
  currency: string;
  monthlyReportEnabled: boolean;
  budgetAlertEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredCategory {
  id: string;
  userId: string | null;
  name: string;
  slug: string;
  icon: string;
  colorToken: string;
  isSystem: boolean;
  sortOrder: number;
  createdAt: Date;
}

export interface StoredTx {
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

export interface StoredBudget {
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

export interface StoredSession {
  id: string;
  userId: string;
  telegramChatId: bigint;
  state: string;
  targetTransactionId: string | null;
  sourceMessageId: bigint | null;
  expiresAt: Date;
}

export interface StoredAlertDelivery {
  id: string;
  userId: string;
  categoryId: string | null;
  monthKey: string;
  thresholdLevel: number;
}

export interface StoredAiLog {
  id: string;
  userId: string | null;
  taskType: string;
  status: string;
  latencyMs: number;
  errorCode: string | null;
}

export function createInMemoryPrismaHarness(nowFn: () => Date = () => new Date()) {
  const nextUuid = () => randomUUID();

  const users: StoredUser[] = [];
  const categories: StoredCategory[] = SYSTEM_CATEGORIES.map((c, idx) => ({
    id: `aaaaaaaa-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
    userId: null,
    name: c.name,
    slug: c.slug,
    icon: c.icon,
    colorToken: c.colorToken,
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
      category: {
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        icon: cat.icon,
        colorToken: cat.colorToken,
      },
    };
  };

  const matchesTxWhere = (
    tx: StoredTx,
    where: Record<string, unknown>,
  ): boolean => {
    if (where.id && typeof where.id === "string" && tx.id !== where.id) {
      return false;
    }
    if (
      where.id &&
      typeof where.id === "object" &&
      "in" in where.id &&
      !(where.id as { in: string[] }).in.includes(tx.id)
    ) {
      return false;
    }
    if (where.userId && tx.userId !== where.userId) return false;
    if (where.categoryId) {
      if (typeof where.categoryId === "string" && tx.categoryId !== where.categoryId) {
        return false;
      }
      if (
        typeof where.categoryId === "object" &&
        "in" in where.categoryId &&
        !(where.categoryId as { in: string[] }).in.includes(tx.categoryId)
      ) {
        return false;
      }
    }
    if (where.source && tx.source !== where.source) return false;
    if (where.status) {
      if (typeof where.status === "string" && tx.status !== where.status) {
        return false;
      }
      if (
        typeof where.status === "object" &&
        "not" in where.status &&
        tx.status === (where.status as { not: string }).not
      ) {
        return false;
      }
      if (
        typeof where.status === "object" &&
        "in" in where.status &&
        !(where.status as { in: string[] }).in.includes(tx.status)
      ) {
        return false;
      }
    }
    if (
      where.telegramChatId !== undefined &&
      tx.telegramChatId !== where.telegramChatId
    ) {
      return false;
    }
    if (
      where.telegramMessageId !== undefined &&
      tx.telegramMessageId !== where.telegramMessageId
    ) {
      return false;
    }
    if (where.transactionDate && typeof where.transactionDate === "object") {
      const range = where.transactionDate as { gte?: Date; lte?: Date };
      const tMs = tx.transactionDate.getTime();
      if (range.gte && tMs < range.gte.getTime()) return false;
      if (range.lte && tMs > range.lte.getTime()) return false;
    }
    if (where.createdAt && typeof where.createdAt === "object") {
      const range = where.createdAt as { lt?: Date; lte?: Date; gte?: Date };
      const cMs = tx.createdAt.getTime();
      if (range.lt && !(cMs < range.lt.getTime())) return false;
      if (range.lte && !(cMs <= range.lte.getTime())) return false;
      if (range.gte && !(cMs >= range.gte.getTime())) return false;
    }
    if (Array.isArray(where.OR)) {
      const orMatched = (where.OR as Array<Record<string, unknown>>).some(
        (cond) => {
          if (cond.description && typeof cond.description === "object") {
            const q = String(
              (cond.description as { contains: string }).contains,
            ).toLowerCase();
            return tx.description.toLowerCase().includes(q);
          }
          if (cond.merchant && typeof cond.merchant === "object") {
            const q = String(
              (cond.merchant as { contains: string }).contains,
            ).toLowerCase();
            return (tx.merchant ?? "").toLowerCase().includes(q);
          }
          return false;
        },
      );
      if (!orMatched) return false;
    }
    return true;
  };

  const sortTransactions = (
    rows: StoredTx[],
    orderBy?:
      | { transactionDate?: "asc" | "desc"; createdAt?: "asc" | "desc" }
      | Array<{ transactionDate?: "asc" | "desc"; createdAt?: "asc" | "desc" }>,
  ): StoredTx[] => {
    const specs = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
    if (specs.length === 0) return rows;

    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        if (spec.transactionDate) {
          const diff = a.transactionDate.getTime() - b.transactionDate.getTime();
          if (diff !== 0) return spec.transactionDate === "desc" ? -diff : diff;
        }
        if (spec.createdAt) {
          const diff = a.createdAt.getTime() - b.createdAt.getTime();
          if (diff !== 0) return spec.createdAt === "desc" ? -diff : diff;
        }
      }
      return 0;
    });
  };

  const prismaMock = {
    user: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; telegramUserId?: bigint; email?: string };
      }) => {
        if (where.id !== undefined) {
          return users.find((u) => u.id === where.id) ?? null;
        }
        if (where.email !== undefined) {
          return users.find((u) => u.email === where.email) ?? null;
        }
        if (where.telegramUserId !== undefined) {
          return (
            users.find((u) => u.telegramUserId === where.telegramUserId) ?? null
          );
        }
        return null;
      },
      create: async ({
        data,
      }: {
        data: {
          telegramUserId?: bigint | null;
          telegramUsername?: string | null;
          email?: string | null;
          passwordHash?: string | null;
          name: string;
          timezone?: string;
          currency?: string;
          monthlyReportEnabled?: boolean;
          budgetAlertEnabled?: boolean;
        };
      }) => {
        const now = nowFn();
        const created: StoredUser = {
          id: nextUuid(),
          telegramUserId: data.telegramUserId ?? null,
          telegramUsername: data.telegramUsername ?? null,
          email: data.email ?? null,
          passwordHash: data.passwordHash ?? null,
          name: data.name,
          timezone: data.timezone ?? "Asia/Jakarta",
          currency: data.currency ?? "IDR",
          monthlyReportEnabled: data.monthlyReportEnabled ?? true,
          budgetAlertEnabled: data.budgetAlertEnabled ?? true,
          createdAt: now,
          updatedAt: now,
        };
        users.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredUser>;
      }) => {
        const u = users.find((x) => x.id === where.id)!;
        Object.assign(u, data, { updatedAt: nowFn() });
        return u;
      },
      findMany: async ({
        where,
      }: {
        where?: {
          monthlyReportEnabled?: boolean;
          telegramUserId?: { not: null } | bigint | null;
        };
      } = {}) => {
        return users.filter((u) => {
          if (
            where?.monthlyReportEnabled !== undefined &&
            u.monthlyReportEnabled !== where.monthlyReportEnabled
          ) {
            return false;
          }
          if (where?.telegramUserId !== undefined) {
            if (
              typeof where.telegramUserId === "object" &&
              where.telegramUserId !== null &&
              "not" in where.telegramUserId &&
              where.telegramUserId.not === null
            ) {
              if (u.telegramUserId === null) return false;
            } else if (u.telegramUserId !== where.telegramUserId) {
              return false;
            }
          }
          return true;
        });
      },
    },
    category: {
      findFirst: async ({
        where,
      }: {
        where: {
          id?: string;
          slug?: string;
          userId?: string | null;
          isSystem?: boolean;
          OR?: Array<{ userId?: string | null; isSystem?: boolean }>;
        };
      }) => {
        return (
          categories.find((c) => {
            if (where.id && c.id !== where.id) return false;
            if (where.slug && c.slug !== where.slug) return false;
            if (where.userId !== undefined && c.userId !== where.userId)
              return false;
            if (where.isSystem !== undefined && c.isSystem !== where.isSystem)
              return false;
            if (where.OR) {
              const matchedOr = where.OR.some(
                (cond) =>
                  (cond.userId === undefined || c.userId === cond.userId) &&
                  (cond.isSystem === undefined || c.isSystem === cond.isSystem),
              );
              if (!matchedOr) return false;
            }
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
        where?: {
          id?: { in: string[] };
          OR?: Array<{ userId?: string | null; isSystem?: boolean }>;
        };
      }) => {
        let list = categories;
        if (where?.id?.in) {
          list = list.filter((c) => where.id!.in.includes(c.id));
        } else if (where?.OR) {
          list = list.filter((c) =>
            where.OR!.some(
              (cond) =>
                (cond.userId === undefined || c.userId === cond.userId) &&
                (cond.isSystem === undefined || c.isSystem === cond.isSystem),
            ),
          );
        }
        return [...list].sort((a, b) => a.sortOrder - b.sortOrder);
      },
      create: async ({
        data,
      }: {
        data: {
          userId: string | null;
          name: string;
          slug: string;
          icon: string;
          colorToken?: string;
          isSystem?: boolean;
          sortOrder?: number;
        };
      }) => {
        const created: StoredCategory = {
          id: nextUuid(),
          userId: data.userId,
          name: data.name,
          slug: data.slug,
          icon: data.icon,
          colorToken: data.colorToken ?? "slate",
          isSystem: data.isSystem ?? false,
          sortOrder: data.sortOrder ?? 100,
          createdAt: nowFn(),
        };
        categories.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredCategory>;
      }) => {
        const cat = categories.find((c) => c.id === where.id)!;
        Object.assign(cat, data);
        return cat;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = categories.findIndex((c) => c.id === where.id);
        if (idx >= 0) {
          const [removed] = categories.splice(idx, 1);
          return removed!;
        }
        return null;
      },
    },
    transaction: {
      create: async ({
        data,
      }: {
        data: Omit<
          StoredTx,
          "id" | "createdAt" | "updatedAt" | "deletedAt" | "currency"
        > & { id?: string; currency?: string };
      }) => {
        if (
          data.idempotencyKey &&
          transactions.some((t) => t.idempotencyKey === data.idempotencyKey)
        ) {
          throw Object.assign(new Error("Unique constraint failed"), {
            code: "P2002",
          });
        }
        const now = nowFn();
        const tx: StoredTx = {
          id: data.id ?? nextUuid(),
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
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        transactions.push(tx);
        return attachCategory(tx);
      },
      findFirst: async ({
        where,
        orderBy,
      }: {
        where: Record<string, unknown>;
        orderBy?: { createdAt?: "asc" | "desc" };
      }) => {
        const matched = sortTransactions(
          transactions.filter((tx) => matchesTxWhere(tx, where)),
          orderBy,
        );
        const found = matched[0];
        return found ? attachCategory(found) : null;
      },
      count: async ({ where }: { where: Record<string, unknown> }) => {
        return transactions.filter((tx) => matchesTxWhere(tx, where)).length;
      },
      findMany: async ({
        where,
        orderBy,
        skip,
        take,
      }: {
        where: Record<string, unknown>;
        orderBy?:
          | { transactionDate?: "asc" | "desc"; createdAt?: "asc" | "desc" }
          | Array<{ transactionDate?: "asc" | "desc"; createdAt?: "asc" | "desc" }>;
        skip?: number;
        take?: number;
      }) => {
        const matched = sortTransactions(
          transactions.filter((tx) => matchesTxWhere(tx, where)),
          orderBy,
        );
        const start = skip ?? 0;
        const sliced =
          take !== undefined ? matched.slice(start, start + take) : matched.slice(start);
        return sliced.map(attachCategory);
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredTx>;
      }) => {
        const tx = transactions.find((t) => t.id === where.id)!;
        Object.assign(tx, data, { updatedAt: nowFn() });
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
            Object.assign(tx, data, { updatedAt: nowFn() });
            count++;
          }
        }
        return { count };
      },
      aggregate: async ({ where }: { where: Record<string, unknown> }) => {
        const matched = transactions.filter((tx) => matchesTxWhere(tx, where));
        let sum = 0n;
        for (const tx of matched) sum += tx.amount;
        return {
          _sum: { amount: matched.length > 0 ? sum : null },
          _count: matched.length,
        };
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
        where: {
          id?: string;
          userId: string;
          categoryId?: string | null;
          monthKey?: string | null;
        };
      }) => {
        return (
          budgets.find((b) => {
            if (where.id && b.id !== where.id) return false;
            if (b.userId !== where.userId) return false;
            if (
              where.categoryId !== undefined &&
              b.categoryId !== where.categoryId
            )
              return false;
            if (where.monthKey !== undefined && b.monthKey !== where.monthKey)
              return false;
            return true;
          }) ?? null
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
      create: async ({
        data,
      }: {
        data: {
          userId: string;
          categoryId: string | null;
          monthKey: string | null;
          amount: bigint;
          alertThresholdPct: number;
          period: "MONTHLY";
        };
      }) => {
        const now = nowFn();
        const created: StoredBudget = {
          id: nextUuid(),
          userId: data.userId,
          categoryId: data.categoryId,
          monthKey: data.monthKey,
          amount: data.amount,
          alertThresholdPct: data.alertThresholdPct,
          period: data.period,
          createdAt: now,
          updatedAt: now,
        };
        budgets.push(created);
        return created;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredBudget>;
      }) => {
        const b = budgets.find((x) => x.id === where.id)!;
        Object.assign(b, data, { updatedAt: nowFn() });
        return b;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = budgets.findIndex((b) => b.id === where.id);
        if (idx >= 0) {
          const [removed] = budgets.splice(idx, 1);
          return removed!;
        }
        return null;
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
