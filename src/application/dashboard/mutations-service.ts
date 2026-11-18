import { NextResponse } from "next/server";
import { z } from "zod";
import type { PrismaClient, User } from "@/generated/prisma/client";
import type { TransactionSource } from "@/generated/prisma/enums";
import { authenticateApiRequest, toAuthUserProfile } from "@/application/auth/auth-service";
import {
  calculateMomChangePct,
  getAnalyticsPayload,
  getBudgetsPagePayload,
  getOverviewPayload,
  toCategoryDto,
  toTransactionDto,
} from "@/application/dashboard/dashboard-service";
import { CATEGORY_COLOR_TOKENS } from "@/domain/categories/category-colors";
import { getWibDateParts, parseIsoDateToUtcDate } from "@/domain/time/wib";
import { hashPassword, verifyPassword } from "@/infrastructure/auth/password-hash";
import { loadServerConfig } from "@/infrastructure/config/env";
import {
  checkBudgetAlertsForSavedAmounts,
  deleteUserBudget,
  upsertUserBudget,
} from "@/infrastructure/db/budget-repository";
import {
  createCustomCategory,
  deleteCustomCategory,
  getAllCategoriesForUser,
  updateCustomCategory,
} from "@/infrastructure/db/category-repository";
import { getPrismaClient } from "@/infrastructure/db/prisma";
import {
  cancelPendingTransaction,
  createTransaction,
  findTransactionForUser,
  listTransactionsForDashboard,
  softDeleteTransaction,
  undoDeleteTransaction,
  updateTransactionDetails,
} from "@/infrastructure/db/transaction-repository";

const UuidSchema = z.string().uuid();
const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal harus berformat YYYY-MM-DD")
  .refine((val) => {
    try {
      parseIsoDateToUtcDate(val);
      return true;
    } catch {
      return false;
    }
  }, "Tanggal kalender tidak valid");

const PositiveAmountSchema = z.coerce
  .number()
  .int("Nominal harus bilangan bulat Rupiah")
  .positive("Nominal harus lebih besar dari Rp0")
  .max(9_999_999_999, "Nominal terlalu besar");

const CreateTransactionSchema = z.object({
  amount: PositiveAmountSchema,
  description: z.string().trim().min(1, "Deskripsi wajib diisi").max(160),
  categoryId: UuidSchema,
  transactionDate: IsoDateSchema,
  merchant: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

const UpdateTransactionSchema = z
  .object({
    amount: PositiveAmountSchema.optional(),
    description: z.string().trim().min(1).max(160).optional(),
    categoryId: UuidSchema.optional(),
    transactionDate: IsoDateSchema.optional(),
    merchant: z
      .string()
      .trim()
      .max(80)
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
    confirm: z.boolean().optional(),
    restore: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Minimal satu kolom harus diperbarui",
  });

const UpsertBudgetSchema = z.object({
  categoryId: UuidSchema.nullable(),
  monthKey: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable()
    .optional(),
  amount: PositiveAmountSchema,
  alertThresholdPct: z.coerce.number().int().min(10).max(100).default(80),
});

const CreateCategorySchema = z.object({
  name: z.string().trim().min(1, "Nama kategori wajib diisi").max(40),
  icon: z.string().trim().min(1, "Ikon wajib diisi").max(8),
  colorToken: z
    .string()
    .refine((v) => CATEGORY_COLOR_TOKENS.includes(v), "Token warna tidak valid")
    .default("slate"),
});

const UpdateCategorySchema = z.object({
  id: UuidSchema,
  name: z.string().trim().min(1).max(40).optional(),
  icon: z.string().trim().min(1).max(8).optional(),
  colorToken: z
    .string()
    .refine((v) => CATEGORY_COLOR_TOKENS.includes(v), "Token warna tidak valid")
    .optional(),
});

const UpdateSettingsSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().toLowerCase().email("Email tidak valid").optional(),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .refine((tz) => {
      try {
        Intl.DateTimeFormat("id-ID", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Zona waktu tidak valid")
    .optional(),
  monthlyReportEnabled: z.boolean().optional(),
  budgetAlertEnabled: z.boolean().optional(),
  currentPassword: z.string().min(1).optional(),
  newPassword: z.string().min(8, "Kata sandi baru minimal 8 karakter").max(128).optional(),
});

function serializeBudgetAlerts(
  alerts: Awaited<ReturnType<typeof checkBudgetAlertsForSavedAmounts>>,
) {
  return alerts.map((a) => ({
    thresholdCrossed: a.thresholdCrossed,
    categoryName: a.categoryName,
    categoryIcon: a.categoryIcon,
    spent: Number(a.spent),
    budgetAmount: Number(a.budgetAmount),
    percentage: a.percentage,
  }));
}

async function resolveOwnedCategory(
  prisma: PrismaClient,
  userId: string,
  categoryId: string,
): Promise<boolean> {
  const cat = await prisma.category.findFirst({
    where: {
      id: categoryId,
      OR: [{ userId: null, isSystem: true }, { userId }],
    },
    select: { id: true },
  });
  return cat !== null;
}

export async function withAuthenticatedRouteUser(
  request: Request,
  handler: (ctx: {
    prisma: PrismaClient;
    user: User;
  }) => Promise<Response>,
): Promise<Response> {
  const config = loadServerConfig();
  const auth = await authenticateApiRequest({
    requestHeaders: request.headers,
    authSessionSecret: config.authSessionSecret,
    databaseConfigured: Boolean(config.databaseUrl),
    getPrisma: getPrismaClient,
  });

  if (!auth.ok) {
    return auth.response;
  }

  return handler({
    prisma: getPrismaClient(),
    user: auth.user,
  });
}

export async function handleOverviewRequest(
  prisma: PrismaClient,
  user: User,
  url: URL,
): Promise<Response> {
  const payload = await getOverviewPayload(
    prisma,
    user.id,
    url.searchParams.get("month"),
  );
  return NextResponse.json(payload, { status: 200 });
}

export async function handleAnalyticsRequest(
  prisma: PrismaClient,
  user: User,
  url: URL,
): Promise<Response> {
  const payload = await getAnalyticsPayload(
    prisma,
    user.id,
    url.searchParams.get("month"),
  );
  return NextResponse.json(payload, { status: 200 });
}

export async function handleListTransactionsRequest(
  prisma: PrismaClient,
  user: User,
  url: URL,
): Promise<Response> {
  const sp = url.searchParams;
  const search = sp.get("search") ?? undefined;
  const startDateRaw = sp.get("startDate");
  const endDateRaw = sp.get("endDate");
  const sourceRaw = sp.get("source");
  const statusRaw = sp.get("status");
  const categoryIdsRaw = [
    ...sp.getAll("categoryId"),
    ...(sp.get("categoryIds") ? sp.get("categoryIds")!.split(",") : []),
  ]
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (startDateRaw && !IsoDateSchema.safeParse(startDateRaw).success) {
    return NextResponse.json(
      { error: "Parameter startDate tidak valid." },
      { status: 400 },
    );
  }
  if (endDateRaw && !IsoDateSchema.safeParse(endDateRaw).success) {
    return NextResponse.json(
      { error: "Parameter endDate tidak valid." },
      { status: 400 },
    );
  }
  for (const cid of categoryIdsRaw) {
    if (!UuidSchema.safeParse(cid).success) {
      return NextResponse.json(
        { error: "Filter categoryId tidak valid." },
        { status: 400 },
      );
    }
  }

  let source: TransactionSource | undefined;
  if (
    sourceRaw === "TELEGRAM_TEXT" ||
    sourceRaw === "TELEGRAM_RECEIPT" ||
    sourceRaw === "WEB_DASHBOARD"
  ) {
    source = sourceRaw;
  }

  const statusFilter =
    statusRaw === "CONFIRMED" ||
    statusRaw === "PENDING" ||
    statusRaw === "EXPIRED"
      ? statusRaw
      : "ALL_ACTIVE";

  const page = Number(sp.get("page") ?? "1") || 1;
  const pageSize = Number(sp.get("pageSize") ?? "20") || 20;

  const result = await listTransactionsForDashboard(prisma, {
    userId: user.id,
    search,
    startDate: startDateRaw ?? undefined,
    endDate: endDateRaw ?? undefined,
    categoryIds: categoryIdsRaw.length > 0 ? categoryIdsRaw : undefined,
    source,
    statusFilter,
    page,
    pageSize,
  });

  return NextResponse.json(
    {
      items: result.items.map(toTransactionDto),
      totalCount: result.totalCount,
      page: result.page,
      pageSize: result.pageSize,
    },
    { status: 200 },
  );
}

export async function handleCreateTransactionRequest(
  prisma: PrismaClient,
  user: User,
  rawBody: unknown,
): Promise<Response> {
  const parsed = CreateTransactionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data transaksi tidak valid." },
      { status: 400 },
    );
  }

  const validCategory = await resolveOwnedCategory(
    prisma,
    user.id,
    parsed.data.categoryId,
  );
  if (!validCategory) {
    return NextResponse.json(
      { error: "Kategori tidak ditemukan." },
      { status: 400 },
    );
  }

  const amountBigInt = BigInt(parsed.data.amount);
  const created = await createTransaction(prisma, {
    userId: user.id,
    categoryId: parsed.data.categoryId,
    amount: amountBigInt,
    description: parsed.data.description,
    merchant: parsed.data.merchant,
    transactionDate: parsed.data.transactionDate,
    source: "WEB_DASHBOARD",
    status: "CONFIRMED",
    idempotencyKey: null,
    telegramChatId: null,
    telegramMessageId: null,
  });

  const savedByCategory = new Map<string, bigint>([
    [created.categoryId, amountBigInt],
  ]);
  const alerts = await checkBudgetAlertsForSavedAmounts(prisma, {
    userId: user.id,
    monthKey: parsed.data.transactionDate.slice(0, 7),
    budgetAlertEnabled: user.budgetAlertEnabled,
    savedByCategory,
  });

  return NextResponse.json(
    {
      transaction: toTransactionDto(created),
      alerts: serializeBudgetAlerts(alerts),
    },
    { status: 201 },
  );
}

export async function handleUpdateTransactionRequest(
  prisma: PrismaClient,
  user: User,
  transactionId: string,
  rawBody: unknown,
): Promise<Response> {
  if (!UuidSchema.safeParse(transactionId).success) {
    return NextResponse.json(
      { error: "ID transaksi tidak valid." },
      { status: 400 },
    );
  }

  const parsed = UpdateTransactionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Perubahan tidak valid." },
      { status: 400 },
    );
  }

  if (parsed.data.restore) {
    const restored = await undoDeleteTransaction(prisma, transactionId, user.id);
    if (!restored) {
      return NextResponse.json(
        { error: "Transaksi yang dihapus tidak ditemukan." },
        { status: 404 },
      );
    }
    return NextResponse.json(
      { transaction: toTransactionDto(restored), alerts: [] },
      { status: 200 },
    );
  }

  if (parsed.data.categoryId) {
    const validCat = await resolveOwnedCategory(
      prisma,
      user.id,
      parsed.data.categoryId,
    );
    if (!validCat) {
      return NextResponse.json(
        { error: "Kategori tidak ditemukan." },
        { status: 400 },
      );
    }
  }

  const existing = await findTransactionForUser(prisma, transactionId, user.id);
  if (
    !existing ||
    existing.status === "DELETED" ||
    existing.status === "CANCELLED"
  ) {
    return NextResponse.json(
      { error: "Transaksi tidak ditemukan." },
      { status: 404 },
    );
  }

  const shouldConfirm =
    parsed.data.confirm === true && existing.status === "PENDING";

  const updated = await updateTransactionDetails(prisma, {
    transactionId: existing.id,
    userId: user.id,
    ...(parsed.data.amount !== undefined
      ? { amount: BigInt(parsed.data.amount) }
      : {}),
    ...(parsed.data.description !== undefined
      ? { description: parsed.data.description }
      : {}),
    ...(parsed.data.merchant !== undefined
      ? { merchant: parsed.data.merchant }
      : {}),
    ...(parsed.data.categoryId !== undefined
      ? { categoryId: parsed.data.categoryId }
      : {}),
    ...(parsed.data.transactionDate !== undefined
      ? { transactionDate: parsed.data.transactionDate }
      : {}),
    ...(shouldConfirm ? { status: "CONFIRMED" as const } : {}),
  });

  if (!updated) {
    return NextResponse.json(
      { error: "Transaksi tidak dapat diperbarui." },
      { status: 400 },
    );
  }

  let alerts: ReturnType<typeof serializeBudgetAlerts> = [];
  if (shouldConfirm) {
    const rawAlerts = await checkBudgetAlertsForSavedAmounts(prisma, {
      userId: user.id,
      monthKey: updated.transactionDate.toISOString().slice(0, 7),
      budgetAlertEnabled: user.budgetAlertEnabled,
      savedByCategory: new Map([[updated.categoryId, updated.amount]]),
    });
    alerts = serializeBudgetAlerts(rawAlerts);
  }

  return NextResponse.json(
    { transaction: toTransactionDto(updated), alerts },
    { status: 200 },
  );
}

export async function handleDeleteTransactionRequest(
  prisma: PrismaClient,
  user: User,
  transactionId: string,
): Promise<Response> {
  if (!UuidSchema.safeParse(transactionId).success) {
    return NextResponse.json(
      { error: "ID transaksi tidak valid." },
      { status: 400 },
    );
  }

  const existing = await findTransactionForUser(prisma, transactionId, user.id);
  if (
    !existing ||
    existing.status === "DELETED" ||
    existing.status === "CANCELLED"
  ) {
    return NextResponse.json(
      { error: "Transaksi tidak ditemukan." },
      { status: 404 },
    );
  }

  if (existing.status === "PENDING") {
    await cancelPendingTransaction(prisma, existing.id, user.id);
    return NextResponse.json(
      { ok: true, transactionId: existing.id, canUndo: false },
      { status: 200 },
    );
  }

  if (existing.status === "EXPIRED") {
    await prisma.transaction.update({
      where: { id: existing.id },
      data: { status: "CANCELLED" },
    });
    return NextResponse.json(
      { ok: true, transactionId: existing.id, canUndo: false },
      { status: 200 },
    );
  }

  const deleted = await softDeleteTransaction(prisma, existing.id, user.id);
  if (!deleted) {
    return NextResponse.json(
      { error: "Transaksi gagal dihapus." },
      { status: 404 },
    );
  }

  return NextResponse.json(
    { ok: true, transactionId: existing.id, canUndo: true },
    { status: 200 },
  );
}

export async function handleGetBudgetsRequest(
  prisma: PrismaClient,
  user: User,
  url: URL,
): Promise<Response> {
  const payload = await getBudgetsPagePayload(
    prisma,
    user.id,
    url.searchParams.get("month"),
  );
  return NextResponse.json(payload, { status: 200 });
}

export async function handleUpsertBudgetRequest(
  prisma: PrismaClient,
  user: User,
  rawBody: unknown,
): Promise<Response> {
  const parsed = UpsertBudgetSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data anggaran tidak valid." },
      { status: 400 },
    );
  }

  if (parsed.data.categoryId) {
    const validCat = await resolveOwnedCategory(
      prisma,
      user.id,
      parsed.data.categoryId,
    );
    if (!validCat) {
      return NextResponse.json(
        { error: "Kategori tidak ditemukan." },
        { status: 400 },
      );
    }
  }

  const budget = await upsertUserBudget(prisma, {
    userId: user.id,
    categoryId: parsed.data.categoryId,
    monthKey: parsed.data.monthKey ?? null,
    amount: BigInt(parsed.data.amount),
    alertThresholdPct: parsed.data.alertThresholdPct,
  });

  const payload = await getBudgetsPagePayload(
    prisma,
    user.id,
    parsed.data.monthKey ?? getWibDateParts().monthKey,
  );

  return NextResponse.json(
    {
      budgetId: budget.id,
      ...payload,
    },
    { status: 200 },
  );
}

export async function handleDeleteBudgetRequest(
  prisma: PrismaClient,
  user: User,
  url: URL,
): Promise<Response> {
  const id = url.searchParams.get("id");
  if (!id || !UuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { error: "Parameter id anggaran tidak valid." },
      { status: 400 },
    );
  }

  const removed = await deleteUserBudget(prisma, id, user.id);
  if (!removed) {
    return NextResponse.json(
      { error: "Anggaran tidak ditemukan." },
      { status: 404 },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function handleListCategoriesRequest(
  prisma: PrismaClient,
  user: User,
): Promise<Response> {
  const categories = await getAllCategoriesForUser(prisma, user.id);
  return NextResponse.json(
    { categories: categories.map(toCategoryDto) },
    { status: 200 },
  );
}

export async function handleCreateCategoryRequest(
  prisma: PrismaClient,
  user: User,
  rawBody: unknown,
): Promise<Response> {
  const parsed = CreateCategorySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data kategori tidak valid." },
      { status: 400 },
    );
  }

  const created = await createCustomCategory(prisma, {
    userId: user.id,
    name: parsed.data.name,
    icon: parsed.data.icon,
    colorToken: parsed.data.colorToken,
  });

  return NextResponse.json(
    { category: toCategoryDto(created) },
    { status: 201 },
  );
}

export async function handleUpdateCategoryRequest(
  prisma: PrismaClient,
  user: User,
  rawBody: unknown,
): Promise<Response> {
  const parsed = UpdateCategorySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data kategori tidak valid." },
      { status: 400 },
    );
  }

  const result = await updateCustomCategory(prisma, {
    categoryId: parsed.data.id,
    userId: user.id,
    name: parsed.data.name,
    icon: parsed.data.icon,
    colorToken: parsed.data.colorToken,
  });

  if (result.status === "not_found") {
    return NextResponse.json(
      { error: "Kategori tidak ditemukan." },
      { status: 404 },
    );
  }
  if (result.status !== "ok") {
    return NextResponse.json(
      { error: "Kategori bawaan sistem tidak dapat diubah." },
      { status: 403 },
    );
  }

  return NextResponse.json(
    { category: toCategoryDto(result.category) },
    { status: 200 },
  );
}

export async function handleDeleteCategoryRequest(
  prisma: PrismaClient,
  user: User,
  url: URL,
): Promise<Response> {
  const id = url.searchParams.get("id");
  if (!id || !UuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { error: "Parameter id kategori tidak valid." },
      { status: 400 },
    );
  }

  const result = await deleteCustomCategory(prisma, id, user.id);
  if (result.status === "not_found") {
    return NextResponse.json(
      { error: "Kategori tidak ditemukan." },
      { status: 404 },
    );
  }
  if (result.status === "forbidden_system") {
    return NextResponse.json(
      { error: "Kategori bawaan sistem tidak dapat dihapus." },
      { status: 403 },
    );
  }
  if (result.status === "in_use") {
    return NextResponse.json(
      { error: "Kategori masih digunakan oleh transaksi aktif." },
      { status: 409 },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function handleGetSettingsRequest(
  prisma: PrismaClient,
  user: User,
): Promise<Response> {
  const categories = await getAllCategoriesForUser(prisma, user.id);
  return NextResponse.json(
    {
      user: toAuthUserProfile(user),
      categories: categories.map(toCategoryDto),
    },
    { status: 200 },
  );
}

export async function handleUpdateSettingsRequest(
  prisma: PrismaClient,
  user: User,
  rawBody: unknown,
): Promise<Response> {
  const parsed = UpdateSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Pengaturan tidak valid." },
      { status: 400 },
    );
  }

  const data = parsed.data;
  const updateData: {
    name?: string;
    email?: string;
    timezone?: string;
    monthlyReportEnabled?: boolean;
    budgetAlertEnabled?: boolean;
    passwordHash?: string;
  } = {};

  if (data.name !== undefined) {
    updateData.name = data.name;
  }

  if (data.email !== undefined && data.email !== user.email) {
    const emailConflict = await prisma.user.findUnique({
      where: { email: data.email },
      select: { id: true },
    });
    if (emailConflict && emailConflict.id !== user.id) {
      return NextResponse.json(
        { error: "Email tersebut sudah digunakan oleh akun lain." },
        { status: 409 },
      );
    }
    updateData.email = data.email;
  }

  if (data.timezone !== undefined) {
    updateData.timezone = data.timezone;
  }
  if (data.monthlyReportEnabled !== undefined) {
    updateData.monthlyReportEnabled = data.monthlyReportEnabled;
  }
  if (data.budgetAlertEnabled !== undefined) {
    updateData.budgetAlertEnabled = data.budgetAlertEnabled;
  }

  if (data.newPassword !== undefined) {
    if (!data.currentPassword) {
      return NextResponse.json(
        { error: "Kata sandi saat ini wajib diisi untuk mengganti kata sandi." },
        { status: 400 },
      );
    }
    if (!verifyPassword(data.currentPassword, user.passwordHash)) {
      return NextResponse.json(
        { error: "Kata sandi saat ini salah." },
        { status: 401 },
      );
    }
    updateData.passwordHash = hashPassword(data.newPassword);
  }

  const updated =
    Object.keys(updateData).length > 0
      ? await prisma.user.update({
          where: { id: user.id },
          data: updateData,
        })
      : user;

  return NextResponse.json(
    { user: toAuthUserProfile(updated) },
    { status: 200 },
  );
}

// Re-export helper to silence unused import warning if needed or help analytics consumers
export { calculateMomChangePct };
