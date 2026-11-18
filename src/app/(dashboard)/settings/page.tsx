import type { Metadata } from "next";
import { toCategoryDto } from "@/application/dashboard/dashboard-service";
import { SettingsView } from "@/components/dashboard/settings-view";
import { requireAuthenticatedUser } from "@/infrastructure/auth/current-session";
import { getAllCategoriesForUser } from "@/infrastructure/db/category-repository";
import { getPrismaClient } from "@/infrastructure/db/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pengaturan",
};

export default async function SettingsPage() {
  const user = await requireAuthenticatedUser();
  const categories = await getAllCategoriesForUser(getPrismaClient(), user.id);

  return (
    <SettingsView
      initialUser={user}
      initialCategories={categories.map(toCategoryDto)}
    />
  );
}
