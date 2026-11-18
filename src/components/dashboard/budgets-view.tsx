"use client";

import type { CSSProperties } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Pencil, Plus, Trash2, Wallet } from "lucide-react";
import type {
  BudgetItemDto,
  CategoryDto,
} from "@/application/dashboard/dashboard-types";
import { formatIdr } from "@/domain/money/idr";
import { isValidMonthKey } from "@/domain/time/wib";
import { apiJson } from "@/lib/api-client";
import { TRANSACTION_MUTATION_EVENT } from "@/components/layout/app-shell";
import { BudgetProgressBar } from "@/components/ui/budget-progress-bar";
import { IdrAmountInput } from "@/components/ui/idr-amount-input";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { PwaStatusBanners } from "@/components/ui/pwa-banners";
import { DashboardSkeleton, ErrorRetryCard } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast-provider";

export interface BudgetsPagePayload {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly globalBudget: BudgetItemDto | null;
  readonly categoryBudgets: readonly BudgetItemDto[];
  readonly categories: readonly CategoryDto[];
}

interface BudgetsViewProps {
  readonly initialData: BudgetsPagePayload;
  readonly initialMonthKey: string;
}

function sliderProgressStyle(value: number): CSSProperties {
  const clamped = Math.max(10, Math.min(100, value));
  const pct = ((clamped - 10) / 90) * 100;
  return {
    "--slider-progress": `${pct}%`,
  } as CSSProperties;
}

export function BudgetsView({
  initialData,
  initialMonthKey,
}: BudgetsViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const monthParam = searchParams.get("month");
  const activeMonth = isValidMonthKey(monthParam) ? monthParam : initialMonthKey;

  const [data, setData] = useState<BudgetsPagePayload>(initialData);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineCached, setOfflineCached] = useState(false);

  // Global budget form state
  const [globalAmount, setGlobalAmount] = useState(
    initialData.globalBudget?.amount ?? 0,
  );
  const [globalThreshold, setGlobalThreshold] = useState(
    initialData.globalBudget?.alertThresholdPct ?? 80,
  );
  const [savingGlobal, setSavingGlobal] = useState(false);

  // Inline edit state for a category budget
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState(0);
  const [editThreshold, setEditThreshold] = useState(80);
  const [savingInline, setSavingInline] = useState(false);

  // Add category budget modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newCategoryId, setNewCategoryId] = useState("");
  const [newCategoryAmount, setNewCategoryAmount] = useState(0);
  const [newCategoryThreshold, setNewCategoryThreshold] = useState(80);
  const [savingNewCategory, setSavingNewCategory] = useState(false);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const syncGlobalFields = (payload: BudgetsPagePayload) => {
    setGlobalAmount(payload.globalBudget?.amount ?? 0);
    setGlobalThreshold(payload.globalBudget?.alertThresholdPct ?? 80);
  };

  const fetchBudgets = useCallback(
    async (monthKey: string, silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setErrorMsg(null);
      const res = await apiJson<BudgetsPagePayload>(
        `/api/budgets?month=${encodeURIComponent(monthKey)}`,
      );
      setLoading(false);

      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? "Gagal memuat data anggaran.");
        return;
      }

      setData(res.data);
      syncGlobalFields(res.data);
      setOfflineCached(res.offlineCached);
    },
    [router],
  );

  useEffect(() => {
    const onMutation = () => {
      void fetchBudgets(activeMonth, true);
    };
    window.addEventListener(TRANSACTION_MUTATION_EVENT, onMutation);
    window.addEventListener("ea-categories-changed", onMutation);
    return () => {
      window.removeEventListener(TRANSACTION_MUTATION_EVENT, onMutation);
      window.removeEventListener("ea-categories-changed", onMutation);
    };
  }, [activeMonth, fetchBudgets]);

  const unbudgetedCategories = useMemo(() => {
    const budgetedIds = new Set(
      data.categoryBudgets.map((b) => b.categoryId).filter(Boolean),
    );
    return data.categories.filter((c) => !budgetedIds.has(c.id));
  }, [data.categories, data.categoryBudgets]);

  const handleSaveGlobalBudget = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();
    if (globalAmount <= 0) {
      showToast({
        title: "Nominal belum valid",
        description: "Masukkan batas budget global lebih besar dari Rp0.",
        variant: "error",
      });
      return;
    }

    setSavingGlobal(true);
    const res = await apiJson<BudgetsPagePayload>("/api/budgets", {
      method: "PUT",
      body: JSON.stringify({
        categoryId: null,
        monthKey: null,
        amount: globalAmount,
        alertThresholdPct: globalThreshold,
      }),
    });
    setSavingGlobal(false);

    if (!res.ok || !res.data) {
      showToast({
        title: "Gagal menyimpan budget global",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setData(res.data);
    syncGlobalFields(res.data);
    showToast({
      title: "Budget global disimpan",
      description: `${formatIdr(globalAmount)} · peringatan pada ${globalThreshold}%`,
      variant: "success",
    });
  };

  const openAddCategoryModal = () => {
    const firstAvailable =
      unbudgetedCategories[0]?.id ?? data.categories[0]?.id ?? "";
    setNewCategoryId(firstAvailable);
    setNewCategoryAmount(0);
    setNewCategoryThreshold(80);
    setAddModalOpen(true);
  };

  const handleCreateCategoryBudget = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();
    if (!newCategoryId) {
      showToast({
        title: "Pilih kategori dulu",
        variant: "error",
      });
      return;
    }
    if (newCategoryAmount <= 0) {
      showToast({
        title: "Nominal harus lebih besar dari Rp0",
        variant: "error",
      });
      return;
    }

    setSavingNewCategory(true);
    const res = await apiJson<BudgetsPagePayload>("/api/budgets", {
      method: "PUT",
      body: JSON.stringify({
        categoryId: newCategoryId,
        monthKey: null,
        amount: newCategoryAmount,
        alertThresholdPct: newCategoryThreshold,
      }),
    });
    setSavingNewCategory(false);

    if (!res.ok || !res.data) {
      showToast({
        title: "Gagal menyimpan budget kategori",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setData(res.data);
    setAddModalOpen(false);
    showToast({
      title: "Budget kategori disimpan",
      description: `Batas ${formatIdr(newCategoryAmount)} aktif untuk semua bulan.`,
      variant: "success",
    });
  };

  const startInlineEdit = (item: BudgetItemDto) => {
    setEditingId(item.id);
    setEditAmount(item.amount);
    setEditThreshold(item.alertThresholdPct);
  };

  const handleSaveInlineEdit = async (
    e: React.FormEvent<HTMLFormElement>,
    item: BudgetItemDto,
  ) => {
    e.preventDefault();
    if (editAmount <= 0) {
      showToast({
        title: "Nominal harus lebih besar dari Rp0",
        variant: "error",
      });
      return;
    }

    setSavingInline(true);
    const res = await apiJson<BudgetsPagePayload>("/api/budgets", {
      method: "PUT",
      body: JSON.stringify({
        categoryId: item.categoryId,
        monthKey: item.monthKey,
        amount: editAmount,
        alertThresholdPct: editThreshold,
      }),
    });
    setSavingInline(false);

    if (!res.ok || !res.data) {
      showToast({
        title: "Gagal memperbarui budget",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setData(res.data);
    setEditingId(null);
    showToast({
      title: `Budget ${item.categoryName ?? "Kategori"} diperbarui`,
      description: `${formatIdr(editAmount)} · peringatan ${editThreshold}%`,
      variant: "success",
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await apiJson<{ ok: boolean }>(
      `/api/budgets?id=${encodeURIComponent(deleteTarget.id)}`,
      { method: "DELETE" },
    );
    setDeleting(false);

    if (!res.ok) {
      showToast({
        title: "Gagal menghapus budget",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    const removedLabel = deleteTarget.label;
    setDeleteTarget(null);
    showToast({
      title: `${removedLabel} dihapus`,
      variant: "info",
    });
    void fetchBudgets(activeMonth, true);
  };

  if (loading) {
    return <DashboardSkeleton rows={4} />;
  }

  if (errorMsg) {
    return (
      <ErrorRetryCard
        message={errorMsg}
        onRetry={() => {
          void fetchBudgets(activeMonth);
        }}
      />
    );
  }

  const globalItem = data.globalBudget;

  return (
    <div className="space-y-6">
      <PwaStatusBanners offlineCached={offlineCached} />

      {/* Global Monthly Budget Card */}
      <section aria-labelledby="global-budget-heading" className="ea-card p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--brand-tint)",
                color: "var(--brand-text)",
              }}
            >
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h2 id="global-budget-heading" className="text-base font-bold">
                Budget Bulanan Global ({data.monthLabel})
              </h2>
              <p
                className="text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                Batas keseluruhan pengeluaran bulanan semua kategori.
              </p>
            </div>
          </div>

          {globalItem && (
            <button
              type="button"
              onClick={() =>
                setDeleteTarget({
                  id: globalItem.id,
                  label: "Budget Bulanan Global",
                })
              }
              aria-label="Hapus budget bulanan global"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border px-3 text-xs font-semibold hover:bg-[var(--status-danger-tint)]"
              style={{
                borderColor: "var(--border)",
                color: "var(--status-danger-text)",
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hapus</span>
            </button>
          )}
        </div>

        {globalItem && (
          <div
            className="mb-5 rounded-2xl border p-4"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg)",
            }}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="tabular-money font-semibold">
                {formatIdr(globalItem.spent)} / {formatIdr(globalItem.amount)}
              </span>
              <span
                className="tabular-money text-xs font-bold"
                style={{
                  color:
                    globalItem.overage > 0
                      ? "var(--status-danger-text)"
                      : "var(--text-secondary)",
                }}
              >
                {globalItem.overage > 0
                  ? `Melebihi ${formatIdr(globalItem.overage)}`
                  : `Sisa ${formatIdr(globalItem.remaining)}`}
              </span>
            </div>
            <BudgetProgressBar
              status={globalItem.status}
              ariaLabel={`Budget global: ${globalItem.percentage}%, status ${globalItem.status.label}`}
            />
          </div>
        )}

        <form onSubmit={handleSaveGlobalBudget} className="space-y-4">
          <div className="grid gap-5 md:grid-cols-12 md:items-end">
            <div className="md:col-span-6">
              <label
                htmlFor="global-budget-amount"
                className="mb-1.5 block text-sm font-semibold"
              >
                Nominal batas bulanan
              </label>
              <IdrAmountInput
                id="global-budget-amount"
                value={globalAmount}
                onChange={setGlobalAmount}
                placeholder="4.000.000"
                large
              />
            </div>

            <div className="md:col-span-6">
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <label htmlFor="global-threshold-slider" className="font-semibold">
                  Ambang peringatan bot
                </label>
                <span
                  className="tabular-money rounded-full px-2.5 py-0.5 text-xs font-bold"
                  style={{
                    backgroundColor: "var(--brand-tint)",
                    color: "var(--brand-text)",
                  }}
                >
                  {globalThreshold}%
                </span>
              </div>
              <input
                id="global-threshold-slider"
                type="range"
                min={10}
                max={100}
                step={5}
                value={globalThreshold}
                aria-valuetext={`${globalThreshold} persen dari budget bulanan`}
                style={sliderProgressStyle(globalThreshold)}
                onChange={(e) => setGlobalThreshold(Number(e.target.value))}
                className="ea-slider"
              />
              <div
                className="flex justify-between text-[11px]"
                style={{ color: "var(--text-secondary)" }}
              >
                <span>10%</span>
                <span>Default 80%</span>
                <span>100%</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingGlobal}
              className="ea-btn-primary min-h-11 px-5 text-sm disabled:opacity-60"
            >
              {savingGlobal ? "Menyimpan..." : "Simpan Budget Global"}
            </button>
          </div>
        </form>
      </section>

      {/* Category Budgets Section */}
      <section aria-labelledby="category-budgets-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="category-budgets-heading" className="text-lg font-bold">
              Budget per Kategori ({data.categoryBudgets.length})
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Pantau batas per pos pengeluaran dengan indikator Aman, Hampir habis, atau Melebihi.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddCategoryModal}
            className="ea-btn-primary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Tambah budget kategori</span>
          </button>
        </div>

        {data.categoryBudgets.length === 0 ? (
          <div className="ea-card flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <p className="text-base font-bold">
              Belum ada budget per kategori
            </p>
            <p
              className="max-w-md text-sm"
              style={{ color: "var(--text-secondary)" }}
            >
              Tambahkan batas khusus untuk pos seperti Makanan &amp; Minuman atau Belanja agar peringatan otomatis lebih tepat sasaran.
            </p>
            <button
              type="button"
              onClick={openAddCategoryModal}
              className="ea-btn-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah budget kategori pertama</span>
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.categoryBudgets.map((item) => {
              const isEditing = editingId === item.id;
              const name = item.categoryName ?? "Kategori";
              return (
                <article key={item.id} className="ea-card space-y-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-lg"
                        style={{
                          borderColor: "var(--border)",
                          backgroundColor: "var(--bg)",
                        }}
                      >
                        {item.categoryIcon ?? "📦"}
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold">{name}</h3>
                        <p
                          className="tabular-money text-xs"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {formatIdr(item.spent)} / {formatIdr(item.amount)} ·
                          Peringatan {item.alertThresholdPct}%
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          isEditing ? setEditingId(null) : startInlineEdit(item)
                        }
                        aria-label={`Edit budget ${name}`}
                        aria-expanded={isEditing}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border hover:bg-[var(--bg)]"
                        style={{ borderColor: "var(--border)" }}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            id: item.id,
                            label: `Budget ${name}`,
                          })
                        }
                        aria-label={`Hapus budget ${name}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border hover:bg-[var(--status-danger-tint)]"
                        style={{
                          borderColor: "var(--border)",
                          color: "var(--status-danger-text)",
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <BudgetProgressBar
                    status={item.status}
                    ariaLabel={`Budget ${name}: ${item.percentage}%, status ${item.status.label}`}
                  />

                  <p
                    className="tabular-money text-xs font-semibold"
                    style={{
                      color:
                        item.overage > 0
                          ? "var(--status-danger-text)"
                          : "var(--text-secondary)",
                    }}
                  >
                    {item.overage > 0
                      ? `Melebihi ${formatIdr(item.overage)}`
                      : `Sisa ${formatIdr(item.remaining)}`}
                  </p>

                  {isEditing && (
                    <form
                      onSubmit={(e) => handleSaveInlineEdit(e, item)}
                      className="space-y-3 border-t pt-3"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <div>
                        <label
                          htmlFor={`edit-budget-${item.id}`}
                          className="mb-1 block text-xs font-semibold"
                        >
                          Nominal batas baru
                        </label>
                        <IdrAmountInput
                          id={`edit-budget-${item.id}`}
                          value={editAmount}
                          onChange={setEditAmount}
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <label
                            htmlFor={`edit-threshold-${item.id}`}
                            className="font-semibold"
                          >
                            Ambang peringatan
                          </label>
                          <span className="tabular-money font-bold">
                            {editThreshold}%
                          </span>
                        </div>
                        <input
                          id={`edit-threshold-${item.id}`}
                          type="range"
                          min={10}
                          max={100}
                          step={5}
                          value={editThreshold}
                          aria-valuetext={`${editThreshold} persen`}
                          style={sliderProgressStyle(editThreshold)}
                          onChange={(e) =>
                            setEditThreshold(Number(e.target.value))
                          }
                          className="ea-slider"
                        />
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="ea-btn-secondary min-h-10 px-3 text-xs"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={savingInline}
                          className="ea-btn-primary min-h-10 px-4 text-xs disabled:opacity-60"
                        >
                          {savingInline ? "Menyimpan..." : "Simpan"}
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Category Budget Dialog */}
      <ModalDialog
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Tambah Budget Kategori"
        subtitle="Pilih kategori dan tentukan batas anggaran bulanannya."
        mobileSheet
      >
        <form onSubmit={handleCreateCategoryBudget} className="space-y-4">
          <div>
            <label
              htmlFor="new-budget-category"
              className="mb-1.5 block text-sm font-semibold"
            >
              Kategori
            </label>
            <select
              id="new-budget-category"
              value={newCategoryId}
              onChange={(e) => setNewCategoryId(e.target.value)}
              className="ea-input w-full px-3.5 text-sm"
            >
              {data.categories.map((cat) => {
                const hasExisting = data.categoryBudgets.some(
                  (b) => b.categoryId === cat.id,
                );
                return (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon} {cat.name}
                    {hasExisting ? " (sudah ada — akan diperbarui)" : ""}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label
              htmlFor="new-budget-amount"
              className="mb-1.5 block text-sm font-semibold"
            >
              Nominal batas bulanan
            </label>
            <IdrAmountInput
              id="new-budget-amount"
              value={newCategoryAmount}
              onChange={setNewCategoryAmount}
              placeholder="900.000"
              large
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-sm">
              <label htmlFor="new-budget-threshold" className="font-semibold">
                Ambang peringatan
              </label>
              <span
                className="tabular-money font-bold"
                style={{ color: "var(--brand-text)" }}
              >
                {newCategoryThreshold}%
              </span>
            </div>
            <input
              id="new-budget-threshold"
              type="range"
              min={10}
              max={100}
              step={5}
              value={newCategoryThreshold}
              aria-valuetext={`${newCategoryThreshold} persen`}
              style={sliderProgressStyle(newCategoryThreshold)}
              onChange={(e) => setNewCategoryThreshold(Number(e.target.value))}
              className="ea-slider"
            />
          </div>

          <div
            className="flex justify-end gap-2.5 border-t pt-4"
            style={{ borderColor: "var(--border)" }}
          >
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="ea-btn-secondary min-h-11 px-4 text-sm"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingNewCategory}
              className="ea-btn-primary min-h-11 px-5 text-sm disabled:opacity-60"
            >
              {savingNewCategory ? "Menyimpan..." : "Simpan Budget"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Confirmation Dialog */}
      <ModalDialog
        key={deleteTarget?.id ?? "none"}
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Anggaran?"
        subtitle="Batas pengeluaran tidak akan lagi dipantau pada bulan aktif."
        mobileSheet={false}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm">
            Yakin ingin menghapus <strong>{deleteTarget?.label}</strong>?
          </p>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              autoFocus
              onClick={() => setDeleteTarget(null)}
              className="ea-btn-secondary min-h-11 px-4 text-sm"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="min-h-11 rounded-[10px] px-4 text-sm font-semibold disabled:opacity-60"
              style={{ backgroundColor: "#C42B3A", color: "#FBF8F1" }}
            >
              {deleting ? "Menghapus..." : "Ya, Hapus"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
