import type { BudgetHealthLevel } from "@/domain/budget/budget-status";
import type { ReceiptRawItemsPayload } from "@/domain/receipt/receipt-types";
import type {
  TransactionSource,
  TransactionStatus,
} from "@/generated/prisma/enums";

export interface BudgetStatusDto {
  readonly percentage: number;
  readonly level: BudgetHealthLevel;
  readonly label: "Aman" | "Hampir habis" | "Melebihi";
  readonly colorToken: "green" | "yellow" | "red";
  readonly emoji: "🟢" | "🟡" | "🔴";
}

export interface CategoryDto {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly icon: string;
  readonly colorToken: string;
  readonly isSystem: boolean;
}

export interface TransactionDto {
  readonly id: string;
  readonly amount: number;
  readonly description: string;
  readonly merchant: string | null;
  readonly transactionDate: string; // YYYY-MM-DD
  readonly source: TransactionSource;
  readonly status: TransactionStatus;
  readonly hasReceipt: boolean;
  readonly receiptUrl: string | null;
  readonly rawItems: ReceiptRawItemsPayload | null;
  readonly createdAt: string;
  readonly category: CategoryDto;
}

export interface BudgetItemDto {
  readonly id: string;
  readonly categoryId: string | null;
  readonly categoryName: string | null;
  readonly categoryIcon: string | null;
  readonly colorToken: string | null;
  readonly monthKey: string | null;
  readonly amount: number;
  readonly spent: number;
  readonly remaining: number;
  readonly overage: number;
  readonly percentage: number;
  readonly alertThresholdPct: number;
  readonly status: BudgetStatusDto;
}

export interface CategorySpendingShareDto {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly categorySlug: string;
  readonly categoryIcon: string;
  readonly colorToken: string;
  readonly totalSpent: number;
  readonly transactionCount: number;
  readonly sharePct: number;
}

export interface OverviewPayload {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly prevMonthLabel: string;
  readonly todayIso: string;
  readonly monthlyTotal: number;
  readonly previousMonthTotal: number;
  readonly momChangePct: number | null;
  readonly todayTotal: number;
  readonly todayCount: number;
  readonly monthlyCount: number;
  readonly globalBudget: BudgetItemDto | null;
  readonly budgetAlerts: readonly BudgetItemDto[];
  readonly topCategories: readonly CategorySpendingShareDto[];
  readonly recentTransactions: readonly TransactionDto[];
  readonly pendingReceiptCount: number;
}

export interface DailySeriesPointDto {
  readonly isoDate: string;
  readonly dayNumber: string;
  readonly label: string;
  readonly amount: number;
  readonly isHighest: boolean;
}

export interface MonthlySeriesPointDto {
  readonly monthKey: string;
  readonly label: string;
  readonly amount: number;
  readonly isHighest: boolean;
  readonly isCurrent: boolean;
}

export interface AnalyticsCategoryComparisonDto {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly categoryIcon: string;
  readonly slug: string;
  readonly colorToken: string;
  readonly totalSpent: number;
  readonly sharePct: number;
  readonly previousSpent: number;
  readonly momChangePct: number | null;
}

export interface AnalyticsPayload {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly prevMonthLabel: string;
  readonly monthlyTotal: number;
  readonly transactionCount: number;
  readonly previousMonthTotal: number;
  readonly momChangePct: number | null;
  readonly dailyAverage: number;
  readonly highestDay: {
    readonly isoDate: string;
    readonly label: string;
    readonly amount: number;
  } | null;
  readonly dailySeries: readonly DailySeriesPointDto[];
  readonly monthlySeries: readonly MonthlySeriesPointDto[];
  readonly categoryBreakdown: readonly AnalyticsCategoryComparisonDto[];
  readonly insights: readonly string[];
}

export interface PaginatedTransactionsDto {
  readonly items: readonly TransactionDto[];
  readonly totalCount: number;
  readonly page: number;
  readonly pageSize: number;
}
