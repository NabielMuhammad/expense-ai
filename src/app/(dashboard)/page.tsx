import type { Metadata } from "next";
import {
  getOverviewPayload,
  resolveMonthKey,
  toCategoryDto,
} from "@/application/dashboard/dashboard-service";
import { OverviewView } from "@/components/dashboard/overview-view";
import { requireAuthenticatedUser } from "@/infrastructure/auth/current-session";
import { getAllCategoriesForUser } from "@/infrastructure/db/category-repository";
import { getPrismaClient } from "@/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Overview",
};

interface OverviewPageProps {
  readonly searchParams: Promise<{ month?: string }>;
}

export default async function OverviewPage({ searchParams }: OverviewPageProps) {
  const user = await requireAuthenticatedUser();
  const params = await searchParams;
  const monthKey = resolveMonthKey(params.month);
  const prisma = getPrismaClient();

  const [initialData, categories] = await Promise.all([
    getOverviewPayload(prisma, user.id, monthKey),
    getAllCategoriesForUser(prisma, user.id),
  ]);

  return (
    <OverviewView
      key={monthKey}
      initialData={initialData}
      initialCategories={categories.map(toCategoryDto)}
      initialMonthKey={monthKey}
    />
  );
}
