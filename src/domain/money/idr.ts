/**
 * Deterministic IDR money utilities backed by BigInt (integer Rupiah).
 * Avoids IEEE-754 floating point inaccuracies required by PRD Section 12.
 */

export class InvalidMoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMoneyError";
  }
}

export function toPositiveIdr(value: bigint | number | string): bigint {
  let parsed: bigint;

  if (typeof value === "bigint") {
    parsed = value;
  } else if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new InvalidMoneyError(
        `Nominal IDR harus bilangan bulat valid, diterima: ${value}`,
      );
    }
    parsed = BigInt(value);
  } else {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new InvalidMoneyError(
        `Format nominal IDR tidak valid: "${value}"`,
      );
    }
    parsed = BigInt(trimmed);
  }

  if (parsed <= 0n) {
    throw new InvalidMoneyError("Nominal transaksi harus lebih besar dari 0");
  }

  return parsed;
}

export function sumIdr(amounts: readonly bigint[]): bigint {
  let total = 0n;
  for (const amount of amounts) {
    total += amount;
  }
  return total;
}

/**
 * Formats integer IDR strictly as "Rp25.000" (no space after Rp, dot thousand
 * separators, zero decimal places) matching desain.md & PRD v2.0.
 */
export function formatIdr(amount: bigint | number): string {
  const numeric = typeof amount === "bigint" ? amount : BigInt(Math.trunc(amount));
  const isNegative = numeric < 0n;
  const absStr = (isNegative ? -numeric : numeric).toString();
  const grouped = absStr.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${isNegative ? "-" : ""}Rp${grouped}`;
}

/**
 * Computes integer percentage (rounded) using BigInt arithmetic prior to
 * division so huge balances never overflow IEEE-754 mantissa.
 */
export function calculateUsagePercent(spent: bigint, budget: bigint): number {
  if (budget <= 0n) {
    return 0;
  }
  const scaled = (spent * 100n + budget / 2n) / budget;
  return Number(scaled);
}

/**
 * Parses Indonesian user input such as "30000", "Rp 30.000", "25rb",
 * "25 ribu", "12,5rb", or "1.5jt" into positive integer IDR (BigInt).
 */
export function parseFlexibleIdrInput(raw: string): bigint {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/^rp\.?\s*/i, "")
    .replace(/\s+/g, "");

  if (normalized.length === 0) {
    throw new InvalidMoneyError("Nominal tidak boleh kosong");
  }

  const unitMatch = /^(\d+(?:[.,]\d{1,3})?)(rb|ribu|k|jt|juta)$/.exec(normalized);
  if (unitMatch) {
    const numberPart = unitMatch[1]!;
    const unit = unitMatch[2]!;
    const multiplier = unit === "jt" || unit === "juta" ? 1_000_000n : 1_000n;

    const parts = numberPart.split(/[.,]/);
    const whole = BigInt(parts[0]!);
    const fracStr = parts[1] ?? "";
    const fracScale = 10n ** BigInt(fracStr.length);
    const frac = fracStr.length > 0 ? BigInt(fracStr) : 0n;

    const result = whole * multiplier + (frac * multiplier) / fracScale;
    return toPositiveIdr(result);
  }

  if (/^\d+$/.test(normalized)) {
    return toPositiveIdr(normalized);
  }

  if (
    /^\d{1,3}(?:\.\d{3})+$/.test(normalized) ||
    /^\d{1,3}(?:,\d{3})+$/.test(normalized)
  ) {
    return toPositiveIdr(normalized.replace(/[.,]/g, ""));
  }

  throw new InvalidMoneyError(`Format nominal tidak valid: "${raw}"`);
}
