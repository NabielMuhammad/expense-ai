import { calculateUsagePercent } from "@/domain/money/idr";

export type BudgetHealthLevel = "SAFE" | "WARNING" | "EXCEEDED";

export interface BudgetStatusSummary {
  readonly percentage: number;
  readonly level: BudgetHealthLevel;
  /** Accessible text label mandated by desain.md ("Aman", "Hampir habis", "Melebihi") */
  readonly label: "Aman" | "Hampir habis" | "Melebihi";
  readonly colorToken: "green" | "yellow" | "red";
  readonly emoji: "🟢" | "🟡" | "🔴";
  readonly remaining: bigint;
  readonly overage: bigint;
}

/**
 * Evaluates deterministic budget status:
 * - < 75%: SAFE ("Aman", green)
 * - 75-99%: WARNING ("Hampir habis", yellow)
 * - >= 100%: EXCEEDED ("Melebihi", red)
 */
export function evaluateBudgetStatus(
  spent: bigint,
  budgetAmount: bigint,
): BudgetStatusSummary {
  const percentage = calculateUsagePercent(spent, budgetAmount);
  const diff = budgetAmount - spent;
  const remaining = diff > 0n ? diff : 0n;
  const overage = diff < 0n ? -diff : 0n;

  if (percentage >= 100) {
    return {
      percentage,
      level: "EXCEEDED",
      label: "Melebihi",
      colorToken: "red",
      emoji: "🔴",
      remaining,
      overage,
    };
  }

  if (percentage >= 75) {
    return {
      percentage,
      level: "WARNING",
      label: "Hampir habis",
      colorToken: "yellow",
      emoji: "🟡",
      remaining,
      overage,
    };
  }

  return {
    percentage,
    level: "SAFE",
    label: "Aman",
    colorToken: "green",
    emoji: "🟢",
    remaining,
    overage,
  };
}

/**
 * Determines whether a new confirmed expense crossed the configured warning
 * threshold (default 80%) or exceeded 100%.
 */
export function detectCrossedBudgetThreshold(params: {
  readonly previousPercent: number;
  readonly currentPercent: number;
  readonly warningThresholdPct?: number;
}): 80 | 100 | null {
  const warningPct = params.warningThresholdPct ?? 80;

  if (params.previousPercent < 100 && params.currentPercent >= 100) {
    return 100;
  }

  if (
    params.previousPercent < warningPct &&
    params.currentPercent >= warningPct &&
    params.currentPercent < 100
  ) {
    return 80;
  }

  return null;
}
