import type { Budget, PrismaClient } from "@/generated/prisma/client";
import {
  detectCrossedBudgetThreshold,
  evaluateBudgetStatus,
  type BudgetStatusSummary,
} from "@/domain/budget/budget-status";
import { calculateUsagePercent } from "@/domain/money/idr";
import {
  getMonthlyCategorySpending,
  getMonthlySpending,
  isPrismaUniqueConstraintError,
} from "@/infrastructure/db/transaction-repository";

export interface BudgetWithSpending {
  readonly budget: Budget;
  readonly categoryName: string | null;
  readonly categoryIcon: string | null;
  readonly spent: bigint;
  readonly status: BudgetStatusSummary;
}

export interface BudgetAlertInfo {
  readonly thresholdCrossed: 80 | 100;
  readonly categoryName: string;
  readonly categoryIcon: string;
  readonly spent: bigint;
  readonly budgetAmount: bigint;
  readonly percentage: number;
}

/**
 * Returns the effective budget for a given user, category (or global when null),
 * and month. Monthly override (`month_key = 'YYYY-MM'`) takes precedence over
 * recurring template (`month_key IS NULL`).
 */
export async function findEffectiveBudget(
  prisma: PrismaClient,
  userId: string,
  categoryId: string | null,
  monthKey: string,
): Promise<Budget | null> {
  const monthly = await prisma.budget.findFirst({
    where: {
      userId,
      categoryId: categoryId ?? null,
      monthKey,
    },
  });
  if (monthly) return monthly;

  return prisma.budget.findFirst({
    where: {
      userId,
      categoryId: categoryId ?? null,
      monthKey: null,
    },
  });
}

/**
 * Returns all effective budgets with their current spending for a given month,
 * ordered with per-category budgets first and Global ("Total Bulanan") last.
 */
export async function getAllBudgetsWithSpending(
  prisma: PrismaClient,
  userId: string,
  monthKey: string,
): Promise<readonly BudgetWithSpending[]> {
  const allBudgets = await prisma.budget.findMany({
    where: {
      userId,
      OR: [{ monthKey: null }, { monthKey }],
    },
    include: {
      category: {
        select: { id: true, name: true, slug: true, icon: true, sortOrder: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const budgetMap = new Map<string, (typeof allBudgets)[0]>();
  for (const b of allBudgets) {
    const key = b.categoryId ?? "__global__";
    const existing = budgetMap.get(key);
    if (!existing || b.monthKey !== null) {
      budgetMap.set(key, b);
    }
  }

  const results: BudgetWithSpending[] = [];

  for (const budget of budgetMap.values()) {
    const spent = budget.categoryId
      ? await getMonthlyCategorySpending(prisma, userId, budget.categoryId, monthKey)
      : await getMonthlySpending(prisma, userId, monthKey);

    results.push({
      budget,
      categoryName: budget.category?.name ?? null,
      categoryIcon: budget.category?.icon ?? null,
      spent,
      status: evaluateBudgetStatus(spent, budget.amount),
    });
  }

  results.sort((a, b) => {
    if (a.budget.categoryId === null && b.budget.categoryId !== null) return 1;
    if (a.budget.categoryId !== null && b.budget.categoryId === null) return -1;
    return b.status.percentage - a.status.percentage;
  });

  return results;
}

/**
 * Records alert delivery idempotently in `budget_alert_deliveries`.
 * Returns true if newly recorded (caller should deliver warning),
 * or false if this threshold level was already notified this month.
 */
async function tryClaimAlertDelivery(
  prisma: PrismaClient,
  params: {
    readonly userId: string;
    readonly categoryId: string | null;
    readonly monthKey: string;
    readonly thresholdLevel: 80 | 100;
  },
): Promise<boolean> {
  const existing = await prisma.budgetAlertDelivery.findFirst({
    where: {
      userId: params.userId,
      categoryId: params.categoryId,
      monthKey: params.monthKey,
      thresholdLevel: params.thresholdLevel,
    },
    select: { id: true },
  });

  if (existing) {
    return false;
  }

  try {
    await prisma.budgetAlertDelivery.create({
      data: {
        userId: params.userId,
        categoryId: params.categoryId,
        monthKey: params.monthKey,
        thresholdLevel: params.thresholdLevel,
      },
    });
    return true;
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      return false;
    }
    throw error;
  }
}

/**
 * Checks whether saving one or more CONFIRMED transactions in `monthKey`
 * caused any per-category or global budget threshold (warning / 100%) to be crossed,
 * respecting `user.budgetAlertEnabled` and deduplicating via `budget_alert_deliveries`.
 */
export async function checkBudgetAlertsForSavedAmounts(
  prisma: PrismaClient,
  params: {
    readonly userId: string;
    readonly monthKey: string;
    readonly budgetAlertEnabled: boolean;
    readonly savedByCategory: ReadonlyMap<string, bigint>;
  },
): Promise<readonly BudgetAlertInfo[]> {
  if (!params.budgetAlertEnabled) {
    return [];
  }

  const alerts: BudgetAlertInfo[] = [];

  for (const [categoryId, addedAmount] of params.savedByCategory.entries()) {
    if (addedAmount <= 0n) continue;

    const categoryBudget = await findEffectiveBudget(
      prisma,
      params.userId,
      categoryId,
      params.monthKey,
    );
    if (!categoryBudget) continue;

    const currentSpent = await getMonthlyCategorySpending(
      prisma,
      params.userId,
      categoryId,
      params.monthKey,
    );
    const previousSpent =
      currentSpent > addedAmount ? currentSpent - addedAmount : 0n;

    const prevPct = calculateUsagePercent(previousSpent, categoryBudget.amount);
    const currPct = calculateUsagePercent(currentSpent, categoryBudget.amount);

    const crossed = detectCrossedBudgetThreshold({
      previousPercent: prevPct,
      currentPercent: currPct,
      warningThresholdPct: categoryBudget.alertThresholdPct,
    });

    if (crossed !== null) {
      const category = await prisma.category.findUnique({
        where: { id: categoryId },
        select: { name: true, icon: true },
      });

      if (category) {
        const shouldDeliver = await tryClaimAlertDelivery(prisma, {
          userId: params.userId,
          categoryId,
          monthKey: params.monthKey,
          thresholdLevel: crossed,
        });

        if (shouldDeliver) {
          alerts.push({
            thresholdCrossed: crossed,
            categoryName: category.name,
            categoryIcon: category.icon,
            spent: currentSpent,
            budgetAmount: categoryBudget.amount,
            percentage: currPct,
          });
        }
      }
    }
  }

  // Global monthly budget check
  let totalAdded = 0n;
  for (const amt of params.savedByCategory.values()) {
    totalAdded += amt;
  }

  if (totalAdded > 0n) {
    const globalBudget = await findEffectiveBudget(
      prisma,
      params.userId,
      null,
      params.monthKey,
    );
    if (globalBudget) {
      const currentGlobalSpent = await getMonthlySpending(
        prisma,
        params.userId,
        params.monthKey,
      );
      const previousGlobalSpent =
        currentGlobalSpent > totalAdded ? currentGlobalSpent - totalAdded : 0n;

      const prevGlobalPct = calculateUsagePercent(
        previousGlobalSpent,
        globalBudget.amount,
      );
      const currGlobalPct = calculateUsagePercent(
        currentGlobalSpent,
        globalBudget.amount,
      );

      const crossed = detectCrossedBudgetThreshold({
        previousPercent: prevGlobalPct,
        currentPercent: currGlobalPct,
        warningThresholdPct: globalBudget.alertThresholdPct,
      });

      if (crossed !== null) {
        const shouldDeliver = await tryClaimAlertDelivery(prisma, {
          userId: params.userId,
          categoryId: null,
          monthKey: params.monthKey,
          thresholdLevel: crossed,
        });

        if (shouldDeliver) {
          alerts.push({
            thresholdCrossed: crossed,
            categoryName: "Total Bulanan",
            categoryIcon: "💰",
            spent: currentGlobalSpent,
            budgetAmount: globalBudget.amount,
            percentage: currGlobalPct,
          });
        }
      }
    }
  }

  return alerts;
}

export async function upsertUserBudget(
  prisma: PrismaClient,
  params: {
    readonly userId: string;
    readonly categoryId: string | null;
    readonly monthKey: string | null;
    readonly amount: bigint;
    readonly alertThresholdPct: number;
  },
): Promise<Budget> {
  const existing = await prisma.budget.findFirst({
    where: {
      userId: params.userId,
      categoryId: params.categoryId,
      monthKey: params.monthKey,
    },
  });

  if (existing) {
    return prisma.budget.update({
      where: { id: existing.id },
      data: {
        amount: params.amount,
        alertThresholdPct: params.alertThresholdPct,
      },
    });
  }

  return prisma.budget.create({
    data: {
      userId: params.userId,
      categoryId: params.categoryId,
      monthKey: params.monthKey,
      amount: params.amount,
      alertThresholdPct: params.alertThresholdPct,
      period: "MONTHLY",
    },
  });
}

export async function deleteUserBudget(
  prisma: PrismaClient,
  budgetId: string,
  userId: string,
): Promise<boolean> {
  const existing = await prisma.budget.findFirst({
    where: { id: budgetId, userId },
    select: { id: true },
  });
  if (!existing) {
    return false;
  }

  await prisma.budget.delete({ where: { id: existing.id } });
  return true;
}
