import { NextResponse } from "next/server";
import type { PrismaClient } from "@/generated/prisma/client";
import type { IAiFinanceService } from "@/domain/ports/ai-finance-service";
import type {
  InlineKeyboardButton,
  ITelegramClient,
} from "@/domain/ports/telegram-client";
import {
  formatMonthlyReportMessage,
  isHttpsDashboardUrl,
  type MonthlyReportCategoryStat,
} from "@/application/telegram/message-formatter";
import { calculateUsagePercent, formatIdr } from "@/domain/money/idr";
import {
  formatMonthLabel,
  formatWibShortDate,
  getWibDateParts,
  getWibMonthDateRange,
  isValidMonthKey,
  shiftMonthKey,
} from "@/domain/time/wib";
import { createAiLog } from "@/infrastructure/db/ai-log-repository";
import { getAllBudgetsWithSpending } from "@/infrastructure/db/budget-repository";
import { getAllCategoriesForUser } from "@/infrastructure/db/category-repository";
import {
  findConfirmedTransactionsInRange,
  getMonthlySpending,
} from "@/infrastructure/db/transaction-repository";
import { verifyCronSecret } from "@/infrastructure/security/cron-auth";

export interface HandleMonthlyReportCronParams {
  readonly requestHeaders: Headers;
  readonly cronSecret: string | null;
  readonly databaseConfigured: boolean;
  readonly getPrisma: () => PrismaClient;
  readonly getTelegramClient: () => ITelegramClient;
  readonly getAiService: () => IAiFinanceService;
  readonly dashboardUrl: string;
  readonly monthOverride?: string | null;
  readonly now?: () => Date;
}

export async function handleMonthlyReportCron(
  params: HandleMonthlyReportCronParams,
): Promise<Response> {
  if (!verifyCronSecret(params.requestHeaders, params.cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!params.databaseConfigured) {
    return NextResponse.json(
      { error: "Database belum dikonfigurasi" },
      { status: 503 },
    );
  }

  const currentNow = params.now ? params.now() : new Date();
  let targetMonthKey: string;

  if (params.monthOverride) {
    if (!isValidMonthKey(params.monthOverride)) {
      return NextResponse.json(
        { error: "Parameter month harus berformat YYYY-MM" },
        { status: 400 },
      );
    }
    targetMonthKey = params.monthOverride.trim();
  } else {
    targetMonthKey = shiftMonthKey(getWibDateParts(currentNow).monthKey, -1);
  }

  const previousMonthKey = shiftMonthKey(targetMonthKey, -1);
  const monthLabel = formatMonthLabel(targetMonthKey);
  const { startIso, endIso } = getWibMonthDateRange(targetMonthKey);

  const prisma = params.getPrisma();
  const telegram = params.getTelegramClient();
  const aiService = params.getAiService();

  const eligibleUsers = await prisma.user.findMany({
    where: {
      monthlyReportEnabled: true,
      telegramUserId: { not: null },
    },
  });

  const analyticsUrl = isHttpsDashboardUrl(params.dashboardUrl)
    ? `${params.dashboardUrl.replace(/\/+$/, "")}/analytics`
    : null;
  const inlineKeyboard: InlineKeyboardButton[][] | undefined = analyticsUrl
    ? [[{ text: "📊 Buka Analitik", url: analyticsUrl }]]
    : undefined;

  let sentCount = 0;
  let failedCount = 0;

  for (const user of eligibleUsers) {
    if (user.telegramUserId === null) continue;

    try {
      const [transactions, previousMonthTotal, categories, budgets] =
        await Promise.all([
          findConfirmedTransactionsInRange(prisma, user.id, startIso, endIso),
          getMonthlySpending(prisma, user.id, previousMonthKey),
          getAllCategoriesForUser(prisma, user.id),
          getAllBudgetsWithSpending(prisma, user.id, targetMonthKey),
        ]);

      let totalSpent = 0n;
      const byCategoryMap = new Map<string, { sum: bigint; count: number }>();
      const byDayMap = new Map<string, bigint>();

      for (const tx of transactions) {
        totalSpent += tx.amount;

        const catAgg = byCategoryMap.get(tx.categoryId) ?? {
          sum: 0n,
          count: 0,
        };
        catAgg.sum += tx.amount;
        catAgg.count += 1;
        byCategoryMap.set(tx.categoryId, catAgg);

        const dayIso = tx.transactionDate.toISOString().slice(0, 10);
        byDayMap.set(dayIso, (byDayMap.get(dayIso) ?? 0n) + tx.amount);
      }

      const categoryMap = new Map(categories.map((c) => [c.id, c]));

      const topCategories: MonthlyReportCategoryStat[] = Array.from(
        byCategoryMap.entries(),
      )
        .map(([categoryId, agg]) => {
          const cat = categoryMap.get(categoryId);
          return {
            categoryName: cat?.name ?? "Lainnya",
            categoryIcon: cat?.icon ?? "📦",
            totalSpent: agg.sum,
            transactionCount: agg.count,
            sharePct:
              totalSpent > 0n ? calculateUsagePercent(agg.sum, totalSpent) : 0,
          };
        })
        .sort((a, b) => Number(b.totalSpent - a.totalSpent));

      let highestDay: { isoDate: string; amount: bigint } | null = null;
      for (const [isoDate, amount] of byDayMap.entries()) {
        if (!highestDay || amount > highestDay.amount) {
          highestDay = { isoDate, amount };
        }
      }

      const momChangePct =
        previousMonthTotal > 0n
          ? Number(((totalSpent - previousMonthTotal) * 1000n) / previousMonthTotal) /
            10
          : null;

      let aiInsight = "";
      if (transactions.length > 0) {
        const startMs = Date.now();
        try {
          aiInsight = await aiService.generateMonthlyInsight({
            monthKey: targetMonthKey,
            monthLabel,
            totalSpentIdr: Number(totalSpent),
            totalSpentFormatted: formatIdr(totalSpent),
            transactionCount: transactions.length,
            previousMonthTotalIdr: Number(previousMonthTotal),
            previousMonthTotalFormatted: formatIdr(previousMonthTotal),
            momChangePct,
            topCategories: topCategories.slice(0, 3).map((c) => ({
              name: c.categoryName,
              totalSpentIdr: Number(c.totalSpent),
              totalSpentFormatted: formatIdr(c.totalSpent),
              sharePct: c.sharePct,
            })),
            highestDay: highestDay
              ? {
                  date: highestDay.isoDate,
                  dateLabel: formatWibShortDate(highestDay.isoDate),
                  amountFormatted: formatIdr(highestDay.amount),
                }
              : null,
          });
          await createAiLog(prisma, {
            userId: user.id,
            taskType: "MONTHLY_REPORT",
            status: "SUCCESS",
            latencyMs: Date.now() - startMs,
          });
        } catch (error) {
          const isTimeout =
            error instanceof Error && error.name === "AiTimeoutError";
          await createAiLog(prisma, {
            userId: user.id,
            taskType: "MONTHLY_REPORT",
            status: isTimeout ? "RATE_LIMITED" : "API_ERROR",
            latencyMs: Date.now() - startMs,
            errorCode: isTimeout ? "TIMEOUT" : "API_ERROR",
          });
        }
      }

      const messageText = formatMonthlyReportMessage({
        monthLabel,
        totalSpent,
        transactionCount: transactions.length,
        previousMonthTotal,
        momChangePct,
        topCategories,
        highestDay,
        budgets,
        aiInsight,
      });

      await telegram.sendMessage({
        chatId: Number(user.telegramUserId),
        text: messageText,
        inlineKeyboard,
      });

      sentCount++;
    } catch {
      failedCount++;
    }
  }

  return NextResponse.json(
    {
      ok: true,
      monthKey: targetMonthKey,
      monthLabel,
      eligibleCount: eligibleUsers.length,
      sentCount,
      failedCount,
    },
    { status: 200 },
  );
}
