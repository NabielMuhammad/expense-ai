import type { Metadata } from "next";
import {
  getBudgetsPagePayload,
  resolveMonthKey,
} from "@/application/dashboard/dashboard-service";
import { BudgetsView } from "@/components/dashboard/budgets-view";
import { requireAuthenticatedUser } from "@/infrastructure/auth/current-session";
import { getPrismaClient } from "@/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Anggaran",
};

interface BudgetsPageProps {
  readonly searchParams: Promise<{ month?: string }>;
}

export default async function BudgetsPage({ searchParams }: BudgetsPageProps) {
  const user = await requireAuthenticatedUser();
  const params = await searchParams;
  const monthKey = resolveMonthKey(params.month);
  const initialData = await getBudgetsPagePayload(
    getPrismaClient(),
    user.id,
    monthKey,
  );

  return (
    <BudgetsView
      key={monthKey}
      initialData={initialData}
      initialMonthKey={monthKey}
    />
  );
}
