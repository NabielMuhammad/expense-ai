import { describe, expect, it } from "vitest";
import {
  calculateUsagePercent,
  formatIdr,
  InvalidMoneyError,
  parseFlexibleIdrInput,
  sumIdr,
  toPositiveIdr,
} from "@/domain/money/idr";

describe("IDR Money Utilities (BigInt Deterministic)", () => {
  it("formats IDR amounts cleanly without spaces or decimals", () => {
    expect(formatIdr(0n)).toBe("Rp0");
    expect(formatIdr(25000n)).toBe("Rp25.000");
    expect(formatIdr(2847500n)).toBe("Rp2.847.500");
    expect(formatIdr(4000000)).toBe("Rp4.000.000");
  });

  it("rejects non-positive and floating-point values", () => {
    expect(() => toPositiveIdr(0)).toThrow(InvalidMoneyError);
    expect(() => toPositiveIdr(-5000)).toThrow(InvalidMoneyError);
    expect(() => toPositiveIdr(25.5)).toThrow(InvalidMoneyError);
    expect(() => toPositiveIdr("abc")).toThrow(InvalidMoneyError);
    expect(toPositiveIdr("25000")).toBe(25000n);
  });

  it("sums and computes budget percentages deterministically", () => {
    const total = sumIdr([18000n, 5000n, 12000n]);
    expect(total).toBe(35000n);
    expect(calculateUsagePercent(765000n, 900000n)).toBe(85);
    expect(calculateUsagePercent(2847500n, 4000000n)).toBe(71);
    expect(calculateUsagePercent(640000n, 500000n)).toBe(128);
  });

  it("parses flexible Indonesian nominal strings accurately", () => {
    expect(parseFlexibleIdrInput("30000")).toBe(30000n);
    expect(parseFlexibleIdrInput("Rp 25.000")).toBe(25000n);
    expect(parseFlexibleIdrInput("25rb")).toBe(25000n);
    expect(parseFlexibleIdrInput("25 ribu")).toBe(25000n);
    expect(parseFlexibleIdrInput("12,5rb")).toBe(12500n);
    expect(parseFlexibleIdrInput("1.5jt")).toBe(1500000n);
    expect(parseFlexibleIdrInput("2 juta")).toBe(2000000n);

    expect(() => parseFlexibleIdrInput("0")).toThrow(InvalidMoneyError);
    expect(() => parseFlexibleIdrInput("-5000")).toThrow(InvalidMoneyError);
    expect(() => parseFlexibleIdrInput("gratis")).toThrow(InvalidMoneyError);
  });
});
