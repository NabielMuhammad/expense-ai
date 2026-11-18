import { Suspense } from "react";
import { toCategoryDto } from "@/application/dashboard/dashboard-service";
import { AppShell } from "@/components/layout/app-shell";
import { getWibDateParts } from "@/domain/time/wib";
import { requireAuthenticatedUser } from "@/infrastructure/auth/current-session";
import { getAllCategoriesForUser } from "@/infrastructure/db/category-repository";
import { getPrismaClient } from "@/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await requireAuthenticatedUser();
  const categories = await getAllCategoriesForUser(getPrismaClient(), user.id);
  const categoryDtos = categories.map(toCategoryDto);
  const currentMonthKey = getWibDateParts().monthKey;

  return (
    <Suspense fallback={<div className="min-h-dvh p-6" />}>
      <AppShell
        user={user}
        initialCategories={categoryDtos}
        currentMonthKey={currentMonthKey}
      >
        {children}
      </AppShell>
    </Suspense>
  );
}
