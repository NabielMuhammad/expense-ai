import { describe, expect, it } from "vitest";
import type { User } from "@/generated/prisma/client";
import { authenticateApiRequest } from "@/application/auth/auth-service";
import {
  getAnalyticsPayload,
  getBudgetsPagePayload,
  getOverviewPayload,
} from "@/application/dashboard/dashboard-service";
import {
  handleAnalyticsRequest,
  handleCreateCategoryRequest,
  handleCreateTransactionRequest,
  handleDeleteBudgetRequest,
  handleDeleteCategoryRequest,
  handleDeleteTransactionRequest,
  handleGetBudgetsRequest,
  handleGetSettingsRequest,
  handleListCategoriesRequest,
  handleListTransactionsRequest,
  handleOverviewRequest,
  handleUpdateCategoryRequest,
  handleUpdateSettingsRequest,
  handleUpdateTransactionRequest,
  handleUpsertBudgetRequest,
} from "@/application/dashboard/mutations-service";
import { GET as overviewRouteGet } from "@/app/api/dashboard/overview/route";
import { GET as transactionsRouteGet } from "@/app/api/transactions/route";
import { GET as analyticsRouteGet } from "@/app/api/analytics/route";
import { GET as budgetsRouteGet } from "@/app/api/budgets/route";
import { GET as categoriesRouteGet } from "@/app/api/categories/route";
import { GET as settingsRouteGet } from "@/app/api/settings/route";
import { hashPassword, verifyPassword } from "@/infrastructure/auth/password-hash";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/infrastructure/auth/jwt-session";
import { createInMemoryPrismaHarness } from "@/tests/helpers/in-memory-prisma";

describe("Phase 4 Dashboard APIs, Calculations & Acceptance Criteria", () => {
  const AUTH_SECRET = "test-auth-session-secret-12345";

  it("enforces authentication (401) across all protected dashboard Next.js API routes", async () => {
    const routes = [
      overviewRouteGet(new Request("http://localhost:3000/api/dashboard/overview")),
      transactionsRouteGet(new Request("http://localhost:3000/api/transactions")),
      analyticsRouteGet(new Request("http://localhost:3000/api/analytics")),
      budgetsRouteGet(new Request("http://localhost:3000/api/budgets")),
      categoriesRouteGet(new Request("http://localhost:3000/api/categories")),
      settingsRouteGet(new Request("http://localhost:3000/api/settings")),
    ];

    const responses = await Promise.all(routes);
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it("validates JWT cookie against persisted user in authenticateApiRequest", async () => {
    const db = createInMemoryPrismaHarness();
    const user = await db.prisma.user.create({
      data: {
        email: "owner@example.com",
        passwordHash: hashPassword("SecretPass123!"),
        name: "Owner",
      },
    });

    const token = signSessionToken({ userId: user.id }, AUTH_SECRET);
    const ok = await authenticateApiRequest({
      requestHeaders: new Headers({ cookie: `${SESSION_COOKIE_NAME}=${token}` }),
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
    });
    expect(ok.ok).toBe(true);

    const missingUserToken = signSessionToken(
      { userId: "99999999-9999-4999-8999-999999999999" },
      AUTH_SECRET,
    );
    const missing = await authenticateApiRequest({
      requestHeaders: new Headers({
        cookie: `${SESSION_COOKIE_NAME}=${missingUserToken}`,
      }),
      authSessionSecret: AUTH_SECRET,
      databaseConfigured: true,
      getPrisma: () => db.prisma,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.response.status).toBe(401);
  });

  it("AC #8 & CRUD: calculates Overview, Analytics, and Budgets strictly from CONFIRMED rows and supports full CRUD + Receipt Confirmation + Undo", async () => {
    const fixedNow = new Date("2026-10-29T05:00:00.000Z"); // 29 Okt 2026 12:00 WIB
    const db = createInMemoryPrismaHarness(() => fixedNow);
    const user = (await db.prisma.user.create({
      data: {
        email: "owner@example.com",
        passwordHash: hashPassword("SecretPass123!"),
        name: "Owner",
        telegramUserId: 777n,
      },
    })) as unknown as User;

    const foodCat = db.state.categories.find((c) => c.slug === "food-beverage")!;
    const transportCat = db.state.categories.find((c) => c.slug === "transportation")!;
    const shoppingCat = db.state.categories.find((c) => c.slug === "shopping")!;

    // September baseline: Rp200.000
    await db.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: foodCat.id,
        amount: 200_000n,
        description: "Makan September",
        merchant: "RM Padang",
        transactionDate: new Date("2026-09-15T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });

    // October CONFIRMED: Rp25.000 + Rp50.000 + Rp125.000 = Rp200.000? Let's make different amount: Rp25.000 (today) + Rp125.000 (earlier) = Rp150.000 -> -25.0% MoM
    const createRes = await handleCreateTransactionRequest(prismaCast(db.prisma), user, {
      amount: 25_000,
      description: "Ayam geprek",
      categoryId: foodCat.id,
      transactionDate: "2026-10-29",
      merchant: "Geprek Bensu",
    });
    expect(createRes.status).toBe(201);

    await db.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: transportCat.id,
        amount: 125_000n,
        description: "Pertamax Turbo",
        merchant: "Pertamina",
        transactionDate: new Date("2026-10-12T00:00:00.000Z"),
        source: "TELEGRAM_TEXT",
        status: "CONFIRMED",
      },
    });

    // Non-CONFIRMED statuses that MUST NOT enter calculations
    const pendingReceipt = await db.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: shoppingCat.id,
        amount: 48_500n,
        description: "Belanja Indomaret",
        merchant: "Indomaret",
        transactionDate: new Date("2026-10-29T00:00:00.000Z"),
        source: "TELEGRAM_RECEIPT",
        status: "PENDING",
        receiptPath: `${user.id}/demo.jpg`,
        rawItems: {
          merchant: "Indomaret",
          transaction_date: "2026-10-29",
          amount: 48_500,
          category_slug: "shopping",
          tax_amount: null,
          discount_amount: null,
          is_readable: true,
          unreadable_reason: null,
          date_fallback_used: false,
          raw_items: [{ name: "Kopi Kenangan", qty: 1, unit_price: 9500, subtotal: 9500 }],
        },
      },
    });

    await db.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: shoppingCat.id,
        amount: 999_000n,
        description: "Dihapus user",
        transactionDate: new Date("2026-10-28T00:00:00.000Z"),
        source: "WEB_DASHBOARD",
        status: "DELETED",
      },
    });

    await db.prisma.transaction.create({
      data: {
        userId: user.id,
        categoryId: shoppingCat.id,
        amount: 500_000n,
        description: "Expired Receipt",
        transactionDate: new Date("2026-10-20T00:00:00.000Z"),
        source: "TELEGRAM_RECEIPT",
        status: "EXPIRED",
      },
    });

    // Upsert Global Budget Rp500.000 & Category Budget Food Rp30.000
    await handleUpsertBudgetRequest(db.prisma, user, {
      categoryId: null,
      amount: 500_000,
      alertThresholdPct: 80,
    });
    const catBudgetRes = await handleUpsertBudgetRequest(db.prisma, user, {
      categoryId: foodCat.id,
      amount: 30_000,
      alertThresholdPct: 80,
    });
    expect(catBudgetRes.status).toBe(200);

    // Check Overview numbers
    const overview = await getOverviewPayload(db.prisma, user.id, "2026-10", fixedNow);
    expect(overview.monthlyTotal).toBe(150_000);
    expect(overview.todayTotal).toBe(25_000);
    expect(overview.todayCount).toBe(1);
    expect(overview.monthlyCount).toBe(2);
    expect(overview.previousMonthTotal).toBe(200_000);
    expect(overview.momChangePct).toBe(-25);
    expect(overview.pendingReceiptCount).toBe(1);
    expect(overview.globalBudget?.percentage).toBe(30);
    expect(overview.budgetAlerts).toHaveLength(1); // Food 25k/30k = 83% -> WARNING
    expect(overview.budgetAlerts[0]?.status.level).toBe("WARNING");

    // Check Analytics matches 100%
    const analytics = await getAnalyticsPayload(db.prisma, user.id, "2026-10", fixedNow);
    expect(analytics.monthlyTotal).toBe(150_000);
    expect(analytics.highestDay?.isoDate).toBe("2026-10-12");
    expect(analytics.highestDay?.amount).toBe(125_000);
    expect(analytics.insights.length).toBeGreaterThanOrEqual(2);

    // Confirm PENDING receipt -> now Rp198.500 total
    const confirmRes = await handleUpdateTransactionRequest(
      db.prisma,
      user,
      pendingReceipt.id,
      { confirm: true },
    );
    expect(confirmRes.status).toBe(200);

    const overviewAfterConfirm = await getOverviewPayload(
      db.prisma,
      user.id,
      "2026-10",
      fixedNow,
    );
    expect(overviewAfterConfirm.monthlyTotal).toBe(198_500);
    expect(overviewAfterConfirm.pendingReceiptCount).toBe(0);

    // List transactions with keyword search + source filter
    const listRes = await handleListTransactionsRequest(
      db.prisma,
      user,
      new URL("http://localhost:3000/api/transactions?search=Indomaret&source=TELEGRAM_RECEIPT"),
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      items: Array<{ id: string; rawItems: unknown }>;
      totalCount: number;
    };
    expect(listBody.totalCount).toBe(1);
    expect(listBody.items[0]?.id).toBe(pendingReceipt.id);

    // Delete & Undo restore
    const delRes = await handleDeleteTransactionRequest(
      db.prisma,
      user,
      pendingReceipt.id,
    );
    expect(delRes.status).toBe(200);
    expect(
      (await getOverviewPayload(db.prisma, user.id, "2026-10", fixedNow)).monthlyTotal,
    ).toBe(150_000);

    const restoreRes = await handleUpdateTransactionRequest(
      db.prisma,
      user,
      pendingReceipt.id,
      { restore: true },
    );
    expect(restoreRes.status).toBe(200);
    expect(
      (await getOverviewPayload(db.prisma, user.id, "2026-10", fixedNow)).monthlyTotal,
    ).toBe(198_500);

    // Verify all GET JSON handlers serialize cleanly without BigInt errors
    const overviewHttpRes = await handleOverviewRequest(
      db.prisma,
      user,
      new URL("http://localhost:3000/api/dashboard/overview?month=2026-10"),
    );
    expect(overviewHttpRes.status).toBe(200);
    await expect(overviewHttpRes.json()).resolves.toMatchObject({
      monthlyTotal: 198_500,
    });

    const analyticsHttpRes = await handleAnalyticsRequest(
      db.prisma,
      user,
      new URL("http://localhost:3000/api/analytics?month=2026-10"),
    );
    expect(analyticsHttpRes.status).toBe(200);
    await expect(analyticsHttpRes.json()).resolves.toMatchObject({
      monthlyTotal: 198_500,
    });

    const budgetsHttpRes = await handleGetBudgetsRequest(
      db.prisma,
      user,
      new URL("http://localhost:3000/api/budgets?month=2026-10"),
    );
    expect(budgetsHttpRes.status).toBe(200);
    await expect(budgetsHttpRes.json()).resolves.toMatchObject({
      monthKey: "2026-10",
    });

    const categoriesHttpRes = await handleListCategoriesRequest(db.prisma, user);
    expect(categoriesHttpRes.status).toBe(200);
    await expect(categoriesHttpRes.json()).resolves.toHaveProperty("categories");

    const settingsHttpRes = await handleGetSettingsRequest(db.prisma, user);
    expect(settingsHttpRes.status).toBe(200);
    await expect(settingsHttpRes.json()).resolves.toMatchObject({
      user: { telegramConnected: true },
    });

    // Reject zero/negative transaction amounts with 400
    const badAmountRes = await handleCreateTransactionRequest(db.prisma, user, {
      amount: 0,
      description: "Nominal nol",
      categoryId: foodCat.id,
      transactionDate: "2026-10-29",
    });
    expect(badAmountRes.status).toBe(400);

    // Delete category budget cleanly
    const budgetsPayload = await getBudgetsPagePayload(db.prisma, user.id, "2026-10");
    const foodBudgetId = budgetsPayload.categoryBudgets[0]!.id;
    const delBudgetRes = await handleDeleteBudgetRequest(
      db.prisma,
      user,
      new URL(`http://localhost:3000/api/budgets?id=${foodBudgetId}`),
    );
    expect(delBudgetRes.status).toBe(200);
  });

  it("protects system categories from edit/delete while allowing custom category CRUD + user settings updates", async () => {
    const db = createInMemoryPrismaHarness();
    const user = (await db.prisma.user.create({
      data: {
        email: "owner@example.com",
        passwordHash: hashPassword("OldPassword123!"),
        name: "Budi",
      },
    })) as unknown as User;

    const systemCat = db.state.categories[0]!;

    // Cannot edit or delete system category -> 403
    const editSysRes = await handleUpdateCategoryRequest(db.prisma, user, {
      id: systemCat.id,
      name: "Modified System",
    });
    expect(editSysRes.status).toBe(403);

    const delSysRes = await handleDeleteCategoryRequest(
      db.prisma,
      user,
      new URL(`http://localhost:3000/api/categories?id=${systemCat.id}`),
    );
    expect(delSysRes.status).toBe(403);

    // Custom category CRUD
    const createCustomRes = await handleCreateCategoryRequest(db.prisma, user, {
      name: "Kopi Spesialti",
      icon: "☕",
      colorToken: "amber",
    });
    expect(createCustomRes.status).toBe(201);
    const createdCustom = (
      (await createCustomRes.json()) as { category: { id: string; slug: string } }
    ).category;
    expect(createdCustom.slug).toBe("custom-kopi-spesialti");

    const updateCustomRes = await handleUpdateCategoryRequest(db.prisma, user, {
      id: createdCustom.id,
      name: "Matcha & Kopi",
    });
    expect(updateCustomRes.status).toBe(200);

    // Cannot delete custom category while in use -> 409
    const txRes = await handleCreateTransactionRequest(db.prisma, user, {
      amount: 32_000,
      description: "Matcha Latte",
      categoryId: createdCustom.id,
      transactionDate: "2026-10-29",
    });
    expect(txRes.status).toBe(201);

    const delInUseRes = await handleDeleteCategoryRequest(
      db.prisma,
      user,
      new URL(`http://localhost:3000/api/categories?id=${createdCustom.id}`),
    );
    expect(delInUseRes.status).toBe(409);

    // Delete transaction, then custom category deletes cleanly
    const createdTx = (
      (await txRes.json()) as { transaction: { id: string } }
    ).transaction;
    await handleDeleteTransactionRequest(db.prisma, user, createdTx.id);

    const delCustomRes = await handleDeleteCategoryRequest(
      db.prisma,
      user,
      new URL(`http://localhost:3000/api/categories?id=${createdCustom.id}`),
    );
    expect(delCustomRes.status).toBe(200);

    // Settings update: reject wrong current password (401), then update profile & password
    const badPwdRes = await handleUpdateSettingsRequest(db.prisma, user, {
      currentPassword: "WrongPassword!",
      newPassword: "NewPassword123!",
    });
    expect(badPwdRes.status).toBe(401);

    const okSettingsRes = await handleUpdateSettingsRequest(db.prisma, user, {
      name: "Budi Santoso",
      monthlyReportEnabled: false,
      budgetAlertEnabled: false,
      currentPassword: "OldPassword123!",
      newPassword: "NewPassword123!",
    });
    expect(okSettingsRes.status).toBe(200);
    const updatedUser = db.state.users.find((u) => u.id === user.id)!;
    expect(updatedUser.name).toBe("Budi Santoso");
    expect(updatedUser.monthlyReportEnabled).toBe(false);
    expect(verifyPassword("NewPassword123!", updatedUser.passwordHash)).toBe(true);
  });
});

function prismaCast<T>(v: T): T {
  return v;
}
