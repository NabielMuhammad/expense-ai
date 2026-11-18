import type { Metadata } from "next";
import {
  getAnalyticsPayload,
  resolveMonthKey,
} from "@/application/dashboard/dashboard-service";
import { AnalyticsView } from "@/components/dashboard/analytics-view";
import { requireAuthenticatedUser } from "@/infrastructure/auth/current-session";
import { getPrismaClient } from "@/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Analitik",
};

interface AnalyticsPageProps {
  readonly searchParams: Promise<{ month?: string }>;
}

export default async function AnalyticsPage({
  searchParams,
}: AnalyticsPageProps) {
  const user = await requireAuthenticatedUser();
  const params = await searchParams;
  const monthKey = resolveMonthKey(params.month);
  const initialData = await getAnalyticsPayload(
    getPrismaClient(),
    user.id,
    monthKey,
  );

  return (
    <AnalyticsView
      key={monthKey}
      initialData={initialData}
      initialMonthKey={monthKey}
    />
  );
}
