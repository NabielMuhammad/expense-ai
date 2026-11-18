import { Globe, MessageSquare, ReceiptText } from "lucide-react";
import type {
  TransactionSource,
  TransactionStatus,
} from "@/generated/prisma/enums";

export function SourceBadge({
  source,
}: {
  readonly source: TransactionSource;
}) {
  if (source === "TELEGRAM_RECEIPT") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--bg)",
          color: "var(--text)",
        }}
      >
        <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Struk</span>
      </span>
    );
  }

  if (source === "WEB_DASHBOARD") {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--bg)",
          color: "var(--text-secondary)",
        }}
      >
        <Globe className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Web</span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--bg)",
        color: "var(--text-secondary)",
      }}
    >
      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Telegram</span>
    </span>
  );
}

/**
 * Only renders a badge when transaction status !== CONFIRMED per desain 1.md.
 */
export function NonConfirmedStatusBadge({
  status,
}: {
  readonly status: TransactionStatus;
}) {
  if (status === "CONFIRMED") {
    return null;
  }

  if (status === "PENDING") {
    return (
      <span
        className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold"
        style={{
          backgroundColor: "var(--status-warning-tint)",
          color: "var(--status-warning-text)",
        }}
      >
        Pending
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
      style={{
        borderColor: "var(--border)",
        backgroundColor: "var(--surface-muted)",
        color: "var(--text-secondary)",
      }}
    >
      {status === "EXPIRED" ? "Kedaluwarsa" : status}
    </span>
  );
}
