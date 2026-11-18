"use client";

import { useState } from "react";
import type { TransactionDto } from "@/application/dashboard/dashboard-types";
import { formatIdr } from "@/domain/money/idr";
import { apiJson } from "@/lib/api-client";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { useToast } from "@/components/ui/toast-provider";

interface DeleteConfirmDialogProps {
  readonly open: boolean;
  readonly transaction: TransactionDto | null;
  readonly onClose: () => void;
  readonly onDeleted: () => void;
}

export function DeleteConfirmDialog({
  open,
  transaction,
  onClose,
  onDeleted,
}: DeleteConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const { showToast } = useToast();

  if (!transaction) {
    return null;
  }

  const handleConfirmDelete = async () => {
    setSubmitting(true);
    const res = await apiJson<{
      ok: boolean;
      transactionId: string;
      canUndo: boolean;
    }>(`/api/transactions/${transaction.id}`, {
      method: "DELETE",
    });
    setSubmitting(false);

    if (!res.ok) {
      showToast({
        title: "Gagal menghapus transaksi",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    onClose();
    onDeleted();

    showToast({
      title: `Dihapus: ${transaction.description}`,
      description: `${formatIdr(transaction.amount)} tidak lagi dihitung di laporan.`,
      variant: "info",
      action: res.data?.canUndo
        ? {
            label: "Urungkan",
            onClick: async () => {
              const undoRes = await apiJson(`/api/transactions/${transaction.id}`, {
                method: "PATCH",
                body: JSON.stringify({ restore: true }),
              });
              if (undoRes.ok) {
                showToast({
                  title: "Transaksi dikembalikan",
                  description: `${transaction.description} (${formatIdr(transaction.amount)})`,
                  variant: "success",
                });
                onDeleted();
              }
            },
          }
        : undefined,
    });
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Hapus Transaksi?"
      subtitle="Data yang dihapus keluar dari hitungan pengeluaran dan anggaran bulan ini."
      mobileSheet={false}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <div
          className="rounded-2xl border p-3.5 text-sm"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg)",
          }}
        >
          <p className="font-semibold">
            <span aria-hidden="true">{transaction.category.icon} </span>
            {transaction.description}
          </p>
          <p
            className="tabular-money mt-1 text-base font-bold"
            style={{ color: "var(--text)" }}
          >
            {formatIdr(transaction.amount)}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          {/* Safe action receives autofocus per dialog guidance */}
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="ea-btn-secondary min-h-11 px-4 text-sm"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirmDelete}
            className="min-h-11 rounded-[10px] px-4 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{
              backgroundColor: "#C42B3A",
              color: "#FBF8F1",
            }}
          >
            {submitting ? "Menghapus..." : "Ya, Hapus"}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
