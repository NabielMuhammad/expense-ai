import type { Metadata } from "next";
import {
  resolveMonthKey,
  toCategoryDto,
  toTransactionDto,
} from "@/application/dashboard/dashboard-service";
import { TransactionsView } from "@/components/dashboard/transactions-view";
import { getWibDateParts, getWibMonthDateRange } from "@/domain/time/wib";
import { requireAuthenticatedUser } from "@/infrastructure/auth/current-session";
import { getAllCategoriesForUser } from "@/infrastructure/db/category-repository";
import { getPrismaClient } from "@/infrastructure/db/prisma";
import { listTransactionsForDashboard } from "@/infrastructure/db/transaction-repository";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Transaksi",
};

interface TransactionsPageProps {
  readonly searchParams: Promise<{ month?: string; status?: string }>;
}

export default async function TransactionsPage({
  searchParams,
}: TransactionsPageProps) {
  const user = await requireAuthenticatedUser();
  const params = await searchParams;
  const monthKey = resolveMonthKey(params.month);
  const { startIso, endIso } = getWibMonthDateRange(monthKey);
  const todayIso = getWibDateParts().isoDate;

  const initialStatus =
    params.status === "CONFIRMED" ||
    params.status === "PENDING" ||
    params.status === "EXPIRED"
      ? params.status
      : "ALL_ACTIVE";

  const prisma = getPrismaClient();
  const [listResult, categories] = await Promise.all([
    listTransactionsForDashboard(prisma, {
      userId: user.id,
      startDate: startIso,
      endDate: endIso,
      statusFilter: initialStatus,
      page: 1,
      pageSize: 20,
    }),
    getAllCategoriesForUser(prisma, user.id),
  ]);

  return (
    <TransactionsView
      key={`${monthKey}-${initialStatus}`}
      initialData={{
        items: listResult.items.map(toTransactionDto),
        totalCount: listResult.totalCount,
        page: listResult.page,
        pageSize: listResult.pageSize,
      }}
      initialCategories={categories.map(toCategoryDto)}
      initialMonthKey={monthKey}
      todayIso={todayIso}
      initialStatus={initialStatus}
    />
  );
}
