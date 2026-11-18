"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import type {
  CategoryDto,
  TransactionDto,
} from "@/application/dashboard/dashboard-types";
import { formatIdr } from "@/domain/money/idr";
import { getWibDateParts } from "@/domain/time/wib";
import { apiJson } from "@/lib/api-client";
import { IdrAmountInput } from "@/components/ui/idr-amount-input";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { useToast } from "@/components/ui/toast-provider";

interface TransactionMutationResponse {
  readonly transaction: TransactionDto;
  readonly alerts?: Array<{
    readonly thresholdCrossed: 80 | 100;
    readonly categoryName: string;
    readonly categoryIcon: string;
    readonly percentage: number;
    readonly spent: number;
    readonly budgetAmount: number;
  }>;
}

interface TransactionFormDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSaved: (tx: TransactionDto) => void;
  readonly categories: readonly CategoryDto[];
  readonly initialTransaction?: TransactionDto | null;
}

export function TransactionFormDialog({
  open,
  onClose,
  onSaved,
  categories,
  initialTransaction = null,
}: TransactionFormDialogProps) {
  const isEditing = initialTransaction !== null;
  const { showToast } = useToast();

  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [transactionDate, setTransactionDate] = useState(
    () => getWibDateParts().isoDate,
  );
  const [merchant, setMerchant] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    const rafId = requestAnimationFrame(() => {
      if (initialTransaction) {
        setAmount(initialTransaction.amount);
        setDescription(initialTransaction.description);
        setCategoryId(initialTransaction.category.id);
        setTransactionDate(initialTransaction.transactionDate);
        setMerchant(initialTransaction.merchant ?? "");
      } else {
        setAmount(0);
        setDescription("");
        setCategoryId(categories[0]?.id ?? "");
        setTransactionDate(getWibDateParts().isoDate);
        setMerchant("");
      }
      setFormError(null);
    });

    return () => cancelAnimationFrame(rafId);
  }, [open, initialTransaction, categories]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (amount <= 0) {
      setFormError("Nominal transaksi harus lebih besar dari Rp0.");
      return;
    }
    if (!description.trim()) {
      setFormError("Deskripsi transaksi wajib diisi.");
      return;
    }
    if (!categoryId) {
      setFormError("Silakan pilih salah satu kategori.");
      return;
    }

    setSubmitting(true);
    const payload = {
      amount,
      description: description.trim(),
      categoryId,
      transactionDate,
      merchant: merchant.trim() || null,
    };

    const res = isEditing
      ? await apiJson<TransactionMutationResponse>(
          `/api/transactions/${initialTransaction.id}`,
          {
            method: "PATCH",
            body: JSON.stringify(payload),
          },
        )
      : await apiJson<TransactionMutationResponse>("/api/transactions", {
          method: "POST",
          body: JSON.stringify(payload),
        });

    setSubmitting(false);

    if (!res.ok || !res.data) {
      setFormError(res.error ?? "Gagal menyimpan transaksi.");
      return;
    }

    showToast({
      title: isEditing ? "Transaksi diperbarui" : "Transaksi dicatat",
      description: `${res.data.transaction.description} — ${formatIdr(res.data.transaction.amount)}`,
      variant: "success",
    });

    if (res.data.alerts && res.data.alerts.length > 0) {
      for (const alert of res.data.alerts) {
        showToast({
          title: `Perhatian: Budget ${alert.categoryName} ${alert.percentage}%`,
          description: `${formatIdr(alert.spent)} dari ${formatIdr(alert.budgetAmount)}`,
          variant: alert.thresholdCrossed >= 100 ? "error" : "warning",
          durationMs: 6500,
        });
      }
    }

    onSaved(res.data.transaction);
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={isEditing ? "Edit Transaksi" : "Tambah Transaksi"}
      subtitle={
        isEditing
          ? "Perbarui detail transaksi agar catatanmu tetap akurat."
          : "Catat pengeluaran manual langsung dari dashboard."
      }
      mobileSheet
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <div
            role="alert"
            className="rounded-xl border px-3.5 py-2.5 text-sm font-medium"
            style={{
              backgroundColor: "var(--status-danger-tint)",
              borderColor: "var(--status-danger)",
              color: "var(--status-danger-text)",
            }}
          >
            {formError}
          </div>
        )}

        <div>
          <label
            htmlFor="tx-amount"
            className="mb-1.5 block text-sm font-semibold"
          >
            Nominal
          </label>
          <IdrAmountInput
            id="tx-amount"
            value={amount}
            onChange={setAmount}
            large
            autoFocus={open}
          />
        </div>

        <div>
          <label
            htmlFor="tx-description"
            className="mb-1.5 block text-sm font-semibold"
          >
            Deskripsi
          </label>
          <input
            id="tx-description"
            name="description"
            type="text"
            required
            maxLength={160}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Contoh: Ayam geprek makan siang"
            className="ea-input w-full px-3.5 text-sm"
          />
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Kategori</legend>
          <div
            role="radiogroup"
            aria-label="Pilih kategori transaksi"
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {categories.map((cat) => {
              const selected = categoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setCategoryId(cat.id)}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-[10px] border px-2.5 py-2 text-start text-xs font-medium transition-colors"
                  style={{
                    borderColor: selected ? "var(--brand)" : "var(--border)",
                    backgroundColor: selected ? "var(--brand-tint)" : "var(--bg)",
                    color: "var(--text)",
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span aria-hidden="true">{cat.icon}</span>
                    <span className="truncate font-semibold">{cat.name}</span>
                  </span>
                  {selected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--brand-text)" }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="tx-date"
              className="mb-1.5 block text-sm font-semibold"
            >
              Tanggal (WIB)
            </label>
            <input
              id="tx-date"
              name="transactionDate"
              type="date"
              required
              value={transactionDate}
              onChange={(e) => setTransactionDate(e.target.value)}
              className="ea-input w-full px-3.5 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="tx-merchant"
              className="mb-1.5 block text-sm font-semibold"
            >
              Merchant (opsional)
            </label>
            <input
              id="tx-merchant"
              name="merchant"
              type="text"
              maxLength={80}
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="Contoh: Indomaret"
              className="ea-input w-full px-3.5 text-sm"
            />
          </div>
        </div>

        <div
          className="flex items-center justify-end gap-2.5 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <button
            type="button"
            onClick={onClose}
            className="ea-btn-secondary min-h-11 px-4 text-sm"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="ea-btn-primary min-h-11 px-5 text-sm disabled:opacity-60"
          >
            {submitting
              ? "Menyimpan..."
              : isEditing
                ? "Simpan Perubahan"
                : "Simpan"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
