import { describe, expect, it } from "vitest";
import {
  detectCrossedBudgetThreshold,
  evaluateBudgetStatus,
} from "@/domain/budget/budget-status";

describe("Deterministic Budget Status & Threshold Detection", () => {
  it("classifies <75%, 75-99%, and >=100% with accessible labels", () => {
    const transport = evaluateBudgetStatus(310_000n, 500_000n);
    expect(transport.percentage).toBe(62);
    expect(transport.level).toBe("SAFE");
    expect(transport.label).toBe("Aman");
    expect(transport.colorToken).toBe("green");
    expect(transport.remaining).toBe(190_000n);

    const food = evaluateBudgetStatus(765_000n, 900_000n);
    expect(food.percentage).toBe(85);
    expect(food.level).toBe("WARNING");
    expect(food.label).toBe("Hampir habis");
    expect(food.colorToken).toBe("yellow");

    const shopping = evaluateBudgetStatus(640_000n, 500_000n);
    expect(shopping.percentage).toBe(128);
    expect(shopping.level).toBe("EXCEEDED");
    expect(shopping.label).toBe("Melebihi");
    expect(shopping.colorToken).toBe("red");
    expect(shopping.overage).toBe(140_000n);
  });

  it("detects threshold crossings without double-triggering", () => {
    expect(
      detectCrossedBudgetThreshold({
        previousPercent: 78,
        currentPercent: 85,
      }),
    ).toBe(80);

    expect(
      detectCrossedBudgetThreshold({
        previousPercent: 85,
        currentPercent: 92,
      }),
    ).toBeNull();

    expect(
      detectCrossedBudgetThreshold({
        previousPercent: 92,
        currentPercent: 103,
      }),
    ).toBe(100);
  });
});
