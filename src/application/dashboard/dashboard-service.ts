import type { PrismaClient } from "@/generated/prisma/client";
import { SYSTEM_CATEGORY_BY_SLUG } from "@/domain/categories/system-categories";
import { calculateUsagePercent, formatIdr } from "@/domain/money/idr";
import { parseReceiptRawItemsPayload } from "@/domain/receipt/receipt-types";
import {
  formatMonthLabel,
  formatWibShortDate,
  getWibDateParts,
  getWibMonthDateRange,
  isValidMonthKey,
  parseIsoDateToUtcDate,
  shiftMonthKey,
} from "@/domain/time/wib";
import {
  getAllBudgetsWithSpending,
  type BudgetWithSpending,
} from "@/infrastructure/db/budget-repository";
import {
  getAllCategoriesForUser,
  type CategoryOption,
} from "@/infrastructure/db/category-repository";
import {
  findConfirmedTransactionsInRange,
  getMonthlySpending,
  getPeriodSummary,
  getRecentConfirmedTransactions,
  type TransactionWithCategory,
} from "@/infrastructure/db/transaction-repository";
import type {
  AnalyticsCategoryComparisonDto,
  AnalyticsPayload,
  BudgetItemDto,
  CategoryDto,
  DailySeriesPointDto,
  MonthlySeriesPointDto,
  OverviewPayload,
  TransactionDto,
} from "@/application/dashboard/dashboard-types";

export function toCategoryDto(cat: {
  id: string;
  name: string;
  slug: string;
  icon: string;
  colorToken?: string | null;
  isSystem?: boolean;
}): CategoryDto {
  return {
    id: cat.id,
    name: cat.name,
    slug: cat.slug,
    icon: cat.icon,
    colorToken:
      cat.colorToken ??
      SYSTEM_CATEGORY_BY_SLUG.get(cat.slug)?.colorToken ??
      "slate",
    isSystem: Boolean(cat.isSystem),
  };
}

export function toTransactionDto(tx: TransactionWithCategory): TransactionDto {
  const hasReceipt =
    Boolean(tx.receiptPath) &&
    tx.status !== "CANCELLED" &&
    tx.status !== "DELETED";

  return {
    id: tx.id,
    amount: Number(tx.amount),
    description: tx.description,
    merchant: tx.merchant,
    transactionDate: tx.transactionDate.toISOString().slice(0, 10),
    source: tx.source,
    status: tx.status,
    hasReceipt,
    receiptUrl: hasReceipt ? `/api/receipts/${tx.id}` : null,
    rawItems: parseReceiptRawItemsPayload(tx.rawItems),
    createdAt: tx.createdAt.toISOString(),
    category: toCategoryDto(tx.category),
  };
}

export function toBudgetItemDto(
  entry: BudgetWithSpending,
  colorTokenMap: ReadonlyMap<string, string>,
): BudgetItemDto {
  return {
    id: entry.budget.id,
    categoryId: entry.budget.categoryId,
    categoryName: entry.categoryName,
    categoryIcon: entry.categoryIcon,
    colorToken: entry.budget.categoryId
      ? (colorTokenMap.get(entry.budget.categoryId) ?? "slate")
      : null,
    monthKey: entry.budget.monthKey,
    amount: Number(entry.budget.amount),
    spent: Number(entry.spent),
    remaining: Number(entry.status.remaining),
    overage: Number(entry.status.overage),
    percentage: entry.status.percentage,
    alertThresholdPct: entry.budget.alertThresholdPct,
    status: {
      percentage: entry.status.percentage,
      level: entry.status.level,
      label: entry.status.label,
      colorToken: entry.status.colorToken,
      emoji: entry.status.emoji,
    },
  };
}

export function calculateMomChangePct(
  current: bigint,
  previous: bigint,
): number | null {
  if (previous <= 0n) {
    return null;
  }
  const diffTimesThousand = ((current - previous) * 1000n) / previous;
  return Number(diffTimesThousand) / 10;
}

export function resolveMonthKey(
  requestedMonth: string | null | undefined,
  now: Date = new Date(),
): string {
  if (isValidMonthKey(requestedMonth)) {
    return requestedMonth.trim();
  }
  return getWibDateParts(now).monthKey;
}

export async function getOverviewPayload(
  prisma: PrismaClient,
  userId: string,
  requestedMonth?: string | null,
  now: Date = new Date(),
): Promise<OverviewPayload> {
  const monthKey = resolveMonthKey(requestedMonth, now);
  const prevMonthKey = shiftMonthKey(monthKey, -1);
  const todayIso = getWibDateParts(now).isoDate;
  const { startIso, endIso } = getWibMonthDateRange(monthKey);

  const [
    monthlySummary,
    previousMonthTotal,
    todaySummary,
    budgetsWithSpending,
    categories,
    recentTxs,
    pendingReceiptCount,
  ] = await Promise.all([
    getPeriodSummary(prisma, userId, startIso, endIso),
    getMonthlySpending(prisma, userId, prevMonthKey),
    getPeriodSummary(prisma, userId, todayIso, todayIso),
    getAllBudgetsWithSpending(prisma, userId, monthKey),
    getAllCategoriesForUser(prisma, userId),
    getRecentConfirmedTransactions(prisma, userId, 5, monthKey),
    prisma.transaction.count({
      where: {
        userId,
        source: "TELEGRAM_RECEIPT",
        status: "PENDING",
      },
    }),
  ]);

  const colorTokenMap = new Map<string, string>(
    categories.map((c) => [c.id, toCategoryDto(c).colorToken]),
  );

  const budgetDtos = budgetsWithSpending.map((b) =>
    toBudgetItemDto(b, colorTokenMap),
  );
  const globalBudget = budgetDtos.find((b) => b.categoryId === null) ?? null;
  const budgetAlerts = budgetDtos.filter(
    (b) => b.status.level !== "SAFE" || b.percentage >= b.alertThresholdPct,
  );

  const topCategories = monthlySummary.topCategories.slice(0, 3).map((c) => ({
    categoryId: c.categoryId,
    categoryName: c.categoryName,
    categorySlug: c.categorySlug,
    categoryIcon: c.categoryIcon,
    colorToken: colorTokenMap.get(c.categoryId) ?? "slate",
    totalSpent: Number(c.totalSpent),
    transactionCount: c.transactionCount,
    sharePct:
      monthlySummary.totalSpent > 0n
        ? calculateUsagePercent(c.totalSpent, monthlySummary.totalSpent)
        : 0,
  }));

  return {
    monthKey,
    monthLabel: formatMonthLabel(monthKey),
    prevMonthLabel: formatMonthLabel(prevMonthKey),
    todayIso,
    monthlyTotal: Number(monthlySummary.totalSpent),
    previousMonthTotal: Number(previousMonthTotal),
    momChangePct: calculateMomChangePct(
      monthlySummary.totalSpent,
      previousMonthTotal,
    ),
    todayTotal: Number(todaySummary.totalSpent),
    todayCount: todaySummary.transactionCount,
    monthlyCount: monthlySummary.transactionCount,
    globalBudget,
    budgetAlerts,
    topCategories,
    recentTransactions: recentTxs.map(toTransactionDto),
    pendingReceiptCount,
  };
}

export async function getBudgetsPagePayload(
  prisma: PrismaClient,
  userId: string,
  requestedMonth?: string | null,
  now: Date = new Date(),
): Promise<{
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly globalBudget: BudgetItemDto | null;
  readonly categoryBudgets: readonly BudgetItemDto[];
  readonly categories: readonly CategoryDto[];
}> {
  const monthKey = resolveMonthKey(requestedMonth, now);
  const [budgets, categories] = await Promise.all([
    getAllBudgetsWithSpending(prisma, userId, monthKey),
    getAllCategoriesForUser(prisma, userId),
  ]);

  const colorTokenMap = new Map<string, string>(
    categories.map((c) => [c.id, toCategoryDto(c).colorToken]),
  );
  const dtos = budgets.map((b) => toBudgetItemDto(b, colorTokenMap));

  return {
    monthKey,
    monthLabel: formatMonthLabel(monthKey),
    globalBudget: dtos.find((b) => b.categoryId === null) ?? null,
    categoryBudgets: dtos.filter((b) => b.categoryId !== null),
    categories: categories.map(toCategoryDto),
  };
}

export async function getAnalyticsPayload(
  prisma: PrismaClient,
  userId: string,
  requestedMonth?: string | null,
  now: Date = new Date(),
): Promise<AnalyticsPayload> {
  const monthKey = resolveMonthKey(requestedMonth, now);
  const prevMonthKey = shiftMonthKey(monthKey, -1);
  const earliestMonthKey = shiftMonthKey(monthKey, -5);

  const { startIso: currentStart, endIso: currentEnd } =
    getWibMonthDateRange(monthKey);
  const { startIso: prevStart } = getWibMonthDateRange(prevMonthKey);
  const { startIso: windowStart } = getWibMonthDateRange(earliestMonthKey);

  const [rows, categories] = await Promise.all([
    findConfirmedTransactionsInRange(prisma, userId, windowStart, currentEnd),
    getAllCategoriesForUser(prisma, userId),
  ]);

  const categoryMap = new Map<string, CategoryOption>(
    categories.map((c) => [c.id, c]),
  );

  const dailyTotalsMap = new Map<string, bigint>();
  const monthlyTotalsMap = new Map<string, bigint>();
  const currentCatTotals = new Map<string, bigint>();
  const prevCatTotals = new Map<string, bigint>();
  let currentTotal = 0n;
  let prevTotal = 0n;
  let currentCount = 0;

  for (const row of rows) {
    const isoDate = row.transactionDate.toISOString().slice(0, 10);
    const rowMonthKey = isoDate.slice(0, 7);

    monthlyTotalsMap.set(
      rowMonthKey,
      (monthlyTotalsMap.get(rowMonthKey) ?? 0n) + row.amount,
    );

    if (rowMonthKey === monthKey) {
      currentTotal += row.amount;
      currentCount += 1;
      dailyTotalsMap.set(
        isoDate,
        (dailyTotalsMap.get(isoDate) ?? 0n) + row.amount,
      );
      currentCatTotals.set(
        row.categoryId,
        (currentCatTotals.get(row.categoryId) ?? 0n) + row.amount,
      );
    } else if (rowMonthKey === prevMonthKey && isoDate >= prevStart) {
      prevTotal += row.amount;
      prevCatTotals.set(
        row.categoryId,
        (prevCatTotals.get(row.categoryId) ?? 0n) + row.amount,
      );
    }
  }

  // Build dense daily series for current month
  const startUtc = parseIsoDateToUtcDate(currentStart);
  const endUtc = parseIsoDateToUtcDate(currentEnd);
  const totalDaysInMonth =
    Math.round((endUtc.getTime() - startUtc.getTime()) / (24 * 60 * 60 * 1000)) +
    1;

  let maxDayAmount = 0n;
  let maxDayIso: string | null = null;
  for (const [iso, amt] of dailyTotalsMap.entries()) {
    if (amt > maxDayAmount) {
      maxDayAmount = amt;
      maxDayIso = iso;
    }
  }

  const dailySeries: DailySeriesPointDto[] = [];
  for (let d = 1; d <= totalDaysInMonth; d++) {
    const dd = String(d).padStart(2, "0");
    const isoDate = `${monthKey}-${dd}`;
    const amt = dailyTotalsMap.get(isoDate) ?? 0n;
    dailySeries.push({
      isoDate,
      dayNumber: dd,
      label: formatWibShortDate(isoDate),
      amount: Number(amt),
      isHighest: maxDayIso !== null && isoDate === maxDayIso && amt > 0n,
    });
  }

  // 6-month trend ending at monthKey
  const monthlyRawKeys: string[] = [];
  for (let offset = -5; offset <= 0; offset++) {
    monthlyRawKeys.push(shiftMonthKey(monthKey, offset));
  }
  let maxMonthAmount = 0n;
  for (const k of monthlyRawKeys) {
    const val = monthlyTotalsMap.get(k) ?? 0n;
    if (val > maxMonthAmount) maxMonthAmount = val;
  }

  const monthlySeries: MonthlySeriesPointDto[] = monthlyRawKeys.map((k) => {
    const val = monthlyTotalsMap.get(k) ?? 0n;
    const shortLabel = formatMonthLabel(k).split(" ")[0] ?? k;
    return {
      monthKey: k,
      label: shortLabel.slice(0, 3),
      amount: Number(val),
      isHighest: maxMonthAmount > 0n && val === maxMonthAmount,
      isCurrent: k === monthKey,
    };
  });

  // Category breakdown (current month + MoM per category)
  const seenCategoryIds = new Set<string>([
    ...currentCatTotals.keys(),
    ...prevCatTotals.keys(),
  ]);

  const categoryBreakdown: AnalyticsCategoryComparisonDto[] = Array.from(
    seenCategoryIds,
  )
    .map((catId) => {
      const cat = categoryMap.get(catId);
      const curr = currentCatTotals.get(catId) ?? 0n;
      const prev = prevCatTotals.get(catId) ?? 0n;
      const dto = cat
        ? toCategoryDto(cat)
        : {
            id: catId,
            name: "Lainnya",
            slug: "other",
            icon: "📦",
            colorToken: "slate",
            isSystem: true,
          };
      return {
        categoryId: catId,
        categoryName: dto.name,
        categoryIcon: dto.icon,
        slug: dto.slug,
        colorToken: dto.colorToken,
        totalSpent: Number(curr),
        sharePct:
          currentTotal > 0n ? calculateUsagePercent(curr, currentTotal) : 0,
        previousSpent: Number(prev),
        momChangePct: calculateMomChangePct(curr, prev),
      };
    })
    .filter((entry) => entry.totalSpent > 0 || entry.previousSpent > 0)
    .sort((a, b) => b.totalSpent - a.totalSpent);

  const wibNow = getWibDateParts(now);
  const elapsedDays =
    monthKey === wibNow.monthKey ? Math.max(1, wibNow.day) : totalDaysInMonth;
  const dailyAverage =
    currentTotal > 0n ? Math.round(Number(currentTotal) / elapsedDays) : 0;

  const highestDay =
    maxDayIso !== null && maxDayAmount > 0n
      ? {
          isoDate: maxDayIso,
          label: formatWibShortDate(maxDayIso),
          amount: Number(maxDayAmount),
        }
      : null;

  const momPct = calculateMomChangePct(currentTotal, prevTotal);
  const insights: string[] = [];
  if (currentCount === 0) {
    insights.push(
      `Belum ada transaksi terkonfirmasi pada ${formatMonthLabel(monthKey)}. Kirim catatan pertama lewat bot Telegram atau tombol + Tambah Transaksi.`,
    );
  } else {
    const top1 = categoryBreakdown[0];
    if (top1) {
      insights.push(
        `Pos pengeluaran terbesar bulan ini ada di ${top1.categoryIcon} ${top1.categoryName} sebesar ${formatIdr(top1.totalSpent)} (${top1.sharePct}% dari total).`,
      );
    }
    if (momPct !== null) {
      const directionText =
        momPct > 0
          ? `naik ${momPct.toFixed(1).replace(".", ",")}%`
          : momPct < 0
            ? `turun ${Math.abs(momPct).toFixed(1).replace(".", ",")}%`
            : "stabil";
      insights.push(
        `Total pengeluaran bulan ini ${directionText} dibandingkan ${formatMonthLabel(prevMonthKey)} (${formatIdr(prevTotal)}).`,
      );
    }
    if (highestDay) {
      insights.push(
        `Puncak pengeluaran terjadi pada ${highestDay.label} sebesar ${formatIdr(highestDay.amount)}, dengan rata-rata harian ${formatIdr(dailyAverage)}.`,
      );
    }
  }

  return {
    monthKey,
    monthLabel: formatMonthLabel(monthKey),
    prevMonthLabel: formatMonthLabel(prevMonthKey),
    monthlyTotal: Number(currentTotal),
    transactionCount: currentCount,
    previousMonthTotal: Number(prevTotal),
    momChangePct: momPct,
    dailyAverage,
    highestDay,
    dailySeries,
    monthlySeries,
    categoryBreakdown,
    insights,
  };
}
