import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import type { BudgetStatusDto } from "@/application/dashboard/dashboard-types";

interface BudgetProgressBarProps {
  readonly status: BudgetStatusDto;
  readonly ariaLabel?: string;
  readonly showStatusBadge?: boolean;
  readonly heightClass?: string;
}

const STATUS_STYLE_MAP = {
  SAFE: {
    fill: "var(--status-safe)",
    text: "var(--status-safe-text)",
    tint: "var(--status-safe-tint)",
    Icon: CheckCircle2,
  },
  WARNING: {
    fill: "var(--status-warning)",
    text: "var(--status-warning-text)",
    tint: "var(--status-warning-tint)",
    Icon: AlertTriangle,
  },
  EXCEEDED: {
    fill: "var(--status-danger)",
    text: "var(--status-danger-text)",
    tint: "var(--status-danger-tint)",
    Icon: XCircle,
  },
} as const;

export function BudgetStatusBadge({
  status,
}: {
  readonly status: BudgetStatusDto;
}) {
  const style = STATUS_STYLE_MAP[status.level];
  const Icon = style.Icon;

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{
        backgroundColor: style.tint,
        color: style.text,
      }}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{status.label}</span>
    </span>
  );
}

/**
 * Progress bar strictly matching desain 1.md:
 * - Track #E0D8C7 (dark #2E2B26) with thin border
 * - Smooth 300ms transition
 * - Shifted green/mustard/crimson status colors paired with text + icon
 */
export function BudgetProgressBar({
  status,
  ariaLabel,
  showStatusBadge = true,
  heightClass = "h-3",
}: BudgetProgressBarProps) {
  const clampedWidth = Math.max(0, Math.min(100, status.percentage));
  const style = STATUS_STYLE_MAP[status.level];

  return (
    <div className="space-y-1.5">
      <div
        role="progressbar"
        aria-label={ariaLabel ?? `Progres anggaran: ${status.label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(status.percentage, 999)}
        className={`w-full overflow-hidden rounded-full border ${heightClass}`}
        style={{
          backgroundColor: "var(--surface-muted)",
          borderColor: "var(--border)",
        }}
      >
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{
            width: `${clampedWidth}%`,
            backgroundColor: style.fill,
          }}
        />
      </div>
      {showStatusBadge && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <BudgetStatusBadge status={status} />
          <span
            className="tabular-money font-semibold"
            style={{ color: style.text }}
          >
            {status.percentage}%
          </span>
        </div>
      )}
    </div>
  );
}
