import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AuthUserProfile } from "@/application/auth/auth-service";
import type {
  AnalyticsPayload,
  BudgetItemDto,
  CategoryDto,
  OverviewPayload,
  PaginatedTransactionsDto,
  TransactionDto,
} from "@/application/dashboard/dashboard-types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams("month=2026-10"),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

import { LoginForm } from "@/components/auth/login-form";
import { AnalyticsView } from "@/components/dashboard/analytics-view";
import { BudgetsView, type BudgetsPagePayload } from "@/components/dashboard/budgets-view";
import { OverviewView } from "@/components/dashboard/overview-view";
import { SettingsView } from "@/components/dashboard/settings-view";
import { TransactionsView } from "@/components/dashboard/transactions-view";
import { AppShell } from "@/components/layout/app-shell";
import { DeleteConfirmDialog } from "@/components/transactions/delete-confirm-dialog";
import { ReceiptDetailDialog } from "@/components/transactions/receipt-detail-dialog";
import { TransactionFormDialog } from "@/components/transactions/transaction-form-dialog";
import { ToastProvider } from "@/components/ui/toast-provider";

const SAMPLE_CATEGORIES: readonly CategoryDto[] = [
  {
    id: "cat-food",
    name: "Makan & Minum",
    slug: "makan-minum",
    icon: "🍜",
    colorToken: "amber",
    isSystem: true,
  },
  {
    id: "cat-transport",
    name: "Transport",
    slug: "transport",
    icon: "🚗",
    colorToken: "blue",
    isSystem: true,
  },
  {
    id: "cat-coffee",
    name: "Kopi Spesialti",
    slug: "kopi-spesialti",
    icon: "☕",
    colorToken: "coral",
    isSystem: false,
  },
];

const SAMPLE_TRANSACTIONS: readonly TransactionDto[] = [
  {
    id: "tx-receipt-1",
    amount: 45_000,
    description: "Makan malam Warung Pojok",
    merchant: "Warung Pojok",
    transactionDate: "2026-10-29",
    source: "TELEGRAM_RECEIPT",
    status: "CONFIRMED",
    hasReceipt: true,
    receiptUrl: "/api/receipts/tx-receipt-1",
    rawItems: {
      tax_amount: 4_000,
      discount_amount: 2_000,
      date_inferred: false,
      telegram_preview_message_id: null,
      items: [
        { name: "Nasi Goreng Spesial", qty: 1, unit_price: 28_000, subtotal: 28_000 },
        { name: "Es Teh Tawar", qty: 2, unit_price: 7_500, subtotal: 15_000 },
      ],
    },
    createdAt: "2026-10-29T12:15:00.000Z",
    category: SAMPLE_CATEGORIES[0]!,
  },
  {
    id: "tx-pending-2",
    amount: 72_500,
    description: "Isi bensin Pertamax",
    merchant: "SPBU Pertamina",
    transactionDate: "2026-10-28",
    source: "TELEGRAM_TEXT",
    status: "PENDING",
    hasReceipt: false,
    receiptUrl: null,
    rawItems: null,
    createdAt: "2026-10-28T07:30:00.000Z",
    category: SAMPLE_CATEGORIES[1]!,
  },
];

const SAFE_STATUS: BudgetItemDto["status"] = {
  percentage: 62,
  level: "SAFE",
  label: "Aman",
  colorToken: "green",
  emoji: "🟢",
};

const WARNING_STATUS: BudgetItemDto["status"] = {
  percentage: 81,
  level: "WARNING",
  label: "Hampir habis",
  colorToken: "yellow",
  emoji: "🟡",
};

const EXCEEDED_STATUS: BudgetItemDto["status"] = {
  percentage: 112,
  level: "EXCEEDED",
  label: "Melebihi",
  colorToken: "red",
  emoji: "🔴",
};

const SAMPLE_GLOBAL_BUDGET: BudgetItemDto = {
  id: "bud-global",
  categoryId: null,
  categoryName: null,
  categoryIcon: null,
  colorToken: null,
  monthKey: "2026-10",
  amount: 3_500_000,
  spent: 2_847_500,
  remaining: 652_500,
  overage: 0,
  percentage: 81,
  alertThresholdPct: 80,
  status: WARNING_STATUS,
};

const SAMPLE_CATEGORY_BUDGETS: readonly BudgetItemDto[] = [
  {
    id: "bud-cat-food",
    categoryId: "cat-food",
    categoryName: "Makan & Minum",
    categoryIcon: "🍜",
    colorToken: "amber",
    monthKey: "2026-10",
    amount: 1_500_000,
    spent: 930_000,
    remaining: 570_000,
    overage: 0,
    percentage: 62,
    alertThresholdPct: 80,
    status: SAFE_STATUS,
  },
  {
    id: "bud-cat-transport",
    categoryId: "cat-transport",
    categoryName: "Transport",
    categoryIcon: "🚗",
    colorToken: "blue",
    monthKey: "2026-10",
    amount: 700_000,
    spent: 784_000,
    remaining: 0,
    overage: 84_000,
    percentage: 112,
    alertThresholdPct: 80,
    status: EXCEEDED_STATUS,
  },
];

const SAMPLE_USER: AuthUserProfile = {
  id: "user-1",
  name: "Budi Santoso",
  email: "budi@expense.local",
  telegramConnected: true,
  telegramUsername: "budi_finance",
  timezone: "Asia/Jakarta",
  currency: "IDR",
  monthlyReportEnabled: true,
  budgetAlertEnabled: false,
};

function renderWithToast(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ToastProvider, null, node));
}

describe("Phase 4 UI SSR rendering verification", () => {
  it("renders LoginForm with accessible labels and autofill hardening attributes", () => {
    const html = renderWithToast(<LoginForm />);

    expect(html).toContain('id="login-email"');
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('autoCorrect="off"');
    expect(html).toContain('autoCapitalize="off"');
    expect(html).toContain('aria-controls="login-password"');
    expect(html).toContain("Masuk");
  });

  it("renders AppShell and OverviewView with desain 1.md tokens, metrics, and alert hierarchy", () => {
    const overview: OverviewPayload = {
      monthKey: "2026-10",
      monthLabel: "Okt 2026",
      prevMonthLabel: "Sep 2026",
      todayIso: "2026-10-29",
      monthlyTotal: 2_847_500,
      previousMonthTotal: 2_450_000,
      momChangePct: 16,
      todayTotal: 45_000,
      todayCount: 1,
      monthlyCount: 18,
      globalBudget: SAMPLE_GLOBAL_BUDGET,
      budgetAlerts: [SAMPLE_GLOBAL_BUDGET, SAMPLE_CATEGORY_BUDGETS[1]!],
      topCategories: [
        {
          categoryId: "cat-food",
          categoryName: "Makan & Minum",
          categorySlug: "makan-minum",
          categoryIcon: "🍜",
          colorToken: "amber",
          totalSpent: 1_235_000,
          transactionCount: 9,
          sharePct: 43,
        },
        {
          categoryId: "cat-transport",
          categoryName: "Transport",
          categorySlug: "transport",
          categoryIcon: "🚗",
          colorToken: "blue",
          totalSpent: 784_000,
          transactionCount: 5,
          sharePct: 28,
        },
      ],
      recentTransactions: SAMPLE_TRANSACTIONS,
      pendingReceiptCount: 1,
    };

    const html = renderWithToast(
      <AppShell
        user={SAMPLE_USER}
        initialCategories={SAMPLE_CATEGORIES}
        currentMonthKey="2026-10"
      >
        <OverviewView
          initialData={overview}
          initialCategories={SAMPLE_CATEGORIES}
          initialMonthKey="2026-10"
        />
      </AppShell>,
    );

    expect(html).toContain("Lewati ke konten utama");
    expect(html).toContain("Budi Santoso");
    expect(html).toContain("Overview");
    expect(html).toContain("Transaksi");
    expect(html).toContain("Analitik");
    expect(html).toContain("Anggaran");
    expect(html).toContain("Pengaturan");
    expect(html).toContain("Rp2.847.500");
    expect(html).toContain("Hampir habis");
    expect(html).toContain("melewati 100%");
    expect(html).toContain("1 struk pending");
    expect(html).toContain("Makan malam Warung Pojok");
    // Only AppShell owns the page's single <h1>
    expect((html.match(/<h1\b/g) ?? []).length).toBe(1);
  });

  it("renders OverviewView empty state when monthlyCount === 0 and no pending receipts", () => {
    const emptyOverview: OverviewPayload = {
      monthKey: "2026-10",
      monthLabel: "Okt 2026",
      prevMonthLabel: "Sep 2026",
      todayIso: "2026-10-29",
      monthlyTotal: 0,
      previousMonthTotal: 0,
      momChangePct: null,
      todayTotal: 0,
      todayCount: 0,
      monthlyCount: 0,
      globalBudget: null,
      budgetAlerts: [],
      topCategories: [],
      recentTransactions: [],
      pendingReceiptCount: 0,
    };

    const html = renderWithToast(
      <OverviewView
        initialData={emptyOverview}
        initialCategories={SAMPLE_CATEGORIES}
        initialMonthKey="2026-10"
      />,
    );

    expect(html).toContain("Belum ada pengeluaran pada Okt 2026");
    expect(html).toContain("Buka Bot Telegram");
  });

  it("renders TransactionsView with desktop table, mobile date groups, receipt badge, and pagination", () => {
    const pageData: PaginatedTransactionsDto = {
      items: SAMPLE_TRANSACTIONS,
      totalCount: 2,
      page: 1,
      pageSize: 20,
    };

    const html = renderWithToast(
      <TransactionsView
        initialData={pageData}
        initialCategories={SAMPLE_CATEGORIES}
        initialMonthKey="2026-10"
        todayIso="2026-10-29"
        initialStatus="ALL_ACTIVE"
      />,
    );

    expect(html).toContain("Daftar transaksi pengeluaran periode terpilih");
    expect(html).toContain("Warung Pojok");
    expect(html).toContain("Struk");
    expect(html).toContain("Pending");
    expect(html).toContain("Hari ini");
    expect(html).toContain("Kemarin");
    expect(html).toContain("1–2");
    expect(html).toContain("2</strong> transaksi");
  });

  it("renders AnalyticsView with accessible tabs, comparison table, and AI insights", () => {
    const analytics: AnalyticsPayload = {
      monthKey: "2026-10",
      monthLabel: "Okt 2026",
      prevMonthLabel: "Sep 2026",
      monthlyTotal: 2_847_500,
      transactionCount: 18,
      previousMonthTotal: 2_450_000,
      momChangePct: 16,
      dailyAverage: 91_855,
      highestDay: {
        isoDate: "2026-10-18",
        label: "18 Okt",
        amount: 420_000,
      },
      dailySeries: [
        {
          isoDate: "2026-10-18",
          dayNumber: "18",
          label: "18 Okt",
          amount: 420_000,
          isHighest: true,
        },
        {
          isoDate: "2026-10-29",
          dayNumber: "29",
          label: "29 Okt",
          amount: 45_000,
          isHighest: false,
        },
      ],
      monthlySeries: [
        {
          monthKey: "2026-09",
          label: "Sep 2026",
          amount: 2_450_000,
          isHighest: false,
          isCurrent: false,
        },
        {
          monthKey: "2026-10",
          label: "Okt 2026",
          amount: 2_847_500,
          isHighest: true,
          isCurrent: true,
        },
      ],
      categoryBreakdown: [
        {
          categoryId: "cat-food",
          categoryName: "Makan & Minum",
          categoryIcon: "🍜",
          slug: "makan-minum",
          colorToken: "amber",
          totalSpent: 1_235_000,
          sharePct: 43,
          previousSpent: 1_050_000,
          momChangePct: 18,
        },
      ],
      insights: [
        "Pengeluaran makan malam tertinggi terjadi pada 18 Okt sebesar Rp420.000.",
      ],
    };

    const html = renderWithToast(
      <AnalyticsView initialData={analytics} initialMonthKey="2026-10" />,
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain("Harian");
    expect(html).toContain("Bulanan");
    expect(html).toContain("Laporan Bulanan");
    expect(html).toContain("Rp2.847.500");
    expect(html).toContain("Makan &amp; Minum");
  });

  it("renders BudgetsView with global slider, status badges (Aman/Melebihi), and category cards", () => {
    const payload: BudgetsPagePayload = {
      monthKey: "2026-10",
      monthLabel: "Okt 2026",
      globalBudget: SAMPLE_GLOBAL_BUDGET,
      categoryBudgets: SAMPLE_CATEGORY_BUDGETS,
      categories: SAMPLE_CATEGORIES,
    };

    const html = renderWithToast(
      <BudgetsView initialData={payload} initialMonthKey="2026-10" />,
    );

    expect(html).toContain("Budget Bulanan Global");
    expect(html).toContain("ea-slider");
    expect(html).toContain("Aman");
    expect(html).toContain("Hampir habis");
    expect(html).toContain("Melebihi");
    expect(html).toContain("Tambah budget kategori");
  });

  it("renders SettingsView with 3-state theme selector, native switches, and system/custom categories", () => {
    const html = renderWithToast(
      <SettingsView
        initialUser={SAMPLE_USER}
        initialCategories={SAMPLE_CATEGORIES}
      />,
    );

    expect(html).toContain("Terang");
    expect(html).toContain("Gelap");
    expect(html).toContain("Sistem");
    expect(html).toContain("Asia/Jakarta (WIB · UTC+7)");
    expect(html).toContain('role="switch"');
    expect(html).toContain('id="toggle-monthly-report" type="checkbox" role="switch" class="ea-switch" checked=""');
    expect(html).toContain('id="toggle-budget-alert" type="checkbox" role="switch" class="ea-switch"');
    expect(html).toContain("@budi_finance");
    expect(html).toContain("Kopi Spesialti");
  });

  it("renders ReceiptDetailDialog, TransactionFormDialog, and DeleteConfirmDialog safely", () => {
    const receiptHtml = renderWithToast(
      <ReceiptDetailDialog
        open
        transaction={SAMPLE_TRANSACTIONS[0]!}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onConfirmPending={vi.fn()}
      />,
    );
    expect(receiptHtml).toContain("Detail Struk: Warung Pojok");
    expect(receiptHtml).toContain("Nasi Goreng Spesial");
    expect(receiptHtml).toContain("Rp28.000");
    expect(receiptHtml).toContain("Diskon");

    const formHtml = renderWithToast(
      <TransactionFormDialog
        open
        categories={SAMPLE_CATEGORIES}
        initialTransaction={SAMPLE_TRANSACTIONS[0]!}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(formHtml).toContain("Edit Transaksi");
    expect(formHtml).toContain('role="radiogroup"');
    expect(formHtml).toContain("Kopi Spesialti");

    const deleteHtml = renderWithToast(
      <DeleteConfirmDialog
        open
        transaction={SAMPLE_TRANSACTIONS[0]!}
        onClose={vi.fn()}
        onDeleted={vi.fn()}
      />,
    );
    expect(deleteHtml).toContain("Hapus Transaksi?");
    expect(deleteHtml).toContain("Ya, Hapus");
  });
});
