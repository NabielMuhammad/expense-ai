"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  MoreHorizontal,
  Pencil,
  ReceiptText,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  CategoryDto,
  PaginatedTransactionsDto,
  TransactionDto,
} from "@/application/dashboard/dashboard-types";
import type { TransactionSource } from "@/generated/prisma/enums";
import { formatIdr } from "@/domain/money/idr";
import {
  formatWibShortDate,
  getWibDateParts,
  getWibMonthDateRange,
  isValidMonthKey,
  shiftMonthKey,
  shiftWibIsoDate,
} from "@/domain/time/wib";
import { apiJson } from "@/lib/api-client";
import { TRANSACTION_MUTATION_EVENT } from "@/components/layout/app-shell";
import { DeleteConfirmDialog } from "@/components/transactions/delete-confirm-dialog";
import { ReceiptDetailDialog } from "@/components/transactions/receipt-detail-dialog";
import { TransactionFormDialog } from "@/components/transactions/transaction-form-dialog";
import { CategoryChip } from "@/components/ui/category-chip";
import { PwaStatusBanners } from "@/components/ui/pwa-banners";
import {
  NonConfirmedStatusBadge,
  SourceBadge,
} from "@/components/ui/source-badge";
import {
  DashboardSkeleton,
  EmptyExpenseState,
  ErrorRetryCard,
} from "@/components/ui/states";
import { useToast } from "@/components/ui/toast-provider";

type DatePreset = "THIS_MONTH" | "TODAY" | "LAST_7_DAYS" | "LAST_MONTH" | "CUSTOM";
type StatusFilterValue = "ALL_ACTIVE" | "CONFIRMED" | "PENDING" | "EXPIRED";

interface TransactionsViewProps {
  readonly initialData: PaginatedTransactionsDto;
  readonly initialCategories: readonly CategoryDto[];
  readonly initialMonthKey: string;
  readonly todayIso: string;
  readonly initialStatus?: StatusFilterValue;
}

function getDateRangeForPreset(
  preset: DatePreset,
  activeMonth: string,
  todayIso: string,
  customStart: string,
  customEnd: string,
): { startDate: string; endDate: string } {
  if (preset === "TODAY") {
    return { startDate: todayIso, endDate: todayIso };
  }
  if (preset === "LAST_7_DAYS") {
    return {
      startDate: shiftWibIsoDate(todayIso, -6),
      endDate: todayIso,
    };
  }
  if (preset === "LAST_MONTH") {
    const prev = shiftMonthKey(activeMonth, -1);
    const { startIso, endIso } = getWibMonthDateRange(prev);
    return { startDate: startIso, endDate: endIso };
  }
  if (preset === "CUSTOM") {
    return { startDate: customStart, endDate: customEnd };
  }
  const { startIso, endIso } = getWibMonthDateRange(activeMonth);
  return { startDate: startIso, endDate: endIso };
}

function formatMobileDateGroupTitle(isoDate: string, todayIso: string): string {
  const yesterdayIso = shiftWibIsoDate(todayIso, -1);
  if (isoDate === todayIso) {
    return `Hari ini · ${formatWibShortDate(isoDate)}`;
  }
  if (isoDate === yesterdayIso) {
    return `Kemarin · ${formatWibShortDate(isoDate)}`;
  }
  return formatWibShortDate(isoDate);
}

export function TransactionsView({
  initialData,
  initialCategories,
  initialMonthKey,
  todayIso,
  initialStatus = "ALL_ACTIVE",
}: TransactionsViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const monthParam = searchParams.get("month");
  const activeMonth = isValidMonthKey(monthParam) ? monthParam : initialMonthKey;

  const initialRange = useMemo(
    () => getWibMonthDateRange(initialMonthKey),
    [initialMonthKey],
  );

  const [data, setData] = useState<PaginatedTransactionsDto>(initialData);
  const [categories, setCategories] =
    useState<readonly CategoryDto[]>(initialCategories);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineCached, setOfflineCached] = useState(false);

  // Filter states
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [datePreset, setDatePreset] = useState<DatePreset>("THIS_MONTH");
  const [customStartDate, setCustomStartDate] = useState(initialRange.startIso);
  const [customEndDate, setCustomEndDate] = useState(initialRange.endIso);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [categoryPanelOpen, setCategoryPanelOpen] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<"ALL" | TransactionSource>("ALL");
  const [statusFilter, setStatusFilter] =
    useState<StatusFilterValue>(initialStatus);
  const [page, setPage] = useState(initialData.page);

  // Row menu & dialogs
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<TransactionDto | null>(null);
  const [editingTx, setEditingTx] = useState<TransactionDto | null>(null);
  const [deletingTx, setDeletingTx] = useState<TransactionDto | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (!openMenuId) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenuId(null);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenuId]);

  const fetchTransactions = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setErrorMsg(null);

      const { startDate, endDate } = getDateRangeForPreset(
        datePreset,
        activeMonth,
        todayIso,
        customStartDate,
        customEndDate,
      );

      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "20");
      params.set("status", statusFilter);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (sourceFilter !== "ALL") params.set("source", sourceFilter);
      if (selectedCategoryIds.length > 0) {
        params.set("categoryIds", selectedCategoryIds.join(","));
      }

      const res = await apiJson<PaginatedTransactionsDto>(
        `/api/transactions?${params.toString()}`,
      );
      setLoading(false);

      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? "Gagal memuat daftar transaksi.");
        return;
      }

      setData(res.data);
      setOfflineCached(res.offlineCached);
    },
    [
      activeMonth,
      customEndDate,
      customStartDate,
      datePreset,
      debouncedSearch,
      page,
      router,
      selectedCategoryIds,
      sourceFilter,
      statusFilter,
      todayIso,
    ],
  );

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    const id = requestAnimationFrame(() => {
      void fetchTransactions();
    });
    return () => cancelAnimationFrame(id);
  }, [fetchTransactions]);

  useEffect(() => {
    const onMutation = () => {
      void fetchTransactions(true);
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
  }, [fetchTransactions]);

  const toggleCategory = (catId: string) => {
    setPage(1);
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  };

  const resetFilters = () => {
    const monthRange = getWibMonthDateRange(activeMonth);
    setSearchInput("");
    setDebouncedSearch("");
    setDatePreset("THIS_MONTH");
    setCustomStartDate(monthRange.startIso);
    setCustomEndDate(monthRange.endIso);
    setSelectedCategoryIds([]);
    setSourceFilter("ALL");
    setStatusFilter("ALL_ACTIVE");
    setPage(1);
  };

  const hasCustomFilters =
    searchInput.trim().length > 0 ||
    datePreset !== "THIS_MONTH" ||
    selectedCategoryIds.length > 0 ||
    sourceFilter !== "ALL" ||
    statusFilter !== "ALL_ACTIVE";

  const handleConfirmPending = async (tx: TransactionDto) => {
    const res = await apiJson<{ transaction: TransactionDto }>(
      `/api/transactions/${tx.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ confirm: true }),
      },
    );
    if (!res.ok) {
      showToast({
        title: "Gagal menyimpan struk",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }
    showToast({
      title: "Struk dikonfirmasi",
      description: `${tx.merchant ?? tx.description} — ${formatIdr(tx.amount)}`,
      variant: "success",
    });
    setSelectedTx(null);
    window.dispatchEvent(new CustomEvent(TRANSACTION_MUTATION_EVENT));
    void fetchTransactions(true);
  };

  // Group items by date for mobile layout
  const mobileGroups = useMemo(() => {
    const groups = new Map<
      string,
      { isoDate: string; confirmedTotal: number; items: TransactionDto[] }
    >();
    for (const tx of data.items) {
      const existing = groups.get(tx.transactionDate);
      const confirmedAdd = tx.status === "CONFIRMED" ? tx.amount : 0;
      if (existing) {
        existing.items.push(tx);
        existing.confirmedTotal += confirmedAdd;
      } else {
        groups.set(tx.transactionDate, {
          isoDate: tx.transactionDate,
          confirmedTotal: confirmedAdd,
          items: [tx],
        });
      }
    }
    return Array.from(groups.values());
  }, [data.items]);

  const totalPages = Math.max(1, Math.ceil(data.totalCount / data.pageSize));
  const startItemIndex =
    data.totalCount === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const endItemIndex = Math.min(data.totalCount, data.page * data.pageSize);

  const selectedCategoryObjects = categories.filter((c) =>
    selectedCategoryIds.includes(c.id),
  );

  return (
    <div className="space-y-4">
      <PwaStatusBanners offlineCached={offlineCached} />

      {/* Filter Toolbar */}
      <section aria-label="Filter transaksi" className="ea-card space-y-3.5 p-4">
        <div className="grid gap-3 md:grid-cols-12">
          {/* Search Input */}
          <div className="md:col-span-5">
            <label htmlFor="tx-search" className="visually-hidden">
              Cari deskripsi atau merchant
            </label>
            <div
              className="flex min-h-11 items-center rounded-[10px] border px-3"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
              }}
            >
              <Search
                className="h-4 w-4 shrink-0"
                style={{ color: "var(--text-secondary)" }}
                aria-hidden="true"
              />
              <input
                id="tx-search"
                type="search"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={searchInput}
                onChange={(e) => {
                  setPage(1);
                  setSearchInput(e.target.value);
                }}
                placeholder="Cari deskripsi atau merchant..."
                className="w-full border-0 bg-transparent ps-2 text-sm focus:outline-none"
                style={{ color: "var(--text)" }}
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setSearchInput("");
                  }}
                  aria-label="Hapus kata pencarian"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Date Range Presets */}
          <div className="flex flex-wrap items-center gap-1.5 md:col-span-7">
            {(
              [
                ["THIS_MONTH", "Bulan ini"],
                ["TODAY", "Hari ini"],
                ["LAST_7_DAYS", "7 hari"],
                ["LAST_MONTH", "Bulan lalu"],
                ["CUSTOM", "Kustom"],
              ] as const
            ).map(([presetKey, label]) => {
              const active = datePreset === presetKey;
              return (
                <button
                  key={presetKey}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (presetKey === "CUSTOM" && datePreset !== "CUSTOM") {
                      const monthRange = getWibMonthDateRange(activeMonth);
                      setCustomStartDate(monthRange.startIso);
                      setCustomEndDate(monthRange.endIso);
                    }
                    setPage(1);
                    setDatePreset(presetKey);
                  }}
                  className="min-h-11 rounded-[10px] border px-3 text-xs font-semibold transition-colors"
                  style={{
                    borderColor: active ? "var(--brand)" : "var(--border)",
                    backgroundColor: active ? "var(--brand-tint)" : "var(--bg)",
                    color: active ? "var(--text)" : "var(--text-secondary)",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Date Picker Row */}
        {datePreset === "CUSTOM" && (
          <div className="grid gap-3 border-t pt-3 sm:grid-cols-2 md:max-w-lg" style={{ borderColor: "var(--border)" }}>
            <div>
              <label
                htmlFor="filter-start-date"
                className="mb-1 block text-xs font-semibold"
                style={{ color: "var(--text-secondary)" }}
              >
                Dari tanggal
              </label>
              <input
                id="filter-start-date"
                type="date"
                value={customStartDate}
                max={customEndDate || undefined}
                onChange={(e) => {
                  setPage(1);
                  setCustomStartDate(e.target.value);
                }}
                className="ea-input w-full px-3 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="filter-end-date"
                className="mb-1 block text-xs font-semibold"
                style={{ color: "var(--text-secondary)" }}
              >
                Sampai tanggal
              </label>
              <input
                id="filter-end-date"
                type="date"
                value={customEndDate}
                min={customStartDate || undefined}
                onChange={(e) => {
                  setPage(1);
                  setCustomEndDate(e.target.value);
                }}
                className="ea-input w-full px-3 text-sm"
              />
            </div>
          </div>
        )}

        {/* Source Segmented + Category Picker Toggle + Status */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented source */}
            <div
              role="group"
              aria-label="Filter sumber transaksi"
              className="inline-flex flex-wrap rounded-[10px] border p-0.5"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg)",
              }}
            >
              {(
                [
                  ["ALL", "Semua"],
                  ["TELEGRAM_TEXT", "Telegram"],
                  ["TELEGRAM_RECEIPT", "Struk"],
                  ["WEB_DASHBOARD", "Web"],
                ] as const
              ).map(([val, label]) => {
                const active = sourceFilter === val;
                return (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setPage(1);
                      setSourceFilter(val);
                    }}
                    className="min-h-10 rounded-lg px-3 text-xs font-semibold transition-colors"
                    style={{
                      backgroundColor: active ? "var(--brand)" : "transparent",
                      color: active ? "var(--brand-on-fill)" : "var(--text-secondary)",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-expanded={categoryPanelOpen}
              aria-controls="category-filter-panel"
              onClick={() => setCategoryPanelOpen((v) => !v)}
              className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border px-3 text-xs font-semibold"
              style={{
                borderColor:
                  selectedCategoryIds.length > 0 ? "var(--brand)" : "var(--border)",
                backgroundColor:
                  selectedCategoryIds.length > 0 ? "var(--brand-tint)" : "var(--bg)",
                color: "var(--text)",
              }}
            >
              <Filter className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Kategori
                {selectedCategoryIds.length > 0
                  ? ` (${selectedCategoryIds.length})`
                  : ""}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="tx-status-filter" className="visually-hidden">
              Filter status transaksi
            </label>
            <select
              id="tx-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value as StatusFilterValue);
              }}
              className="ea-input px-3 text-xs font-semibold"
            >
              <option value="ALL_ACTIVE">Semua Aktif</option>
              <option value="CONFIRMED">Terkonfirmasi</option>
              <option value="PENDING">Pending Struk</option>
              <option value="EXPIRED">Kedaluwarsa</option>
            </select>

            {hasCustomFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="ea-btn-secondary inline-flex min-h-11 items-center gap-1.5 px-3 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Category Multi-Select Chips Panel */}
        {categoryPanelOpen && (
          <div
            id="category-filter-panel"
            className="flex flex-wrap gap-2 border-t pt-3"
            style={{ borderColor: "var(--border)" }}
          >
            {categories.map((cat) => {
              const selected = selectedCategoryIds.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleCategory(cat.id)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                  style={{
                    borderColor: selected ? "var(--brand)" : "var(--border)",
                    backgroundColor: selected ? "var(--brand-tint)" : "var(--bg)",
                    color: "var(--text)",
                    fontWeight: selected ? 700 : 500,
                  }}
                >
                  <span aria-hidden="true">{cat.icon}</span>
                  <span>{cat.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Filter Chips */}
        {selectedCategoryObjects.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span style={{ color: "var(--text-secondary)" }}>Filter aktif:</span>
            {selectedCategoryObjects.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => toggleCategory(cat.id)}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium"
                style={{
                  borderColor: "var(--brand)",
                  backgroundColor: "var(--brand-tint)",
                }}
              >
                <span aria-hidden="true">{cat.icon}</span>
                <span>{cat.name}</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Main Results */}
      {loading ? (
        <DashboardSkeleton rows={5} />
      ) : errorMsg ? (
        <ErrorRetryCard
          message={errorMsg}
          onRetry={() => {
            void fetchTransactions();
          }}
        />
      ) : data.items.length === 0 ? (
        hasCustomFilters ? (
          <div className="ea-card flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <p className="text-base font-bold">
              Tidak ada transaksi yang cocok dengan filter
            </p>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              Coba ubah rentang tanggal, kata pencarian, atau kategori yang dipilih.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="ea-btn-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset Semua Filter</span>
            </button>
          </div>
        ) : (
          <EmptyExpenseState
            title="Belum ada transaksi di periode ini"
            description="Kirim pengeluaran pertamamu lewat Telegram atau tambahkan transaksi baru secara manual."
            onAddManual={() => setCreateOpen(true)}
          />
        )
      ) : (
        <>
          {/* Desktop Semantic Sticky Table */}
          <div className="ea-card hidden overflow-hidden md:block">
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="transactions-table-caption"
              className="ea-table-region"
            >
              <table className="w-full text-sm">
                <caption id="transactions-table-caption" className="visually-hidden">
                  Daftar transaksi pengeluaran periode terpilih
                </caption>
                <thead>
                  <tr
                    className="border-b text-xs font-semibold uppercase tracking-wide"
                    style={{
                      borderColor: "var(--border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <th scope="col" className="px-4 py-3 text-start">
                      Tanggal
                    </th>
                    <th scope="col" className="px-4 py-3 text-start">
                      Deskripsi
                    </th>
                    <th scope="col" className="px-4 py-3 text-start">
                      Kategori
                    </th>
                    <th scope="col" className="px-4 py-3 text-start">
                      Sumber
                    </th>
                    <th scope="col" className="px-4 py-3 text-end">
                      Nominal
                    </th>
                    <th scope="col" className="px-4 py-3 text-end">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((tx) => {
                    const hasReceiptAction =
                      tx.hasReceipt ||
                      tx.source === "TELEGRAM_RECEIPT" ||
                      (tx.rawItems?.items.length ?? 0) > 0;
                    const menuOpen = openMenuId === tx.id;

                    return (
                      <tr
                        key={tx.id}
                        className="border-b last:border-b-0 hover:bg-[var(--bg)]"
                        style={{ borderColor: "var(--border)" }}
                      >
                        <td
                          className="whitespace-nowrap px-4 py-3 text-xs font-medium"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {formatWibShortDate(tx.transactionDate)}
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{tx.description}</span>
                            {hasReceiptAction && (
                              <button
                                type="button"
                                onClick={() => setSelectedTx(tx)}
                                aria-label={`Lihat rincian struk ${tx.merchant ?? tx.description}`}
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold hover:opacity-90"
                                style={{
                                  borderColor: "var(--border)",
                                  backgroundColor: "var(--bg)",
                                  color: "var(--brand-text)",
                                }}
                              >
                                <span aria-hidden="true">🧾</span>
                                <span>Struk</span>
                              </button>
                            )}
                            <NonConfirmedStatusBadge status={tx.status} />
                          </div>
                          {tx.merchant && (
                            <p
                              className="mt-0.5 text-xs"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {tx.merchant}
                            </p>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <CategoryChip
                            icon={tx.category.icon}
                            name={tx.category.name}
                            colorToken={tx.category.colorToken}
                          />
                        </td>

                        <td className="px-4 py-3">
                          <SourceBadge source={tx.source} />
                        </td>

                        <td className="tabular-money whitespace-nowrap px-4 py-3 text-end font-bold">
                          {formatIdr(tx.amount)}
                        </td>

                        <td className="px-4 py-3 text-end">
                          <div
                            ref={menuOpen ? menuContainerRef : undefined}
                            className="relative inline-block text-start"
                          >
                            <button
                              type="button"
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              aria-label={`Menu aksi untuk ${tx.description}`}
                              onClick={() =>
                                setOpenMenuId((prev) =>
                                  prev === tx.id ? null : tx.id,
                                )
                              }
                              className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border hover:bg-[var(--bg)]"
                              style={{
                                borderColor: "var(--border)",
                                color: "var(--text)",
                              }}
                            >
                              <MoreHorizontal
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            </button>

                            {menuOpen && (
                              <div
                                role="menu"
                                aria-label={`Aksi untuk ${tx.description}`}
                                className="ea-card absolute end-0 z-20 mt-1.5 w-44 p-1.5 shadow-lg"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setSelectedTx(tx);
                                  }}
                                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-start text-xs font-semibold hover:bg-[var(--bg)]"
                                >
                                  <ReceiptText
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Lihat Detail</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setEditingTx(tx);
                                  }}
                                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-start text-xs font-semibold hover:bg-[var(--bg)]"
                                >
                                  <Pencil
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setDeletingTx(tx);
                                  }}
                                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-start text-xs font-semibold hover:bg-[var(--status-danger-tint)]"
                                  style={{ color: "var(--status-danger-text)" }}
                                >
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Hapus</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Date-Grouped Card List */}
          <div className="space-y-4 md:hidden">
            {mobileGroups.map((group) => (
              <section
                key={group.isoDate}
                aria-label={formatMobileDateGroupTitle(group.isoDate, todayIso)}
                className="ea-isolated-region space-y-2"
              >
                <div className="flex items-center justify-between px-1 text-xs font-semibold">
                  <h2 style={{ color: "var(--text-secondary)" }}>
                    {formatMobileDateGroupTitle(group.isoDate, todayIso)}
                  </h2>
                  <span className="tabular-money">
                    {formatIdr(group.confirmedTotal)}
                  </span>
                </div>
                <div className="ea-card divide-y" style={{ borderColor: "var(--border)" }}>
                  {group.items.map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setSelectedTx(tx)}
                      className="flex min-h-16 w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-[var(--bg)]"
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
                            {tx.merchant && (
                              <span
                                className="truncate"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                {tx.merchant}
                              </span>
                            )}
                            <SourceBadge source={tx.source} />
                            <NonConfirmedStatusBadge status={tx.status} />
                          </div>
                        </div>
                      </div>
                      <span className="tabular-money shrink-0 text-sm font-bold">
                        {formatIdr(tx.amount)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>

          {/* Pagination */}
          <nav
            aria-label="Navigasi halaman transaksi"
            className="ea-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
          >
            <p className="font-medium" style={{ color: "var(--text-secondary)" }}>
              Menampilkan{" "}
              <strong style={{ color: "var(--text)" }}>
                {startItemIndex}–{endItemIndex}
              </strong>{" "}
              dari <strong style={{ color: "var(--text)" }}>{data.totalCount}</strong>{" "}
              transaksi
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="ea-btn-secondary inline-flex min-h-11 items-center gap-1 px-3 text-xs disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Sebelumnya</span>
              </button>
              <span className="px-2 font-semibold">
                {data.page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={data.page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="ea-btn-secondary inline-flex min-h-11 items-center gap-1 px-3 text-xs disabled:opacity-40"
              >
                <span>Berikutnya</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </nav>
        </>
      )}

      {/* Dialogs */}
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
        onConfirmPending={handleConfirmPending}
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
          void fetchTransactions(true);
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
          void fetchTransactions(true);
        }}
      />
    </div>
  );
}

export { getWibDateParts };
