import type { PrismaClient } from "@/generated/prisma/client";
import type {
  IAiFinanceService,
  ParsedMessageResult,
} from "@/domain/ports/ai-finance-service";
import type { ITelegramClient } from "@/domain/ports/telegram-client";
import {
  escapeHtml,
  isHttpsDashboardUrl,
} from "@/application/telegram/message-formatter";
import { formatIdr } from "@/domain/money/idr";
import {
  formatMonthLabel,
  formatWibShortDate,
  getWibDateParts,
  getWibMonthDateRange,
  getWibWeekStartIsoDate,
  shiftMonthKey,
  shiftWibIsoDate,
} from "@/domain/time/wib";
import { createAiLog } from "@/infrastructure/db/ai-log-repository";
import { getAllBudgetsWithSpending } from "@/infrastructure/db/budget-repository";
import {
  getAllCategoriesForUser,
  resolveCategoryBySlug,
} from "@/infrastructure/db/category-repository";
import { findConfirmedTransactionsInRange } from "@/infrastructure/db/transaction-repository";

export interface HandleFinancialQuestionDeps {
  readonly prisma: PrismaClient;
  readonly telegram: ITelegramClient;
  readonly ai: IAiFinanceService;
  readonly dashboardUrl: string;
  readonly now: () => Date;
}

export interface HandleFinancialQuestionParams {
  readonly userId: string;
  readonly chatId: number;
  readonly questionText: string;
  readonly questionFilter: ParsedMessageResult["question_filter"];
}

interface ResolvedWindow {
  readonly startIso: string;
  readonly endIso: string;
  readonly periodLabel: string;
  readonly monthKeyForBudget: string | null;
}

function resolveDateRangeWindow(
  dateRange: "today" | "yesterday" | "this_week" | "this_month" | "last_month",
  nowDate: Date,
): ResolvedWindow {
  const todayParts = getWibDateParts(nowDate);
  const todayIso = todayParts.isoDate;

  switch (dateRange) {
    case "today":
      return {
        startIso: todayIso,
        endIso: todayIso,
        periodLabel: `Hari Ini (${formatWibShortDate(todayIso)})`,
        monthKeyForBudget: null,
      };
    case "yesterday": {
      const yesterdayIso = shiftWibIsoDate(todayIso, -1);
      return {
        startIso: yesterdayIso,
        endIso: yesterdayIso,
        periodLabel: `Kemarin (${formatWibShortDate(yesterdayIso)})`,
        monthKeyForBudget: null,
      };
    }
    case "this_week": {
      const weekStartIso = getWibWeekStartIsoDate(todayIso);
      return {
        startIso: weekStartIso,
        endIso: todayIso,
        periodLabel: `Minggu Ini (${formatWibShortDate(weekStartIso)} – ${formatWibShortDate(todayIso)})`,
        monthKeyForBudget: null,
      };
    }
    case "last_month": {
      const prevMonthKey = shiftMonthKey(todayParts.monthKey, -1);
      const { startIso, endIso } = getWibMonthDateRange(prevMonthKey);
      return {
        startIso,
        endIso,
        periodLabel: formatMonthLabel(prevMonthKey),
        monthKeyForBudget: prevMonthKey,
      };
    }
    case "this_month":
    default: {
      const { startIso, endIso } = getWibMonthDateRange(todayParts.monthKey);
      return {
        startIso,
        endIso,
        periodLabel: formatMonthLabel(todayParts.monthKey),
        monthKeyForBudget: todayParts.monthKey,
      };
    }
  }
}

export async function handleFinancialQuestion(
  deps: HandleFinancialQuestionDeps,
  params: HandleFinancialQuestionParams,
): Promise<void> {
  const filter = params.questionFilter ?? {
    metric: "SUM" as const,
    date_range: "this_month" as const,
    category_slug: null,
  };

  const window = resolveDateRangeWindow(filter.date_range, deps.now());
  const qaButtons = isHttpsDashboardUrl(deps.dashboardUrl)
    ? [[{ text: "📊 Lihat di Dashboard", url: deps.dashboardUrl }]]
    : undefined;

  let matchedCategory: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly icon: string;
  } | null = null;

  if (filter.category_slug) {
    const resolved = await resolveCategoryBySlug(
      deps.prisma,
      filter.category_slug,
      params.userId,
    );
    if (!resolved) {
      await deps.telegram.sendMessage({
        chatId: params.chatId,
        text: `❓ Kategori <code>${escapeHtml(filter.category_slug)}</code> tidak ditemukan. Ketik /summary untuk melihat ringkasan pengeluaranmu.`,
        inlineKeyboard: qaButtons,
      });
      return;
    }
    matchedCategory = resolved;
  }

  const [rawTransactions, userCategories, budgets] = await Promise.all([
    findConfirmedTransactionsInRange(
      deps.prisma,
      params.userId,
      window.startIso,
      window.endIso,
    ),
    getAllCategoriesForUser(deps.prisma, params.userId),
    window.monthKeyForBudget
      ? getAllBudgetsWithSpending(
          deps.prisma,
          params.userId,
          window.monthKeyForBudget,
        )
      : Promise.resolve([]),
  ]);

  const filteredTransactions = matchedCategory
    ? rawTransactions.filter((tx) => tx.categoryId === matchedCategory.id)
    : rawTransactions;

  let totalSpent = 0n;
  const byCategoryMap = new Map<string, { sum: bigint; count: number }>();
  const byDayMap = new Map<string, { sum: bigint; count: number }>();

  for (const tx of filteredTransactions) {
    totalSpent += tx.amount;

    const catEntry = byCategoryMap.get(tx.categoryId) ?? { sum: 0n, count: 0 };
    catEntry.sum += tx.amount;
    catEntry.count += 1;
    byCategoryMap.set(tx.categoryId, catEntry);

    const dayIso = tx.transactionDate.toISOString().slice(0, 10);
    const dayEntry = byDayMap.get(dayIso) ?? { sum: 0n, count: 0 };
    dayEntry.sum += tx.amount;
    dayEntry.count += 1;
    byDayMap.set(dayIso, dayEntry);
  }

  const categoryLookup = new Map(userCategories.map((c) => [c.id, c]));

  const topCategories = Array.from(byCategoryMap.entries())
    .map(([categoryId, agg]) => {
      const cat = categoryLookup.get(categoryId);
      return {
        categoryId,
        categoryName: cat?.name ?? "Lainnya",
        categorySlug: cat?.slug ?? "other",
        categoryIcon: cat?.icon ?? "📦",
        totalSpent: agg.sum,
        transactionCount: agg.count,
      };
    })
    .sort((a, b) => Number(b.totalSpent - a.totalSpent));

  const dailyTrend = Array.from(byDayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([isoDate, agg]) => ({
      isoDate,
      dateLabel: formatWibShortDate(isoDate),
      totalSpent: agg.sum,
      transactionCount: agg.count,
    }));

  const exactTotalFormatted = formatIdr(totalSpent);
  const scopeLabel = matchedCategory
    ? `${window.periodLabel} · ${matchedCategory.icon} ${matchedCategory.name}`
    : window.periodLabel;

  const deterministicLines: string[] = [
    `📊 <b>Ringkasan ${escapeHtml(scopeLabel)}</b>`,
    `💰 Total pengeluaran: <b>${exactTotalFormatted}</b> (${filteredTransactions.length} transaksi)`,
  ];

  if (filter.metric === "TOP_CATEGORIES" && topCategories.length > 0) {
    deterministicLines.push("");
    deterministicLines.push("🏆 <b>Kategori Terbesar:</b>");
    for (const cat of topCategories.slice(0, 5)) {
      deterministicLines.push(
        `  ${cat.categoryIcon} ${escapeHtml(cat.categoryName)}: <b>${formatIdr(cat.totalSpent)}</b> (${cat.transactionCount}×)`,
      );
    }
  } else if (filter.metric === "DAILY_TREND" && dailyTrend.length > 0) {
    deterministicLines.push("");
    deterministicLines.push("📈 <b>Tren Harian:</b>");
    for (const day of dailyTrend.slice(-7)) {
      deterministicLines.push(
        `  • ${escapeHtml(day.dateLabel)}: <b>${formatIdr(day.totalSpent)}</b> (${day.transactionCount}×)`,
      );
    }
  } else if (topCategories.length > 0 && !matchedCategory) {
    const top = topCategories[0]!;
    deterministicLines.push(
      `🏆 Terbesar: ${top.categoryIcon} ${escapeHtml(top.categoryName)} (${formatIdr(top.totalSpent)})`,
    );
  }

  const relevantBudgets = matchedCategory
    ? budgets.filter((b) => b.budget.categoryId === matchedCategory.id)
    : budgets.filter((b) => b.budget.categoryId === null);

  if (relevantBudgets.length > 0) {
    const b = relevantBudgets[0]!;
    deterministicLines.push(
      `🎯 Anggaran: ${b.status.percentage}% dari ${formatIdr(b.budget.amount)} (${b.status.label})`,
    );
  }

  const deterministicFallback = deterministicLines.join("\n");

  const aggregatedPayload: Record<string, unknown> = {
    metric: filter.metric,
    dateRange: filter.date_range,
    periodLabel: window.periodLabel,
    categoryFilter: matchedCategory
      ? {
          name: matchedCategory.name,
          slug: matchedCategory.slug,
        }
      : null,
    totalSpentIdr: Number(totalSpent),
    totalSpentFormatted: exactTotalFormatted,
    transactionCount: filteredTransactions.length,
    topCategories: topCategories.slice(0, 5).map((c) => ({
      name: c.categoryName,
      slug: c.categorySlug,
      totalSpentIdr: Number(c.totalSpent),
      totalSpentFormatted: formatIdr(c.totalSpent),
      transactionCount: c.transactionCount,
    })),
    dailyTrend: dailyTrend.slice(-14).map((d) => ({
      date: d.isoDate,
      dateLabel: d.dateLabel,
      totalSpentIdr: Number(d.totalSpent),
      totalSpentFormatted: formatIdr(d.totalSpent),
      transactionCount: d.transactionCount,
    })),
    budgets: relevantBudgets.map((b) => ({
      name: b.categoryName ?? "Total Bulanan",
      spentFormatted: formatIdr(b.spent),
      limitFormatted: formatIdr(b.budget.amount),
      percentage: b.status.percentage,
      status: b.status.label,
    })),
  };

  const startMs = Date.now();
  try {
    const aiReply = await deps.ai.summarizeFinancialData(
      params.questionText,
      aggregatedPayload,
    );
    const latencyMs = Date.now() - startMs;

    await createAiLog(deps.prisma, {
      userId: params.userId,
      taskType: "QA_INSIGHT",
      status: "SUCCESS",
      latencyMs,
    });

    const trimmedReply = aiReply.trim();
    if (
      !trimmedReply ||
      trimmedReply === "Ringkasan siap saat GEMINI_API_KEY aktif."
    ) {
      await deps.telegram.sendMessage({
        chatId: params.chatId,
        text: deterministicFallback,
        inlineKeyboard: qaButtons,
      });
      return;
    }

    const finalReply = trimmedReply.includes(exactTotalFormatted)
      ? trimmedReply
      : `${trimmedReply}\n\n📌 <b>Data Eksak (${escapeHtml(scopeLabel)}):</b> <b>${exactTotalFormatted}</b> (${filteredTransactions.length} transaksi)`;

    await deps.telegram.sendMessage({
      chatId: params.chatId,
      text: finalReply,
      inlineKeyboard: qaButtons,
    });
  } catch (error) {
    const latencyMs = Date.now() - startMs;
    const isTimeout =
      error instanceof Error && error.name === "AiTimeoutError";

    await createAiLog(deps.prisma, {
      userId: params.userId,
      taskType: "QA_INSIGHT",
      status: isTimeout ? "RATE_LIMITED" : "API_ERROR",
      latencyMs,
      errorCode: isTimeout ? "TIMEOUT" : "API_ERROR",
    });

    await deps.telegram.sendMessage({
      chatId: params.chatId,
      text: deterministicFallback,
      inlineKeyboard: qaButtons,
    });
  }
}
