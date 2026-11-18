"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Pencil,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { TransactionDto } from "@/application/dashboard/dashboard-types";
import { formatIdr } from "@/domain/money/idr";
import { formatWibShortDate } from "@/domain/time/wib";
import { CategoryChip } from "@/components/ui/category-chip";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { NonConfirmedStatusBadge, SourceBadge } from "@/components/ui/source-badge";

interface ReceiptDetailDialogProps {
  readonly open: boolean;
  readonly transaction: TransactionDto | null;
  readonly onClose: () => void;
  readonly onEdit: (tx: TransactionDto) => void;
  readonly onDelete: (tx: TransactionDto) => void;
  readonly onConfirmPending?: (tx: TransactionDto) => Promise<void>;
}

export function ReceiptDetailDialog({
  open,
  transaction,
  onClose,
  onEdit,
  onDelete,
  onConfirmPending,
}: ReceiptDetailDialogProps) {
  const [zoomed, setZoomed] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (!transaction) {
    return null;
  }

  const rawItems = transaction.rawItems?.items ?? [];
  const taxAmount = transaction.rawItems?.tax_amount ?? null;
  const discountAmount = transaction.rawItems?.discount_amount ?? null;

  return (
    <ModalDialog
      open={open}
      onClose={() => {
        setZoomed(false);
        setImageError(false);
        onClose();
      }}
      title={`Detail Struk: ${transaction.merchant ?? transaction.description}`}
      subtitle={`${formatWibShortDate(transaction.transactionDate)} WIB`}
      maxWidthClass="max-w-xl"
      mobileSheet
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryChip
              icon={transaction.category.icon}
              name={transaction.category.name}
              colorToken={transaction.category.colorToken}
            />
            <SourceBadge source={transaction.source} />
            <NonConfirmedStatusBadge status={transaction.status} />
          </div>
          <p className="tabular-money text-2xl font-bold tracking-tight">
            {formatIdr(transaction.amount)}
          </p>
        </div>

        {transaction.hasReceipt && transaction.receiptUrl && !imageError && (
          <div
            className="overflow-hidden rounded-2xl border"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg)",
            }}
          >
            <div
              className="flex items-center justify-between border-b px-3 py-2 text-xs font-medium"
              style={{ borderColor: "var(--border)", color: "var(--text-secondary)" }}
            >
              <span>Foto Struk Tersimpan</span>
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold"
                style={{ color: "var(--brand-text)" }}
              >
                {zoomed ? (
                  <>
                    <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Perkecil</span>
                  </>
                ) : (
                  <>
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Perbesar</span>
                  </>
                )}
              </button>
            </div>
            <div className="max-h-72 overflow-auto p-3 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={transaction.receiptUrl}
                alt={`Foto struk ${transaction.merchant ?? transaction.description}`}
                onError={() => setImageError(true)}
                className={`mx-auto rounded-xl transition-transform duration-200 ${
                  zoomed ? "w-full max-w-none scale-125 origin-top" : "max-h-60 w-auto object-contain"
                }`}
              />
            </div>
          </div>
        )}

        <div
          className="rounded-2xl border p-4"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--bg)" }}
        >
          <h3 className="mb-2.5 text-sm font-bold">Rincian Item</h3>
          {rawItems.length > 0 ? (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="receipt-items-caption"
              className="ea-table-region"
            >
              <table className="w-full border-collapse text-sm">
                <caption id="receipt-items-caption" className="visually-hidden">
                  Daftar rincian item pada struk transaksi
                </caption>
                <thead>
                  <tr
                    className="border-b text-xs font-semibold"
                    style={{
                      borderColor: "var(--border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <th scope="col" className="px-2 py-2 text-start">
                      Item
                    </th>
                    <th scope="col" className="px-2 py-2 text-end">
                      Qty
                    </th>
                    <th scope="col" className="px-2 py-2 text-end">
                      Harga
                    </th>
                    <th scope="col" className="px-2 py-2 text-end">
                      Subtotal
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rawItems.map((item, idx) => (
                    <tr
                      key={`${item.name}-${idx}`}
                      className="border-b last:border-b-0"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <td className="px-2 py-2 font-medium">{item.name}</td>
                      <td className="tabular-money px-2 py-2 text-end">
                        {item.qty}
                      </td>
                      <td className="tabular-money px-2 py-2 text-end">
                        {formatIdr(item.unit_price)}
                      </td>
                      <td className="tabular-money px-2 py-2 text-end font-semibold">
                        {formatIdr(item.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {transaction.description}
              {transaction.merchant ? ` · ${transaction.merchant}` : ""}
            </p>
          )}

          <div
            className="mt-3 space-y-1 border-t pt-3 text-sm"
            style={{ borderColor: "var(--border)" }}
          >
            {taxAmount !== null && taxAmount > 0 && (
              <div
                className="flex justify-between"
                style={{ color: "var(--text-secondary)" }}
              >
                <span>Pajak / Biaya Layanan</span>
                <span className="tabular-money">{formatIdr(taxAmount)}</span>
              </div>
            )}
            {discountAmount !== null && discountAmount > 0 && (
              <div
                className="flex justify-between"
                style={{ color: "var(--status-safe-text)" }}
              >
                <span>Diskon</span>
                <span className="tabular-money">
                  -{formatIdr(discountAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold">
              <span>Total Bayar</span>
              <span className="tabular-money">
                {formatIdr(transaction.amount)}
              </span>
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-4"
          style={{ borderColor: "var(--border)" }}
        >
          <button
            type="button"
            onClick={() => onDelete(transaction)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border px-3.5 text-sm font-semibold"
            style={{
              borderColor: "var(--status-danger)",
              color: "var(--status-danger-text)",
              backgroundColor: "var(--status-danger-tint)",
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Hapus</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onEdit(transaction)}
              className="ea-btn-secondary inline-flex min-h-11 items-center gap-1.5 px-4 text-sm"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span>Edit</span>
            </button>

            {transaction.status === "PENDING" && onConfirmPending && (
              <button
                type="button"
                disabled={confirming}
                onClick={async () => {
                  setConfirming(true);
                  await onConfirmPending(transaction);
                  setConfirming(false);
                }}
                className="ea-btn-primary inline-flex min-h-11 items-center gap-1.5 px-4 text-sm disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{confirming ? "Menyimpan..." : "Simpan Struk"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
