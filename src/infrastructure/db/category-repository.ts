import type { PrismaClient } from "@/generated/prisma/client";
import { SYSTEM_CATEGORY_BY_SLUG } from "@/domain/categories/system-categories";

export interface CategoryOption {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly slug: string;
  readonly colorToken?: string;
  readonly isSystem?: boolean;
}

/**
 * Resolves a category slug to its DB record.
 * Checks user custom categories first (if any), then system categories,
 * falling back to system category "other" so unexpected AI slugs never fail a valid save.
 */
export async function resolveCategoryBySlug(
  prisma: PrismaClient,
  slug: string,
  userId: string,
): Promise<CategoryOption | null> {
  const userCat = await prisma.category.findFirst({
    where: { slug, userId },
    select: { id: true, name: true, icon: true, slug: true, colorToken: true, isSystem: true },
  });
  if (userCat) return userCat;

  const systemCat = await prisma.category.findFirst({
    where: { slug, userId: null, isSystem: true },
    select: { id: true, name: true, icon: true, slug: true, colorToken: true, isSystem: true },
  });
  if (systemCat) return systemCat;

  return prisma.category.findFirst({
    where: { slug: "other", userId: null, isSystem: true },
    select: { id: true, name: true, icon: true, slug: true, colorToken: true, isSystem: true },
  });
}

/**
 * Gets all category options for a user (system + custom), ordered for display.
 */
export async function getAllCategoriesForUser(
  prisma: PrismaClient,
  userId: string,
): Promise<readonly CategoryOption[]> {
  const rows = await prisma.category.findMany({
    where: {
      OR: [{ userId: null, isSystem: true }, { userId }],
    },
    select: {
      id: true,
      name: true,
      icon: true,
      slug: true,
      colorToken: true,
      isSystem: true,
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });

  return rows.map((row) => ({
    ...row,
    colorToken:
      row.colorToken ??
      SYSTEM_CATEGORY_BY_SLUG.get(row.slug)?.colorToken ??
      "slate",
  }));
}

export function slugifyCategoryName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export async function createCustomCategory(
  prisma: PrismaClient,
  params: {
    readonly userId: string;
    readonly name: string;
    readonly icon: string;
    readonly colorToken: string;
  },
): Promise<CategoryOption> {
  const baseSlug = slugifyCategoryName(params.name) || "custom";
  let slug = `custom-${baseSlug}`;

  const conflict = await prisma.category.findFirst({
    where: { slug, OR: [{ userId: params.userId }, { isSystem: true }] },
    select: { id: true },
  });
  if (conflict) {
    slug = `custom-${baseSlug}-${Date.now().toString(36).slice(-4)}`;
  }

  return prisma.category.create({
    data: {
      userId: params.userId,
      name: params.name.trim(),
      slug,
      icon: params.icon.trim(),
      colorToken: params.colorToken,
      isSystem: false,
      sortOrder: 100,
    },
    select: {
      id: true,
      name: true,
      icon: true,
      slug: true,
      colorToken: true,
      isSystem: true,
    },
  });
}

export async function updateCustomCategory(
  prisma: PrismaClient,
  params: {
    readonly categoryId: string;
    readonly userId: string;
    readonly name?: string;
    readonly icon?: string;
    readonly colorToken?: string;
  },
): Promise<{ status: "ok"; category: CategoryOption } | { status: "forbidden_system" | "not_found" }> {
  const existing = await prisma.category.findUnique({
    where: { id: params.categoryId },
    select: { id: true, userId: true, isSystem: true },
  });

  if (!existing) {
    return { status: "not_found" };
  }
  if (existing.isSystem || existing.userId !== params.userId) {
    return { status: "forbidden_system" };
  }

  const updated = await prisma.category.update({
    where: { id: existing.id },
    data: {
      ...(params.name !== undefined ? { name: params.name.trim() } : {}),
      ...(params.icon !== undefined ? { icon: params.icon.trim() } : {}),
      ...(params.colorToken !== undefined ? { colorToken: params.colorToken } : {}),
    },
    select: {
      id: true,
      name: true,
      icon: true,
      slug: true,
      colorToken: true,
      isSystem: true,
    },
  });

  return { status: "ok", category: updated };
}

export async function deleteCustomCategory(
  prisma: PrismaClient,
  categoryId: string,
  userId: string,
): Promise<{ status: "ok" | "forbidden_system" | "not_found" | "in_use" }> {
  const existing = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, userId: true, isSystem: true },
  });

  if (!existing) {
    return { status: "not_found" };
  }
  if (existing.isSystem || existing.userId !== userId) {
    return { status: "forbidden_system" };
  }

  const usageCount = await prisma.transaction.count({
    where: { categoryId: existing.id, userId, status: { not: "DELETED" } },
  });
  if (usageCount > 0) {
    return { status: "in_use" };
  }

  await prisma.category.delete({ where: { id: existing.id } });
  return { status: "ok" };
}
