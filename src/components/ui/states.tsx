import { AlertCircle, RefreshCw, Send } from "lucide-react";

export function DashboardSkeleton({
  rows = 3,
}: {
  readonly rows?: number;
}) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Memuat data...">
      <div
        className="ea-card h-36 animate-pulse p-6"
        style={{ backgroundColor: "var(--surface)" }}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="ea-card h-24 animate-pulse p-5"
            style={{ backgroundColor: "var(--surface)" }}
          />
        ))}
      </div>
      <div className="ea-card space-y-3 p-5">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="h-10 animate-pulse rounded-xl"
            style={{ backgroundColor: "var(--surface-muted)" }}
          />
        ))}
      </div>
    </div>
  );
}

export function ErrorRetryCard({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="ea-card flex flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <div
        className="flex h-12 w-12 items-center justify-center rounded-2xl"
        style={{
          backgroundColor: "var(--status-danger-tint)",
          color: "var(--status-danger-text)",
        }}
      >
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
      </div>
      <div>
        <h2 className="text-base font-bold">Gagal memuat data</h2>
        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          {message}
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="ea-btn-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
        <span>Coba lagi</span>
      </button>
    </div>
  );
}

export function EmptyExpenseState({
  title = "Belum ada pengeluaran tercatat",
  description = "Kirim pengeluaran pertamamu lewat Telegram atau tambahkan langsung di sini.",
  onAddManual,
}: {
  readonly title?: string;
  readonly description?: string;
  readonly onAddManual?: () => void;
}) {
  return (
    <div className="ea-card flex flex-col items-center justify-center gap-4 px-6 py-10 text-center">
      <svg
        width="88"
        height="72"
        viewBox="0 0 88 72"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="14"
          y="8"
          width="46"
          height="56"
          rx="10"
          fill="var(--surface-muted)"
          stroke="var(--border)"
          strokeWidth="2"
        />
        <rect
          x="24"
          y="20"
          width="26"
          height="5"
          rx="2.5"
          fill="var(--brand)"
        />
        <rect
          x="24"
          y="31"
          width="20"
          height="4"
          rx="2"
          fill="var(--text-secondary)"
          fillOpacity="0.45"
        />
        <rect
          x="24"
          y="40"
          width="14"
          height="4"
          rx="2"
          fill="var(--text-secondary)"
          fillOpacity="0.35"
        />
        <circle
          cx="62"
          cy="48"
          r="16"
          fill="var(--brand)"
          stroke="var(--surface)"
          strokeWidth="3"
        />
        <path
          d="M55 48.5L60 53L69 43.5"
          stroke="#111111"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="max-w-md space-y-1">
        <p className="text-base font-bold">{title}</p>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          {description}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <a
          href="https://t.me/ExpenseAI_bot"
          target="_blank"
          rel="noopener noreferrer"
          className="ea-btn-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span>Buka Bot Telegram</span>
        </a>
        {onAddManual && (
          <button
            type="button"
            onClick={onAddManual}
            className="ea-btn-primary inline-flex min-h-11 items-center gap-2 px-4 text-sm"
          >
            <span>+ Tambah Transaksi</span>
          </button>
        )}
      </div>
    </div>
  );
}
