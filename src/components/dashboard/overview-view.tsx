"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ReceiptText,
  XCircle,
} from "lucide-react";
import type {
  CategoryDto,
  OverviewPayload,
  TransactionDto,
} from "@/application/dashboard/dashboard-types";
import { getCategoryVisualPalette } from "@/domain/categories/category-colors";
import { formatIdr } from "@/domain/money/idr";
import { formatWibShortDate, isValidMonthKey } from "@/domain/time/wib";
import { apiJson } from "@/lib/api-client";
import { TRANSACTION_MUTATION_EVENT } from "@/components/layout/app-shell";
import { ReceiptDetailDialog } from "@/components/transactions/receipt-detail-dialog";
import { TransactionFormDialog } from "@/components/transactions/transaction-form-dialog";
import { DeleteConfirmDialog } from "@/components/transactions/delete-confirm-dialog";
import { BudgetProgressBar } from "@/components/ui/budget-progress-bar";
import { CountUpMoney } from "@/components/ui/count-up-money";
import { PwaStatusBanners } from "@/components/ui/pwa-banners";
import { NonConfirmedStatusBadge, SourceBadge } from "@/components/ui/source-badge";
import {
  DashboardSkeleton,
  EmptyExpenseState,
  ErrorRetryCard,
} from "@/components/ui/states";
import { useToast } from "@/components/ui/toast-provider";

interface OverviewViewProps {
  readonly initialData: OverviewPayload;
  readonly initialCategories: readonly CategoryDto[];
  readonly initialMonthKey: string;
}

export function OverviewView({
  initialData,
  initialCategories,
  initialMonthKey,
}: OverviewViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const monthParam = searchParams.get("month");
  const activeMonth = isValidMonthKey(monthParam) ? monthParam : initialMonthKey;

  const [data, setData] = useState<OverviewPayload>(initialData);
  const [categories, setCategories] =
    useState<readonly CategoryDto[]>(initialCategories);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineCached, setOfflineCached] = useState(false);

  const [selectedTx, setSelectedTx] = useState<TransactionDto | null>(null);
  const [editingTx, setEditingTx] = useState<TransactionDto | null>(null);
  const [deletingTx, setDeletingTx] = useState<TransactionDto | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const fetchOverview = useCallback(
    async (monthKey: string, silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setErrorMsg(null);
      const res = await apiJson<OverviewPayload>(
        `/api/dashboard/overview?month=${encodeURIComponent(monthKey)}`,
      );
      setLoading(false);

      if (res.status === 401) {
        router.push("/login");
        return;
      }

      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? "Gagal memuat ringkasan pengeluaran.");
        return;
      }

      setData(res.data);
      setOfflineCached(res.offlineCached);
    },
    [router],
  );

  useEffect(() => {
    const onMutation = () => {
      void fetchOverview(activeMonth, true);
    };
    const onCategoriesChanged = async () => {
      const res = await apiJson<{ categories: CategoryDto[] }>("/api/categories");
      if (res.ok && res.data?.categories) {
        setCategories(res.data.categories);
      }
    };

    window.addEventListener(TRANSACTION_MUTATION_EVENT, onMutation);
    window.addEventListener("ea-categories-changed", onCategoriesChanged);
    return () => {
      window.removeEventListener(TRANSACTION_MUTATION_EVENT, onMutation);
      window.removeEventListener("ea-categories-changed", onCategoriesChanged);
    };
  }, [activeMonth, fetchOverview]);

  const handleConfirmPendingReceipt = async (tx: TransactionDto) => {
    const res = await apiJson<{ transaction: TransactionDto }>(
      `/api/transactions/${tx.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ confirm: true }),
      },
    );
    if (!res.ok) {
      showToast({
        title: "Gagal mengonfirmasi struk",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }
    showToast({
      title: "Struk disimpan",
      description: `${tx.merchant ?? tx.description} — ${formatIdr(tx.amount)} masuk ke laporan.`,
      variant: "success",
    });
    setSelectedTx(null);
    window.dispatchEvent(new CustomEvent(TRANSACTION_MUTATION_EVENT));
  };

  if (loading) {
    return <DashboardSkeleton rows={4} />;
  }

  if (errorMsg) {
    return (
      <ErrorRetryCard
        message={errorMsg}
        onRetry={() => {
          void fetchOverview(activeMonth);
        }}
      />
    );
  }

  const prevMonthShort = data.prevMonthLabel.split(" ")[0] ?? data.prevMonthLabel;
  const globalBudget = data.globalBudget;
  const isEmptyMonth =
    data.monthlyCount === 0 && data.recentTransactions.length === 0;

  return (
    <div className="space-y-5">
      <PwaStatusBanners offlineCached={offlineCached} />

      {/* Budget Alert Strips */}
      {data.budgetAlerts.length > 0 && (
        <section aria-label="Peringatan anggaran" className="space-y-2.5">
          {data.budgetAlerts.map((alert) => {
            const isExceeded = alert.status.level === "EXCEEDED";
            const Icon = isExceeded ? XCircle : AlertTriangle;
            const targetName = alert.categoryName
              ? `Budget ${alert.categoryName}`
              : "Budget Bulanan Global";

            return (
              <div
                key={alert.id}
                role="status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-medium"
                style={{
                  backgroundColor: isExceeded
                    ? "var(--status-danger-tint)"
                    : "var(--status-warning-tint)",
                  borderColor: isExceeded
                    ? "var(--status-danger)"
                    : "var(--status-warning)",
                  color: isExceeded
                    ? "var(--status-danger-text)"
                    : "var(--status-warning-text)",
                }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isExceeded
                      ? `${targetName} melewati 100% (${alert.percentage}% · ${formatIdr(alert.spent)} / ${formatIdr(alert.amount)})`
                      : `${targetName} terpakai ${alert.percentage}% (${formatIdr(alert.spent)} / ${formatIdr(alert.amount)})`}
                  </span>
                </div>
                <Link
                  href={`/budgets?month=${activeMonth}`}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-bold underline underline-offset-2"
                >
                  <span>Atur</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            );
          })}
        </section>
      )}

      {/* Pending Receipt Callout */}
      {data.pendingReceiptCount > 0 && (
        <div
          role="status"
          className="ea-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
        >
          <div className="flex items-center gap-2.5">
            <ReceiptText
              className="h-4 w-4 shrink-0"
              style={{ color: "var(--brand-text)" }}
              aria-hidden="true"
            />
            <span>
              Ada <strong>{data.pendingReceiptCount} struk pending</strong> yang
              belum dihitung di total pengeluaran.
            </span>
          </div>
          <Link
            href={`/transactions?status=PENDING&month=${activeMonth}`}
            className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold hover:underline"
            style={{ color: "var(--brand-text)" }}
          >
            <span>Tinjau struk</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Hero Card */}
      <section aria-labelledby="hero-monthly-heading" className="ea-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h2
              id="hero-monthly-heading"
              className="text-sm font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              Total pengeluaran bulan ini ({data.monthLabel})
            </h2>
            <p className="text-3xl font-bold tracking-tight sm:text-4xl">
              <CountUpMoney amount={data.monthlyTotal} />
            </p>
          </div>

          {data.momChangePct !== null ? (
            <span
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor:
                  data.momChangePct <= 0
                    ? "var(--status-safe-tint)"
                    : "var(--status-danger-tint)",
                color:
                  data.momChangePct <= 0
                    ? "var(--status-safe-text)"
                    : "var(--status-danger-text)",
              }}
            >
              {data.momChangePct <= 0 ? (
                <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="tabular-money">
                {data.momChangePct > 0 ? "+" : ""}
                {Math.abs(data.momChangePct).toFixed(1).replace(".", ",")}% vs{" "}
                {prevMonthShort}
              </span>
            </span>
          ) : (
            <span
              className="inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text-secondary)",
              }}
            >
              Belum ada pembanding {prevMonthShort}
            </span>
          )}
        </div>

        <div
          className="mt-5 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          {globalBudget ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span style={{ color: "var(--text-secondary)" }}>
                  Progres budget bulanan global
                </span>
                <span className="tabular-money font-semibold">
                  {formatIdr(globalBudget.spent)} dari{" "}
                  {formatIdr(globalBudget.amount)} · {globalBudget.percentage}%
                </span>
              </div>
              <BudgetProgressBar
                status={globalBudget.status}
                ariaLabel={`Progres budget bulanan global: ${globalBudget.percentage}% (${globalBudget.status.label})`}
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span style={{ color: "var(--text-secondary)" }}>
                Belum ada batas budget bulanan global.
              </span>
              <Link
                href={`/budgets?month=${activeMonth}`}
                className="inline-flex min-h-9 items-center gap-1 font-semibold hover:underline"
                style={{ color: "var(--brand-text)" }}
              >
                <span>Atur budget</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* 3 Stat Cards */}
      <section
        aria-label="Ringkasan statistik utama"
        className="grid gap-4 sm:grid-cols-3"
      >
        <div className="ea-card p-4 sm:p-5">
          <h2
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: "var(--text-secondary)" }}
          >
            Hari ini
          </h2>
          <p className="mt-2 text-2xl font-bold tracking-tight">
            <CountUpMoney amount={data.todayTotal} />
          </p>
          <p
            className="mt-1 text-xs"
            style={{ color: "var(--text-secondary)" }}
          >
            {data.todayCount} transaksi ({formatWibShortDate(data.todayIso)})
          </p>
        </div>

        <div className="ea-card p-4 sm:p-5">
          <h2
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: "var(--text-secondary)" }}
          >
            Sisa budget
          </h2>
          {globalBudget ? (
            <>
              <p
                className="tabular-money mt-2 text-2xl font-bold tracking-tight"
                style={{
                  color:
                    globalBudget.overage > 0
                      ? "var(--status-danger-text)"
                      : "var(--text)",
                }}
              >
                {globalBudget.overage > 0
                  ? `-${formatIdr(globalBudget.overage)}`
                  : formatIdr(globalBudget.remaining)}
              </p>
              <p
                className="mt-1 text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                {globalBudget.overage > 0
                  ? `Melebihi batas ${formatIdr(globalBudget.amount)}`
                  : `Dari batas ${formatIdr(globalBudget.amount)}`}
              </p>
            </>
          ) : (
            <>
              <p
                className="mt-2 text-xl font-bold tracking-tight"
                style={{ color: "var(--text-secondary)" }}
              >
                Belum diatur
              </p>
              <Link
                href={`/budgets?month=${activeMonth}`}
                className="mt-1 inline-flex text-xs font-semibold hover:underline"
                style={{ color: "var(--brand-text)" }}
              >
                Tetapkan target bulanan →
              </Link>
            </>
          )}
        </div>

        <div className="ea-card p-4 sm:p-5">
          <h2
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: "var(--text-secondary)" }}
          >
            Jumlah transaksi
          </h2>
          <p className="tabular-money mt-2 text-2xl font-bold tracking-tight">
            {data.monthlyCount}
          </p>
          <p
            className="mt-1 text-xs"
            style={{ color: "var(--text-secondary)" }}
          >
            Terkonfirmasi pada {data.monthLabel}
          </p>
        </div>
      </section>

      {isEmptyMonth ? (
        <EmptyExpenseState
          title={`Belum ada pengeluaran pada ${data.monthLabel}`}
          description="Kirim catatan lewat bot Telegram (@ExpenseAI_bot) atau tambah pengeluaran manual langsung dari sini."
          onAddManual={() => setCreateOpen(true)}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Top 3 Categories */}
          <section
            aria-labelledby="top-categories-heading"
            className="ea-card p-5 lg:col-span-5"
          >
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 id="top-categories-heading" className="text-base font-bold">
                3 Kategori Teratas
              </h2>
              <Link
                href={`/analytics?month=${activeMonth}`}
                className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold hover:underline"
                style={{ color: "var(--brand-text)" }}
              >
                <span>Analitik</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {data.topCategories.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Belum ada pengeluaran terkonfirmasi bulan ini.
              </p>
            ) : (
              <ul className="space-y-4">
                {data.topCategories.map((cat) => {
                  const palette = getCategoryVisualPalette(cat.colorToken);
                  const widthPct = Math.max(4, Math.min(100, cat.sharePct));
                  return (
                    <li key={cat.categoryId} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2 font-semibold">
                          <span aria-hidden="true">{cat.categoryIcon}</span>
                          <span className="truncate">{cat.categoryName}</span>
                        </span>
                        <span className="tabular-money shrink-0 font-bold">
                          {formatIdr(cat.totalSpent)}{" "}
                          <span
                            className="font-normal"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            ({cat.sharePct}%)
                          </span>
                        </span>
                      </div>
                      <div
                        className="h-2.5 w-full overflow-hidden rounded-full border"
                        style={{
                          backgroundColor: "var(--surface-muted)",
                          borderColor: "var(--border)",
                        }}
                      >
                        <div
                          className="h-full rounded-full transition-[width] duration-300 ease-out"
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: palette.chartColor,
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 5 Recent Transactions */}
          <section
            aria-labelledby="recent-transactions-heading"
            className="ea-card p-5 lg:col-span-7"
          >
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2
                id="recent-transactions-heading"
                className="text-base font-bold"
              >
                5 Transaksi Terakhir
              </h2>
              <Link
                href={`/transactions?month=${activeMonth}`}
                className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold hover:underline"
                style={{ color: "var(--brand-text)" }}
              >
                <span>Lihat semua</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {data.recentTransactions.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Belum ada transaksi terkonfirmasi.
              </p>
            ) : (
              <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
                {data.recentTransactions.map((tx) => (
                  <li key={tx.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedTx(tx)}
                      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-start transition-colors hover:bg-[var(--bg)]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-lg"
                          style={{
                            borderColor: "var(--border)",
                            backgroundColor: "var(--bg)",
                          }}
                        >
                          {tx.category.icon}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {tx.description}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                            <span style={{ color: "var(--text-secondary)" }}>
                              {formatWibShortDate(tx.transactionDate)}
                              {tx.merchant ? ` · ${tx.merchant}` : ""}
                            </span>
                            <SourceBadge source={tx.source} />
                            <NonConfirmedStatusBadge status={tx.status} />
                          </div>
                        </div>
                      </div>
                      <span className="tabular-money shrink-0 text-sm font-bold">
                        {formatIdr(tx.amount)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Detail / Edit / Delete / Create Modals */}
      <ReceiptDetailDialog
        key={selectedTx?.id ?? "none"}
        open={selectedTx !== null}
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
        onEdit={(tx) => {
          setSelectedTx(null);
          setEditingTx(tx);
        }}
        onDelete={(tx) => {
          setSelectedTx(null);
          setDeletingTx(tx);
        }}
        onConfirmPending={handleConfirmPendingReceipt}
      />

      <TransactionFormDialog
        open={createOpen || editingTx !== null}
        initialTransaction={editingTx}
        onClose={() => {
          setCreateOpen(false);
          setEditingTx(null);
        }}
        onSaved={() => {
          window.dispatchEvent(new CustomEvent(TRANSACTION_MUTATION_EVENT));
          void fetchOverview(activeMonth, true);
        }}
        categories={categories}
      />

      <DeleteConfirmDialog
        key={deletingTx?.id ?? "none"}
        open={deletingTx !== null}
        transaction={deletingTx}
        onClose={() => setDeletingTx(null)}
        onDeleted={() => {
          window.dispatchEvent(new CustomEvent(TRANSACTION_MUTATION_EVENT));
          void fetchOverview(activeMonth, true);
        }}
      />
    </div>
  );
}
